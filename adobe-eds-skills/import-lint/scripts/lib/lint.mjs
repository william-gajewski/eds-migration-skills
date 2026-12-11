// What import-lint finds in a document without the network, and the report it writes. A document is
// Document Authoring's HTML: <main>, its sections (the divs under it) and their blocks (a section's
// divs with a class; the first class is the block's name). Links and images are sorted by what
// they'll do on Edge Delivery Services:
// - images preview turns into about:error: a path with no host, another DA site's file, and (found
//   by fetching, in check.mjs) a URL that doesn't answer with image bytes within about 5 s, an SVG
//   over 40 KB or an image over 20 MB. Adobe's da-content skill documents these, verified on aem.page;
// - images and files still on the legacy site, which go when it does;
// - links to our own pages written absolute (the legacy site, a preview or live host,
//   content.da.live), or the legacy way (/x.html, /X, /x/ for /x): delivery matches paths exactly;
// - links to pages that aren't in DA: not migrated, or renamed. legacy-redirects sends those to the
//   legacy site once the linking page is published, so they're a scope call, not an author's fix;
// - blocks with no code, and images with no alt attribute.
// External links aren't checked: Adobe's link-rot-scanner checks them on published pages.
import {
  decodePath, docFile, edsPath, isPagePath, isPageUrl, ourPathFor, servedPath,
} from '../../../shared/urls/urls.mjs';
import { siteHost } from './site.mjs';

export const NOT_BLOCKS = new Set(['metadata', 'section-metadata', 'library-metadata', 'default-content-wrapper']);
export const MAX_IMAGES = 200; // preview fetches at most about 200 unique images a page
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const MEDIA_BUS = /\/media_[0-9a-f]{6,}\.[a-z0-9]+$/i;

const decode = (v) => v.replace(/&quot;/gi, '"').replace(/&#x27;|&#39;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
function attr(attrs, name) {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : null;
}

// The page a document is served as: about/team.html -> /about/team, about/index.html -> /about/
export const pageOf = (file) => servedPath(`/${String(file).replace(/\.html$/i, '')}`);

// A document's links, images and blocks, each image and link with the block it's in (null for
// default content)
export function parseDocument(html) {
  const out = { links: [], images: [], blocks: [] };
  const stack = [];
  let sawMain = false;
  for (const m of String(html).matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g)) {
    const [, close, raw, attrs] = m;
    const tag = raw.toLowerCase();
    if (close) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const parent = stack[stack.length - 1];
    let role = 'inner';
    let block = parent ? parent.block : null;
    if (tag === 'main') {
      role = 'main';
      sawMain = true;
    } else if (tag === 'div' && (parent?.role === 'main' || (!sawMain && (!parent || parent.tag === 'body')))) {
      role = 'section';
    } else if (tag === 'div' && parent?.role === 'section') {
      const name = (attr(attrs, 'class') || '').trim().split(/\s+/)[0];
      if (name) {
        role = 'block';
        block = name;
        out.blocks.push(name);
      }
    }
    if (tag === 'a' || tag === 'area') {
      const href = attr(attrs, 'href');
      if (href !== null) out.links.push({ href: href.trim(), block });
    } else if (tag === 'img') {
      out.images.push({ src: (attr(attrs, 'src') || '').trim(), slot: 'img', alt: attr(attrs, 'alt') !== null, block });
    } else if (tag === 'source') {
      (attr(attrs, 'srcset') || attr(attrs, 'src') || '').split(',').map((c) => c.trim().split(/\s+/)[0]).filter(Boolean)
        .forEach((src) => out.images.push({ src, slot: 'source', alt: true, block }));
    }
    if (!VOID.has(tag) && !/\/\s*$/.test(attrs)) stack.push({ tag, role, block });
  }
  return out;
}

const docOf = (p) => docFile(p).slice(1);

