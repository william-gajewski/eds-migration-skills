// What facts.mjs says about the site's pages, from what the audit log and the query index say is
// published (shared/eds/log.mjs published()) and what the live host answered for each
// (shared/eds/live.mjs checkPath(), which also reads each page's <head>). A page is live when it's
// a page by kindOf (modal pages and other fragments aren't), the log or the index says it's
// published, and the live host serves it.
import { NOT_BLOCKS, parseDocument } from '../../../shared/eds/document.mjs';
import { kindOf, sectionOf } from '../../../shared/urls/urls.mjs';

const isServed = (x) => x.found === 'live' || x.found === 'protected';

// the first n of a list, and how many more
export const list = (items, n = 8) => `${items.slice(0, n).join(', ')}${items.length > n ? `, and ${items.length - n} more` : ''}`;

// a template's class, as aem.js makes it from the Template metadata (several, comma-separated)
export const toClassName = (name) => String(name).toLowerCase().replace(/[^0-9a-z]/gi, '-').replace(/-+/g, '-')
  .replace(/^-|-$/g, '');
export const templatesOf = (value) => String(value || '').split(',').map(toClassName).filter(Boolean);

const counted = (names) => [...names.reduce((m, n) => m.set(n, (m.get(n) || 0) + 1), new Map()).entries()]
  .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

// candidates: [{ path, kind, inLog, inIndex, first, found?, to?, head? }]; logRead: the log was
// read; who: whoFrom(team list), or null without one. Lists are of paths.
export function summarize(candidates, { logRead = false, who = null } = {}) {
  const pages = candidates.filter((x) => x.kind === 'page');
  const live = pages.filter(isServed);
  const withHead = live.filter((x) => x.head);
  return {
    live: live.length,
    sections: counted(live.map((x) => sectionOf(x.path))),
    // only the log knows about published pages the index lacks
    unindexed: logRead ? live.filter((x) => !x.inIndex).map((x) => x.path) : null,
    beforeLog: logRead ? live.filter((x) => !x.first).length : null,
    notServed: pages.filter((x) => !isServed(x)).map((x) => `${x.path} (${x.found}${x.to ? ` to ${x.to}` : ''})`),
    indexNotPages: candidates.filter((x) => x.inIndex && x.kind !== 'page').map((x) => x.path),
    byOthers: logRead && who ? live.filter((x) => x.first && who(x.first.user).who === 'others').map((x) => x.path) : null,
    headsRead: withHead.length,
    templates: counted(withHead.flatMap((x) => templatesOf(x.head.template))),
    noTitle: withHead.filter((x) => !x.head.title).map((x) => x.path),
    noDescription: withHead.filter((x) => !x.head.description).map((x) => x.path),
  };
}

// the templates: those in use ([name, pages]) with where each is styled (styles/templates/<name>.css,
// templates/<name>/, or a CSS class .<name> or .<name>-template), those in use with no style
// found, and those in the code that no page uses
export function templatesFact({
  inUse = [], files = [], dirs = [], cssClasses = new Set(),
}) {
  const styledBy = (n) => {
    if (files.includes(n)) return 'styles/templates';
    if (dirs.includes(n)) return 'templates/';
    if (cssClasses.has(n) || cssClasses.has(`${n}-template`)) return 'CSS classes';
    return null;
  };
  const used = new Map(inUse);
  return {
    inUse: inUse.map(([name, pages]) => ({ name, pages, styled: styledBy(name) })),
    unstyled: inUse.map(([name]) => name).filter((n) => !styledBy(n)),
    unused: [...new Set([...files, ...dirs])].filter((n) => !used.has(n)).sort(),
  };
}

// the class names a stylesheet uses
export const cssClassesOf = (css) => new Set([...String(css).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]));

// ---- the scan of each live page (read in full by the live check) ----

