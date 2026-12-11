// Check imported pages before they're previewed: the images preview will turn into about:error, the
// images and files still on the legacy site, the links to our own pages written as full URLs or the
// legacy way, the linked pages that aren't in Document Authoring, the blocks with no code and the
// images with no alt text. Read-only: it reads DA (or a local folder of import HTML) and the
// project's .migration/ files and code, and fetches each image once, the way preview would.
//
// usage: node check.mjs [--org o --site s] [--path <folder>]... [--pages <file|list>]
//          [--exclude <folder>]... [--from <dir> [--offline]] [--ref origin/main] [--out <report.md>]
//          [--help]
//   the site: --org/--site, else .migration/project.json or fstab.yaml in the current folder
//   default scope: every document but drafts/, the block library's folder (from libraryUrl) and
//     folders that start with "."; --path: only documents under these folders or with these paths;
//     --pages: only these pages, from a file or a comma-separated list (our paths, DA document
//     paths, or legacy URLs). drafts/ and the library are read when the scope asks for something
//     in them. --exclude: leave these folders out of the check; their pages still count as pages
//     that exist. Write paths without a leading slash (Git Bash rewrites /x into a Windows path),
//     or set MSYS_NO_PATHCONV=1.
//   --from: read the documents from a local folder of import HTML instead of DA: its
//     <path>.plain.html files (Adobe's page-import), else every .html file. No image is fetched,
//     and the pages that exist are the folder's, plus DA's when signed in; --offline: not DA's
//   --ref: the code whose blocks/ count (default origin/main, else the working tree)
//   --help: print these lines
//   writes <out> (default ~/.import-lint/<org>-<site>/<local time>/report.md) and its PDF beside
//   it; exit code 0 when the check ran, findings or not; 1 when it couldn't
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DESKTOP_UA, isMain, parseArgs, pool, run,
} from '../../shared/script/script.mjs';
import { loadToken } from '../../shared/script/token.mjs';
import { decodePath, docFile, ourPathFor } from '../../shared/urls/urls.mjs';
import {
  MAX_IMAGES, NOT_BLOCKS, SECTIONS, classifyImage, classifyLink, group, pageOf, parseDocument, reportMarkdown,
} from './lib/lint.mjs';
import {
  DA, codeBlocks, daClient, detectSite, legacyMap, readTree, redirectSources, siteHost,
} from './lib/site.mjs';

const RENDER_PDF = fileURLToPath(new URL('./render-pdf.mjs', import.meta.url));
const IMAGE_TIMEOUT_MS = 5000; // preview gives each image about 5 s
const SVG_MAX = 40 * 1024;
const IMAGE_MAX = 20 * 1024 * 1024;
const list = (v) => [].concat(v ?? []).flatMap((x) => (x === true ? [] : String(x).split(','))).map((x) => x.trim()).filter(Boolean);

function sitePathArg(value, flag) {
  if (/^[A-Za-z]:[\\/]/.test(value)) {
    throw new Error(`${flag} "${value}" looks like a path Git Bash rewrote: write it without the leading slash (products/), or set MSYS_NO_PATHCONV=1`);
  }
  return value.replace(/\\/g, '/').replace(/^\/+/, '');
}
const folderArg = (v, flag) => {
  const p = sitePathArg(v, flag);
  return p && !p.endsWith('/') && !/\.html$/i.test(p) ? `${p}/` : p;
};

// The documents of a local folder of import HTML, as DA document paths ("a/b.html"), with the file
// each is read from. Adobe's page-import saves a page as <path>.plain.html under the project: when
// the folder has any, they're its only documents, so the project's head.html and 404.html and the
// scrape in import-work/ aren't pages. Otherwise every .html file is one. The rest are files.
// Folders that start with "." or are skipped, and node_modules, aren't read.
function readFolder(dir, skip) {
  const html = [];
  const files = [];
  const walk = (abs, rel) => fs.readdirSync(abs, { withFileTypes: true }).forEach((d) => {
    if (d.name.startsWith('.') || d.name === 'node_modules') return;
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) {
      if (!skip.some((s) => `${r}/`.startsWith(s))) walk(path.join(abs, d.name), r);
    } else if (/\.html$/i.test(d.name)) html.push(r);
    else files.push(r);
  });
  walk(dir, '');
  const plain = html.filter((f) => /\.plain\.html$/i.test(f));
  const read = new Map((plain.length ? plain : html).map((f) => [f.replace(/\.plain\.html$/i, '.html'), f]));
  return { docs: [...read.keys()].sort(), files: files.sort(), read };
}