// What's wrong with a link in document `file`, or null when nothing is, or when it doesn't go to a
// page or file of this site (an anchor, mail, a phone number, an external site). A link to a page
// or file that isn't in DA, but whose path has a row in the redirects sheet, is { type: 'redirected' }:
// the row sends it on. The path is matched exactly, as delivery matches it: a row for /x doesn't
// catch /x.html, /X or /x/. A legacy URL counts by its path here, which the row catches after cutover.
// ctx: { org, site, docs, files (Sets of DA paths), sources, renamed, own (legacy-redirects' config),
// redirects (a Set of the sheet's source paths) }
export function classifyLink(href, file, ctx) {
  const found = classifyTarget(href, file, ctx);
  if (!found) return null;
  const { matched, ...rest } = found;
  if (['not-in-da', 'file-missing'].includes(rest.type) && ctx.redirects?.has(matched)) {
    return { type: 'redirected', value: rest.value, target: matched };
  }
  return rest;
}

function classifyTarget(href, file, ctx) {
  const raw = String(href || '').trim();
  if (!raw || /^(?:#|mailto:|tel:|sms:|javascript:|data:)/i.test(raw)) return null;
  let url;
  try {
    url = new URL(raw.startsWith('//') ? `https:${raw}` : raw, `https://this.site${pageOf(file)}`);
  } catch (e) {
    return null;
  }
  const keep = `${url.search}${url.hash}`;
  let p;
  let absolute = true;
  if (url.host === 'this.site') {
    p = url.pathname;
    absolute = false;
  } else if (ctx.org && siteHost(url.host, ctx)) {
    p = url.pathname;
  } else if (url.host === 'content.da.live') {
    const prefix = `/${ctx.org}/${ctx.site}/`;
    if (!ctx.org || !url.pathname.startsWith(prefix)) return null;
    p = `/${url.pathname.slice(prefix.length)}`;
  } else if (ctx.own?.has(url.origin)) {
    p = url.pathname;
  } else {
    const legacy = ourPathFor(url.href, { sources: ctx.sources || [], renamed: ctx.renamed });
    if (!legacy) return null;
    if (!isPageUrl(url.pathname)) return { type: 'legacy-asset', value: raw, why: 'a file linked on the legacy site' };
    if (ctx.docs.has(docOf(legacy.path))) return { type: 'link-relative', value: raw, fix: `${legacy.path}${keep}` };
    return { type: 'not-in-da', value: raw, target: legacy.path, legacy: true, matched: legacy.key };
  }
  p = decodePath(p);
  if (!isPageUrl(p)) {
    const f = p.replace(/^\/+/, '');
    if (ctx.files.has(f) || ctx.docs.has(f)) return absolute ? { type: 'link-relative', value: raw, fix: `${p}${keep}` } : null;
    // JSON is often an index the site builds when pages are published (query-index.json, or any
    // name the index configuration gives), so it can't be in DA
    if (/\.json$/i.test(f)) return null;
    return { type: 'file-missing', value: raw, target: p, matched: p };
  }
  if (isPagePath(p)) {
    if (ctx.docs.has(docOf(p))) return absolute ? { type: 'link-relative', value: raw, fix: `${p}${keep}` } : null;
    const other = p.endsWith('/') ? p.slice(0, -1) : `${p}/`;
    if (p !== '/' && ctx.docs.has(docOf(other))) return { type: 'link-legacy-style', value: raw, fix: `${other}${keep}` };
    return { type: 'not-in-da', value: raw, target: p, matched: p };
  }
  const canon = edsPath(p);
  if (canon && ctx.docs.has(docOf(canon))) return { type: 'link-legacy-style', value: raw, fix: `${canon}${keep}` };
  return { type: 'not-in-da', value: raw, target: canon || p, matched: p };
}

// What preview will do with an image source, before fetching anything: { verdict: 'breaks', why },
// { verdict: 'legacy', url } (on the legacy site), { verdict: 'fetch', url, da? } (try it), or null
// (fine as it is: inline data, or a file already in the Media Bus)
export function classifyImage(src, ctx) {
  const s = String(src || '').trim();
  if (!s) return { verdict: 'breaks', why: 'an empty src' };
  if (/^data:/i.test(s)) return null;
  if (!/^(?:https?:)?\/\//i.test(s)) return { verdict: 'breaks', why: 'a path with no host, which preview can\'t fetch' };
  let url;
  try {
    url = new URL(s.startsWith('//') ? `https:${s}` : s);
  } catch (e) {
    return { verdict: 'breaks', why: 'not a valid URL' };
  }
  if (url.host === 'content.da.live') {
    const prefix = `/${ctx.org}/${ctx.site}/`;
    if (!ctx.org || !url.pathname.startsWith(prefix)) return { verdict: 'breaks', why: 'a file in another Document Authoring site, which preview can\'t read' };
    return { verdict: 'fetch', url: url.href, da: decodePath(url.pathname.slice(prefix.length)) };
  }
  if (ctx.org && siteHost(url.host, ctx)) return MEDIA_BUS.test(url.pathname) ? null : { verdict: 'fetch', url: url.href };
  if ((ctx.sources || []).some((x) => x.origin === url.origin)) return { verdict: 'legacy', url: url.href };
  return { verdict: 'fetch', url: url.href };
}

// ---- the report ----

export const SECTIONS = [
  { type: 'image-breaks', title: 'Images that break at preview', short: 'images that break', who: 'Authors, in DA: replace or re-upload the image. Preview turns each of these into about:error.' },
  { type: 'legacy-asset', title: 'Images and files still on the legacy site', short: 'on the legacy site', who: 'Authors, before the legacy site goes: upload to DA and replace the URL. Files can stay only if their host keeps serving them after cutover: ask.' },
  { type: 'link-relative', title: 'Links to our pages written as full URLs', short: 'full-URL links', who: 'Authors, in DA: use the path. A full URL keeps pointing at the legacy site or a preview host.' },
  { type: 'link-legacy-style', title: 'Links written the legacy way', short: 'legacy-style links', who: 'Authors, in DA: use the path shown. Edge Delivery Services matches paths exactly, so these 404.' },
  { type: 'not-in-da', title: 'Linked pages that aren\'t in DA', short: 'links to pages not in DA', who: 'A scope call: migrate the page, or leave it to legacy-redirects, which sends the link to the legacy page once the linking page is published.' },
  { type: 'file-missing', title: 'Linked files that aren\'t in DA', short: 'links to missing files', who: 'Authors: upload the file to DA, or change the link.' },
  { type: 'block-no-code', title: 'Blocks without code', short: 'blocks without code', who: 'Developers: build the block, or authors change the page to a block that exists.' },
  { type: 'alt-missing', title: 'Images without alt text', short: 'images without alt text', who: 'Authors, in DA: add alt text, or an empty one for a decorative image. Its quality is for image-seo or the kit\'s axe check.' },
];
// a page path that ends like a file's extension: the import named a file link as if it were a page
const MANGLED_FILE = /-(?:pdf|docx?|xlsx?|pptx?|zip|csv|txt|rtf|jpe?g|png|gif|svg|mp4)$/i;

const KEY = {
  'image-breaks': (f) => `${f.value}|${f.why}`,
  'link-relative': (f) => `${f.value}|${f.fix}`,
  'link-legacy-style': (f) => `${f.value}|${f.fix}`,
  'not-in-da': (f) => f.target,
  'file-missing': (f) => f.target,
  'alt-missing': (f) => f.page,
};

// Findings grouped by fix: one entry per image, link, target or block, with the pages it's on
export function group(findings) {
  const out = new Map(SECTIONS.map((s) => [s.type, new Map()]));
  findings.forEach((f) => {
    const entries = out.get(f.type);
    const key = (KEY[f.type] || ((x) => x.value))(f);
    if (!entries.has(key)) entries.set(key, { ...f, pages: [], count: 0, written: new Set() });
    const e = entries.get(key);
    e.count += f.count || 1;
    if (!e.pages.includes(f.page)) e.pages.push(f.page);
    if (f.value) e.written.add(f.value);
  });
  return new Map([...out].map(([type, entries]) => [type, [...entries.values()].sort((a, b) => b.pages.length - a.pages.length || String(a.target || a.value).localeCompare(String(b.target || b.value)))]));
}

export const editUrl = (org, site, file) => `https://da.live/edit#/${org}/${site}/${String(file).replace(/\.html$/i, '')}`;
const code = (v) => `\`${String(v).replace(/`/g, "'")}\``;

function pageLinks(pages, { org, site }, max = 5) {
  const link = (f) => (org ? `[${pageOf(f)}](${editUrl(org, site, f)})` : code(pageOf(f)));
  const shown = pages.slice(0, max).map(link).join(', ');
  return pages.length > max ? `${shown} and ${pages.length - max} more` : shown;
}

function entryLine(type, e, ctx) {
  const on = `${e.pages.length} page${e.pages.length === 1 ? '' : 's'}: ${pageLinks(e.pages, ctx)}`;
  switch (type) {
    case 'image-breaks': return `- ${code(e.value)}: ${e.why}. On ${on}.`;
    case 'legacy-asset': return `- ${code(e.value)}${e.why ? ` (${e.why})` : ''}. On ${on}.`;
    case 'link-relative':
    case 'link-legacy-style': return `- ${code(e.value)} becomes ${code(e.fix)}. On ${on}.`;
    case 'not-in-da': {
      const what = e.legacy ? `${code([...e.written][0])}, on the legacy site` : code(e.target);
      const hint = MANGLED_FILE.test(e.target) ? ' It looks like a file link the import renamed as a page: check the original.' : '';
      return `- ${what}, linked ${e.count} time${e.count === 1 ? '' : 's'} from ${on}.${hint}`;
    }
    case 'file-missing': return `- ${code(e.target)}. Linked from ${on}.`;
    case 'block-no-code': return `- ${code(e.value)} on ${on}.`;
    case 'alt-missing': return `- ${pageLinks([e.page], ctx)}: ${e.count} image${e.count === 1 ? '' : 's'}.`;
    default: return `- ${code(e.value)}. On ${on}.`;
  }
}

// The report, Markdown with front matter for the PDF renderer: the summary, then one section per
// kind of fix, one line per fix with the pages it's on (five of them linked to the DA editor), then
// every page with findings once
export function reportMarkdown(r) {
  const ctx = { org: r.org, site: r.site };
  const groups = group(r.findings);
  const pagesOf = (type) => new Set(groups.get(type).flatMap((e) => e.pages)).size;
  const where = r.org ? `${r.org}/${r.site}` : r.from;
  // JSON strings are YAML's double-quoted strings, escapes included: a folder's backslash or quote
  // can't break the front matter, which would stop the PDF
  const lines = [
    '---',
    `title: ${JSON.stringify(`Import check: ${where}`)}`,
    `subtitle: ${JSON.stringify(r.scope)}`,
    `date: "${r.generated.slice(0, 10)}"`,
    'brand: none',
    '---',
    '',
    '# Summary',
    '',
    `${r.checked} document${r.checked === 1 ? '' : 's'} checked (${r.scope}), ${r.withFindings} with something to fix or decide. Nothing in Document Authoring was changed.`,
    '',
    '| What | Entries | Pages |',
    '|:--|--:|--:|',
    ...SECTIONS.map((s) => `| ${s.title} | ${groups.get(s.type).length} | ${pagesOf(s.type)} |`),
    '',
    ...r.notes.map((n) => `- ${n}`),
    '',
  ];
  SECTIONS.forEach((s) => {
    const entries = groups.get(s.type);
    if (!entries.length) return;
    lines.push(`# ${s.title}`, '', s.who, '');
    entries.forEach((e) => lines.push(entryLine(s.type, e, ctx)));
    lines.push('');
  });
  const perPage = new Map();
  r.findings.forEach((f) => {
    if (!perPage.has(f.page)) perPage.set(f.page, new Map());
    const m = perPage.get(f.page);
    m.set(f.type, (m.get(f.type) || 0) + (f.count || 1));
  });
  if (perPage.size) {
    lines.push('# Pages with findings', '');
    [...perPage].sort(([a], [b]) => a.localeCompare(b)).forEach(([page, m]) => {
      const counts = SECTIONS.filter((s) => m.has(s.type)).map((s) => `${s.short} (${m.get(s.type)})`).join(', ');
      lines.push(`- ${pageLinks([page], ctx)}: ${counts}`);
    });
    lines.push('');
  }
  if (r.blocksUsed?.size) {
    lines.push('# Blocks used', '', [...r.blocksUsed].sort(([a], [b]) => a.localeCompare(b)).map(([name, n]) => `${code(name)} ${n}`).join(', '), '');
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}