const FILE = /\.(pdf|docx?|xlsx?|pptx?|ppsx|zip|csv|rtf)$/i;
const JSON_FILE = /\.json$/i;
const followable = (href) => href && !/^(#|mailto:|tel:|javascript:|data:)/i.test(href);
const pathOf = (u) => { try { return new URL(u).pathname; } catch (e) { return ''; } };

// what a live page says: its blocks, its forms ([{ block, sheet, endpoints }]: a block with "form"
// in its name that links a fields sheet, its other links being where it posts), and the files it
// links (absolute URLs)
export function scanPage(html, pageUrl) {
  const doc = parseDocument(html);
  const abs = (href) => { try { return new URL(href, pageUrl).href; } catch (e) { return null; } };
  const byBlock = new Map();
  doc.links.filter((l) => l.block && /form/i.test(l.block) && followable(l.href)).forEach((l) => {
    const u = abs(l.href);
    if (u) byBlock.set(l.block, [...(byBlock.get(l.block) || []), u]);
  });
  const forms = [];
  byBlock.forEach((urls, block) => {
    const sheet = urls.find((u) => JSON_FILE.test(pathOf(u)));
    if (!sheet) return;
    const endpoints = [...new Set(urls.filter((u) => !JSON_FILE.test(pathOf(u)) && !FILE.test(pathOf(u))))];
    forms.push({ block, sheet, endpoints });
  });
  const files = [...new Set(doc.links.map((l) => l.href).filter(followable).map(abs).filter((u) => u && FILE.test(pathOf(u))))];
  return { blocks: [...new Set(doc.blocks.filter((b) => !NOT_BLOCKS.has(b)))], forms, files };
}

// a form sheet's submit address: the URL in its submit row (as an Action), or null
export function submitFromSheet(json, sheetUrl) {
  const rows = Array.isArray(json?.data) ? json.data : (Array.isArray(json?.data?.data) ? json.data.data : []);
  const row = rows.find((r) => r && Object.values(r).some((v) => String(v).trim().toLowerCase() === 'submit'));
  if (!row) return null;
  const v = Object.values(row).map((x) => String(x).trim()).find((x) => /^https?:\/\//i.test(x) || (/^\/[^\s]*$/.test(x) && !JSON_FILE.test(x)));
  try { return v ? new URL(v, sheetUrl).href : null; } catch (e) { return null; }
}

// what the scans add up to: blocks in use ([name, pages]), those with no code, the forms (each once,
// with the pages it's on), and the files linked, by host ([{ host, files, ours }])
export function scanSummary(scans, { blocksInCode = new Set(), liveOrigin = '' } = {}) {
  const blocks = counted(scans.flatMap((s) => s.blocks));
  const noCode = blocks.filter(([n]) => !blocksInCode.has(n))
    .map(([name, pages]) => ({ name, pages, paths: scans.filter((s) => s.blocks.includes(name)).map((s) => s.path) }));
  const forms = new Map();
  scans.forEach((s) => s.forms.forEach((f) => {
    const key = `${f.block}|${f.sheet}|${f.endpoints.join(' ')}`;
    if (!forms.has(key)) forms.set(key, { ...f, pages: [] });
    forms.get(key).pages.push(s.path);
  }));
  const liveHost = liveOrigin ? new URL(liveOrigin).host : '';
  const files = counted([...new Set(scans.flatMap((s) => s.files))].map((u) => new URL(u).host))
    .map(([host, n]) => ({ host, files: n, ours: host === liveHost }));
  return {
    blocks, noCode, forms: [...forms.values()], files,
  };
}

// the pages to measure, n in all: the home page, then for each of the largest sections ([section,
// pages], largest first) its landing page (/<section>/ or /<section>) when it's live, else its
// first live page. livePaths are pages (kindOf), so drafts, the library and fragments aren't picked.
export function pickPages(livePaths = [], sections = [], n = 2) {
  const live = new Set(livePaths);
  const out = ['/'];
  for (const [sec] of sections) {
    if (out.length >= n) break;
    if (sec !== '/') {
      const pick = [`${sec}/`, sec].find((p) => live.has(p)) || livePaths.find((p) => p.startsWith(`${sec}/`) && kindOf(p) === 'page');
      if (pick && !out.includes(pick)) out.push(pick);
    }
  }
  return out.slice(0, Math.max(1, n));
}

// the paths a sitemap lists that aren't pages (fragments, modal pages, files)
export const sitemapNotPages = (xml) => [...String(xml).matchAll(/<loc>\s*https?:\/\/[^/<\s]+([^<\s]*)\s*<\/loc>/g)]
  .map((m) => m[1] || '/').filter((p) => kindOf(p) !== 'page');

// a page for facts.json: no sign-in addresses, only who (ours or others) and the domain
export const forJson = (x, who) => ({
  path: x.path,
  kind: x.kind,
  inLog: x.inLog,
  inIndex: x.inIndex,
  found: x.found || null,
  ...(x.to ? { to: x.to } : {}),
  ...(x.head ? { title: x.head.title, template: x.head.template, description: Boolean(x.head.description) } : {}),
  first: x.first ? { at: new Date(x.first.t).toISOString(), ...(who ? who(x.first.user) : {}) } : null,
});