// DA document paths for --pages: our paths, DA paths or URLs (this site's hosts, legacy URLs)
function pagesArg(entries, ctx) {
  return entries.map((e) => {
    if (/^https?:\/\//i.test(e)) {
      let u;
      try {
        u = new URL(e);
      } catch (err) {
        return { unknown: e };
      }
      if (ctx.org && siteHost(u.host, ctx)) return docFile(decodePath(u.pathname)).slice(1);
      const legacy = ourPathFor(u.href, ctx);
      return legacy ? docFile(legacy.path).slice(1) : { unknown: e };
    }
    const p = sitePathArg(e, '--pages');
    return /\.html$/i.test(p) ? p : docFile(`/${p}`).slice(1);
  });
}

// Whether an image preview would take, fetched the way preview does: null when it would, else why
// not. Files in this site's DA are read through the admin API, with the sign-in.
export async function probeImage(target, { da, org, site }) {
  let r;
  try {
    if (target.da !== undefined) {
      r = await da.get(`${DA}/source/${org}/${site}/${target.da.split('/').map(encodeURIComponent).join('/')}`);
      if (r.status === 404) return 'not in Document Authoring';
    } else {
      r = await fetch(target.url, { headers: { 'User-Agent': DESKTOP_UA }, signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) });
    }
  } catch (e) {
    // a refused or expired sign-in stops the check rather than failing every image
    if (/HTTP 40[13]/.test(e.message)) throw e;
    return e.name === 'TimeoutError' ? 'no answer within 5 s (preview gives each image about 5 s)' : `couldn't be fetched (${e.cause?.code || e.message})`;
  }
  try {
    if (!r.ok) return `HTTP ${r.status}`;
    const type = (r.headers.get('content-type') || '').toLowerCase();
    if (/^(?:text\/|application\/(?:json|xhtml))/.test(type)) return `answers with ${type.split(';')[0]}, not an image`;
    const svg = type.includes('svg') || /\.svg(?:$|\?)/i.test(target.url);
    let size = Number(r.headers.get('content-length')) || 0;
    if (svg && !size && r.body) {
      for await (const chunk of r.body) {
        size += chunk.length;
        if (size > SVG_MAX) break;
      }
    }
    if (svg && size > SVG_MAX) return `an SVG of ${Math.ceil(size / 1024)} KB: preview refuses SVGs over 40 KB`;
    if (size > IMAGE_MAX) return `${(size / 1048576).toFixed(1)} MB: preview refuses images over 20 MB`;
    return null;
  } catch (e) {
    // the body stopped part-way, too slow or cut off: preview wouldn't get it either
    return `stopped loading part-way (${e.name === 'TimeoutError' ? 'too slow: preview gives each image about 5 s' : e.cause?.code || e.message})`;
  } finally {
    await r.body?.cancel().catch(() => {});
  }
}

export function renderPdf(markdownFile) {
  const out = spawnSync(process.execPath, [RENDER_PDF, markdownFile, '--no-contents'], { encoding: 'utf8' });
  if (out.status !== 0) throw new Error((out.stderr || out.error?.message || 'the renderer failed').trim().split('\n')[0]);
  return out.stdout.trim();
}

// local time, for the report's date and its folder (an ISO string is UTC, a day off in the evening)
const pad = (n) => String(n).padStart(2, '0');
export const localStamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;

export async function audit(opts = {}) {
  const started = Date.now();
  const cwd = opts.cwd || process.cwd();
  const log = opts.log || console.log;
  if (opts.out && !/\.md$/i.test(opts.out)) throw new Error('--out must end in .md: the PDF goes beside it');
  const from = opts.from ? path.resolve(cwd, opts.from) : null;
  if (from && !(fs.existsSync(from) && fs.statSync(from).isDirectory())) throw new Error(`--from ${opts.from}: no such folder`);
  // the folder as the report names it: from where the check ran, never this machine's own path
  const fromLabel = from && (path.relative(cwd, from).split(path.sep).join('/') || path.basename(from));
  const site = detectSite(opts, cwd);
  if (!from && !site) throw new Error('Which site? Run this from the project\'s repository (its .migration/project.json or fstab.yaml names the site), or pass --org and --site.');
  const token = opts.token !== undefined ? opts.token : loadToken({ optional: Boolean(from) });
  const da = token && site ? daClient(token, opts.daOptions) : null;

  const paths = list(opts.path).map((p) => folderArg(p, '--path'));
  const excludes = list(opts.exclude).map((p) => folderArg(p, '--exclude'));
  const legacy = legacyMap(cwd);
  const ctx = {
    org: site?.org, site: site?.site, sources: legacy.sources, renamed: legacy.renamed, own: legacy.own,
  };
  // the pages asked for, before anything is read, so that one in drafts/ can be asked for
  const wanted = opts.pages === undefined ? null
    : pagesArg(list(opts.pages).flatMap((e) => (fs.existsSync(path.resolve(cwd, e)) && fs.statSync(path.resolve(cwd, e)).isFile()
      ? fs.readFileSync(path.resolve(cwd, e), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      : [e])), ctx);
  const asked = [...paths, ...(wanted || []).filter((w) => typeof w === 'string')];
  // drafts/ and the block library aren't the site's pages: they're neither read nor counted as
  // pages that exist, unless the scope asks for something in them
  const skip = ['drafts/', site?.library || 'docs/library/']
    .filter((s, i, all) => all.indexOf(s) === i && !asked.some((p) => p.startsWith(s)));

  // what exists: DA's tree, or the folder's (and DA's when signed in)
  const local = from ? readFolder(from, skip) : null;
  let remote = null;
  let daNote = '';
  if (da && !(from && opts.offline)) {
    try {
      remote = await readTree(da, site.org, site.site, { skip });
    } catch (e) {
      // with --from, DA only tells which other pages exist: go on without it
      if (!from) throw e;
      daNote = ` (DA couldn't be read: ${e.message.split(':')[0]})`;
    }
  }
  ctx.docs = new Set([...(local?.docs || []), ...(remote?.docs || [])]);
  ctx.files = new Set([...(local?.files || []), ...(remote?.files || [])]);

  // the redirects sheet (legacy-redirects' "sheet"): with --from, the folder's copy at the same
  // path if it has one, else DA's. A link whose path has a row isn't a page to decide about.
  const sheet = legacy.sheet.replace(/^\/+/, '');
  let sheetNote;
  ctx.redirects = new Set();
  if (from && fs.existsSync(path.join(from, sheet))) {
    ctx.redirects = redirectSources(fs.readFileSync(path.join(from, sheet), 'utf8'));
    sheetNote = `${sheet} in ${fromLabel}`;
  } else if (remote) {
    try {
      const r = await da.get(`${DA}/source/${site.org}/${site.site}/${sheet.split('/').map(encodeURIComponent).join('/')}`);
      if (r.ok) {
        ctx.redirects = redirectSources(await r.text());
        sheetNote = `DA's /${sheet}`;
      } else if (r.status !== 404) {
        throw new Error(`Document Authoring couldn't read /${sheet} (HTTP ${r.status})`);
      }
    } catch (e) {
      if (!from) throw e;
    }
  }
  const universe = local ? local.docs : remote.docs;
  if (!universe.length) {
    throw new Error(local ? `${from} has no .html documents outside the skipped folders`
      : `Document Authoring lists no documents in ${site.org}/${site.site}: check the org and site, and that this account can see them`);
  }
  const localDocs = new Set(local?.docs || []);

  let checked = universe;
  const notes = [];
  const under = (d, prefixes) => prefixes.some((p) => (p.endsWith('/') ? d.startsWith(p) : d === p));
  if (wanted) {
    const unknown = wanted.filter((w) => typeof w !== 'string');
    const missing = wanted.filter((w) => typeof w === 'string' && !universe.includes(w));
    checked = universe.filter((d) => wanted.includes(d));
    if (unknown.length) notes.push(`Not this site's URLs, so not checked: ${unknown.map((u) => u.unknown).join(', ')}.`);
    if (missing.length) notes.push(`No document for ${missing.length} of the pages asked for: ${missing.slice(0, 10).map((m) => pageOf(m)).join(', ')}${missing.length > 10 ? ', ...' : ''}.`);
  } else if (paths.length) {
    checked = universe.filter((d) => under(d, paths));
  }
  checked = checked.filter((d) => !under(d, excludes));
  if (!checked.length) throw new Error(`No documents to check${paths.length ? ` under ${paths.join(', ')}` : ''}${wanted ? ' among the pages asked for' : ''}${excludes.length ? ` outside ${excludes.join(', ')}` : ''}.`);

  const blocks = codeBlocks(cwd, opts.ref || 'origin/main');
  const findings = [];
  const redirected = [];
  const blocksUsed = new Map();
  const toProbe = new Map(); // url -> { target, uses: [{ page, legacy }] }
  for (const file of checked) {
    // eslint-disable-next-line no-await-in-loop
    const html = localDocs.has(file) ? fs.readFileSync(path.join(from, local.read.get(file)), 'utf8') : await da.source(site.org, site.site, file);
    const doc = parseDocument(html);
    doc.links.forEach((l) => {
      const f = classifyLink(l.href, file, ctx);
      if (f) (f.type === 'redirected' ? redirected : findings).push({ ...f, page: file });
    });
    const unique = new Set(doc.images.map((i) => i.src).filter(Boolean));
    if (unique.size > MAX_IMAGES) findings.push({ type: 'image-breaks', page: file, value: `${unique.size} images`, why: `more than the ${MAX_IMAGES} or so preview fetches for a page` });
    unique.forEach((src) => {
      const c = classifyImage(src, ctx);
      if (!c) return;
      if (c.verdict === 'breaks') findings.push({ type: 'image-breaks', page: file, value: src, why: c.why });
      else if (from) {
        if (c.verdict === 'legacy') findings.push({ type: 'legacy-asset', page: file, value: src });
      } else {
        if (!toProbe.has(c.url)) toProbe.set(c.url, { target: c, uses: [] });
        toProbe.get(c.url).uses.push({ page: file, src });
      }
    });
    const noAlt = doc.images.filter((i) => i.slot === 'img' && !i.alt && i.block !== 'metadata').length;
    if (noAlt) findings.push({ type: 'alt-missing', page: file, value: file, count: noAlt });
    new Set(doc.blocks).forEach((name) => {
      blocksUsed.set(name, (blocksUsed.get(name) || 0) + 1);
      if (blocks && !NOT_BLOCKS.has(name) && !blocks.names.has(name)) findings.push({ type: 'block-no-code', page: file, value: name });
    });
  }

  // each image once: this site's DA files through the paced admin API, the rest a few at a time
  const entries = [...toProbe.values()];
  const results = await pool(entries, 6, (e) => probeImage(e.target, { da, org: site?.org, site: site?.site }));
  entries.forEach((e, i) => e.uses.forEach((u) => {
    if (results[i]) findings.push({ type: 'image-breaks', page: u.page, value: u.src, why: e.target.verdict === 'legacy' ? `${results[i]}, on the legacy site` : results[i] });
    else if (e.target.verdict === 'legacy') findings.push({ type: 'legacy-asset', page: u.page, value: u.src });
  }));

  const slash = (prefixes) => prefixes.map((p) => `/${p}`).join(', ');
  const scope = `${wanted ? `${checked.length} pages asked for` : paths.length ? `under ${slash(paths)}` : 'the whole site'}${excludes.length ? `, without ${slash(excludes)}` : ''}`;
  notes.push(...[
    from ? `Read from ${fromLabel}${remote ? `; existing pages also from DA ${site.org}/${site.site}` : `; pages outside it count as not in DA${daNote}`}. Images weren't fetched.`
      : `Read from Document Authoring, ${site.org}/${site.site}. ${toProbe.size} images fetched once each, as preview would (5 s each).`,
    skip.length ? `Skipped: ${slash(skip)}, and folders that start with ".".` : 'Skipped: folders that start with ".".',
    excludes.length ? `Left out with --exclude: ${slash(excludes)}. Links to their pages still count as links to pages that exist.` : null,
    blocks ? `Blocks checked against ${blocks.from}.` : 'Blocks not checked: no blocks/ folder here.',
    legacy.file ? `Legacy origins from ${legacy.file}: ${legacy.sources.map((s) => s.origin).join(', ') || 'none'}${legacy.renamed.size ? `, with ${legacy.renamed.size} renamed URLs` : ''}.` : 'No .migration/redirects.config.json, so links to the legacy site count as external.',
    sheetNote ? (() => {
      const paths = new Set(redirected.map((r) => r.target)).size;
      const s = (n, one, many) => `${n} ${n === 1 ? one : many}`;
      return `Redirects from ${sheetNote} (${s(ctx.redirects.size, 'row', 'rows')}): ${s(redirected.length, 'link', 'links')} to ${s(paths, 'path that isn\'t', 'paths that aren\'t')} in DA ${paths === 1 ? 'has' : 'have'} a row, so ${redirected.length === 1 ? 'it redirects and isn\'t' : 'they redirect and aren\'t'} listed.`;
    })() : `No redirects sheet found (/${sheet}), so every link to a page that isn't in DA is listed.`,
    'Not checked here: external links (link-rot-scanner, after publishing), alt text quality (image-seo, the kit\'s axe check), rendered pages (the kit\'s smoke check).',
  ].filter(Boolean));
  const now = localStamp();
  const report = reportMarkdown({
    org: site?.org, site: site?.site, from: fromLabel, scope, checked: checked.length, generated: now.slice(0, 10), notes, findings, blocksUsed,
    withFindings: new Set(findings.map((f) => f.page)).size,
  });
  const out = opts.out ? path.resolve(cwd, opts.out)
    : path.join(os.homedir(), '.import-lint', site ? `${site.org}-${site.site}` : `local-${path.basename(from)}`, now, 'report.md');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, report);
  let pdf = null;
  let pdfNote;
  try {
    pdfNote = (opts.renderPdf || renderPdf)(out);
    pdf = out.replace(/\.md$/i, '.pdf');
  } catch (e) {
    pdfNote = `PDF not made: ${e.message}. The Markdown report is complete.`;
  }
  // the same counts as the report's summary: entries (one per fix) and the pages they're on
  const groups = group(findings);
  const count = (type) => {
    const entries = groups.get(type);
    const n = new Set(entries.flatMap((e) => e.pages)).size;
    return `${entries.length}${entries.length ? ` (${n} page${n === 1 ? '' : 's'})` : ''}`;
  };
  log(`Checked ${checked.length} documents (${scope}) in ${Math.round((Date.now() - started) / 1000)} s.`);
  log(SECTIONS.map((s) => `${s.title}: ${count(s.type)}`).join('; '));
  if (redirected.length) log(`Not listed: ${redirected.length} link${redirected.length === 1 ? '' : 's'} to paths that aren't in DA but have a row in the redirects sheet.`);
  log(`Report: ${out}`);
  if (pdfNote) log(pdfNote);
  return { checked, findings, redirected, reportPath: out, pdfPath: pdf };
}

if (isMain(import.meta.url)) {
  run(async () => {
    const { opts } = parseArgs(process.argv.slice(2), { repeat: true, flags: ['offline', 'help'] });
    if (opts.help) {
      // the header comment's usage lines
      const head = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n');
      const from = head.findIndex((l) => l.startsWith('// usage:'));
      const to = head.findIndex((l, i) => i > from && !l.startsWith('//'));
      console.log(head.slice(from, to).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
      return;
    }
    const one = (k) => (Array.isArray(opts[k]) ? opts[k][opts[k].length - 1] : opts[k]);
    await audit({
      org: one('org'), site: one('site'), ref: one('ref'), out: one('out'), from: one('from'), path: opts.path, pages: opts.pages, exclude: opts.exclude, offline: Boolean(opts.offline),
    });
  });
}
