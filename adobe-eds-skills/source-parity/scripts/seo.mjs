// Compare what search engines read on our pages with the legacy pages they replace, for one page
// or every page: the status, title, description, canonical URL, robots, hreflang, Open Graph title,
// description and image, the Twitter card, the JSON-LD types and the H1. Raw HTML by default (a
// crawler's first read, before scripts run); --render reads each page after its scripts, through
// Playwright, for a legacy site that builds its head in the browser or turns scripts away.
//
// usage: node seo.mjs --ours <url> --source <url>                one page
//        node seo.mjs --ours <origin> --paths <file | a,b,c>     our pages, by path
//        node seo.mjs --ours <origin> --index [<url>]            every page in our query index
//        node seo.mjs --ours <origin> --source-urls <file>       legacy URLs (a sitemap, the site
//                                                                catalog's urls-all.json, a list)
//        node seo.mjs --pairs <file> [--ours <origin>] [--source <origin>]
//          [--map .migration/redirects.config.json] [--source <legacy origin>] [--out parity/seo]
//          [--concurrency 4] [--render] [--limit N] [--ua <string>]
//   Our path and the legacy URL map through legacy-redirects' config (its sources, and the
//   renamed-URL file it names), read from --map or .migration/redirects.config.json; without
//   one, --source is the legacy origin and the paths are the same.
//   writes <out>/report.md, report.json and pages.csv
import fs from 'node:fs';
import path from 'node:path';
import {
  DESKTOP_UA, isMain, loadPlaywright, num, parseArgs,
} from './lib/common.mjs';
import {
  SIGNALS, compare, isPlatformHost, readHead,
} from './lib/head.mjs';
import {
  LEGACY_COLUMNS, OURS_COLUMNS, decodePath, extractUrls, isPageUrl, legacyUrlFor, ourPathFor, pick, readRenamed,
  readRows, renamedIndex, sortSources,
} from '../../shared/urls/urls.mjs';

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function pool(items, size, fn) {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, size) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

// ---- which pages ----

// legacy-redirects' config: its sources and renamed URLs map our paths to legacy URLs
export function loadMap(file, { required = false } = {}) {
  if (!file || !fs.existsSync(file)) {
    if (required) throw new Error(`--map ${file}: no such file`);
    return null;
  }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const sources = sortSources(raw.sources || []);
  const renamedFile = raw.renamed && path.resolve(process.cwd(), raw.renamed);
  if (renamedFile && !fs.existsSync(renamedFile)) throw new Error(`${file}: "renamed" names ${renamedFile}, which doesn't exist (run from the project root)`);
  const rows = renamedFile ? readRenamed(renamedFile) : [];
  return { file, sources, renamed: renamedIndex(rows) };
}

const origin = (u) => new URL(u).origin;

// Git Bash turns "/about-us" into "C:/Program Files/Git/about-us" before node sees it
function ourPath(entry) {
  const e = String(entry).trim();
  if (/^[A-Za-z]:[\\/]/.test(e)) throw new Error(`"${e}" looks like a path Git Bash rewrote: write paths without their leading slash (about-us,news/), or set MSYS_NO_PATHCONV=1`);
  if (/^https?:\/\//i.test(e)) return decodePath(new URL(e).pathname);
  return decodePath(e.startsWith('/') ? e : `/${e}`);
}

// The pairs to compare, each { ours, source, how }, and what was left out
export async function buildPairs(opts, map) {
  const notes = { skipped: [] };
  const oursOrigin = opts.ours ? origin(opts.ours) : null;
  const sourceOrigin = opts.source ? origin(opts.source) : null;
  const m = {
    sources: map?.sources ? [...map.sources] : [],
    renamed: map?.renamed || renamedIndex([]),
  };
  if (sourceOrigin) m.sources = sortSources([...m.sources.filter((s) => s.prefix), { prefix: '', origin: sourceOrigin }]);
  const fromPaths = (paths) => paths.map((p) => {
    const legacy = legacyUrlFor(p, m);
    if (!legacy) { notes.skipped.push(`${p}: no legacy origin (pass --source, or --map)`); return null; }
    return { ours: `${oursOrigin}${encodeURI(p)}`, source: legacy.url, how: legacy.how };
  }).filter(Boolean);

  if (opts.pairs) {
    const rows = readRows(fs.readFileSync(opts.pairs, 'utf8'));
    const pairs = rows.map((r) => {
      let o = pick(r, OURS_COLUMNS);
      let s = pick(r, LEGACY_COLUMNS);
      if (!o || !s) return null;
      if (!/^https?:\/\//i.test(o)) o = oursOrigin ? `${oursOrigin}${encodeURI(ourPath(o))}` : null;
      if (!/^https?:\/\//i.test(s)) s = sourceOrigin ? `${sourceOrigin}${s.startsWith('/') ? '' : '/'}${s}` : null;
      if (!o || !s) { notes.skipped.push(`${JSON.stringify(r)}: a path needs --ours and --source origins`); return null; }
      return { ours: o, source: s, how: 'pairs' };
    }).filter(Boolean);
    if (!pairs.length) throw new Error(`${opts.pairs}: no rows with an ours and a source column (found: ${Object.keys(rows[0] || {}).join(', ')})`);
    return { pairs, notes };
  }
  if (!oursOrigin) throw new Error('--ours is required');
  if (opts.paths) {
    const value = String(opts.paths);
    const entries = fs.existsSync(value) ? fs.readFileSync(value, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
      : value.split(',').filter((x) => x.trim());
    return { pairs: fromPaths([...new Set(entries.map(ourPath))]), notes };
  }
  if (opts.index) {
    const url = opts.index === true ? `${oursOrigin}/query-index.json` : String(opts.index);
    const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}limit=100000`, { headers: { 'User-Agent': opts.ua || DESKTOP_UA } });
    if (!res.ok) throw new Error(`can't read ${url}: ${res.status}${/\.aem\.page$/.test(new URL(url).host) ? ' (the query index is built from published pages: try --index on the .aem.live host)' : ''}`);
    const j = await res.json();
    return { pairs: fromPaths([...new Set((j.data || []).map((r) => decodePath(r.path)).filter(Boolean))]), notes };
  }
  if (opts['source-urls']) {
    if (!m.sources.length) throw new Error('--source-urls needs the legacy origins: --map (legacy-redirects\' config) or --source');
    const pairs = [];
    extractUrls(fs.readFileSync(opts['source-urls'], 'utf8')).forEach((u) => {
      if (!isPageUrl(new URL(u).pathname)) { notes.files = (notes.files || 0) + 1; return; }
      const p = ourPathFor(u, m);
      if (!p) { notes.foreign = (notes.foreign || 0) + 1; return; }
      pairs.push({ ours: `${oursOrigin}${encodeURI(p.path)}`, source: u, how: p.how });
    });
    return { pairs, notes };
  }
  if (!opts.source) throw new Error('one page needs --ours <url> and --source <url>; many pages need --paths, --index, --source-urls or --pairs');
  return { pairs: [{ ours: String(opts.ours), source: String(opts.source), how: 'given' }], notes };
}

// ---- fetching ----

// The raw HTML, following redirects by hand to record them; 429 and 503 are retried
export async function fetchRaw(url, ua) {
  const chain = [];
  let current = url;
  for (let hop = 0; hop < 6; hop += 1) {
    let res;
    for (let attempt = 1; ; attempt += 1) {
      res = await fetch(current, { redirect: 'manual', headers: { 'User-Agent': ua, Accept: 'text/html,application/xhtml+xml' } })
        .catch((e) => ({ status: 0, error: e.cause?.code || e.message, headers: new Headers() }));
      if (![429, 503].includes(res.status) || attempt >= 3) break;
      if (res.body?.cancel) await res.body.cancel();
      await sleep(Math.min(Number(res.headers.get('retry-after')) || 2 ** attempt, 30) * 1000);
    }
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      chain.push(`${res.status} ${current}`);
      if (res.body?.cancel) await res.body.cancel();
      current = new URL(loc, current).href;
    } else {
      const type = res.headers.get('content-type') || '';
      let html = '';
      if (res.status === 200 && /html/i.test(type)) html = await res.text();
      else if (res.body?.cancel) await res.body.cancel();
      return {
        status: res.status, url: current, chain, html, xRobots: res.headers.get('x-robots-tag') || '',
        error: res.error || (res.status === 200 && !/html/i.test(type) ? `not HTML (${type || 'no content type'})` : ''),
      };
    }
  }
  return {
    status: 0, url: current, chain, html: '', xRobots: '', error: 'more than 5 redirects',
  };
}

// The HTML after the page's scripts ran
async function fetchRendered(browser, url, ua) {
  const ctx = await browser.newContext({ userAgent: ua, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  try {
    const resp = await page.goto(url, { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(1500);
    const chain = [];
    let req = resp?.request();
    while (req?.redirectedFrom()) {
      req = req.redirectedFrom();
      chain.unshift(`3xx ${req.url()}`);
    }
    const headers = resp ? await resp.allHeaders() : {};
    return {
      status: resp ? resp.status() : 0, url: page.url(), chain, html: await page.content(), xRobots: headers['x-robots-tag'] || '', error: '',
    };
  } catch (e) {
    return {
      status: 0, url, chain: [], html: '', xRobots: '', error: e.message.split('\n')[0],
    };
  } finally {
    await ctx.close();
  }
}

async function imageStatus(url, ua) {
  const head = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': ua } }).catch(() => ({ status: 0 }));
  if (head.status !== 405) return head.status;
  const get = await fetch(url, { headers: { 'User-Agent': ua } }).catch(() => ({ status: 0 }));
  if (get.body?.cancel) await get.body.cancel();
  return get.status;
}

// ---- the sweep ----

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function seo(opts = {}, log = console.log) {
  const mapFile = opts.map || (fs.existsSync(path.join('.migration', 'redirects.config.json')) ? path.join('.migration', 'redirects.config.json') : null);
  const map = loadMap(mapFile, { required: Boolean(opts.map) });
  const { pairs: all, notes } = await buildPairs(opts, map);
  const limit = num(opts.limit, 0);
  const pairs = limit ? all.slice(0, limit) : all;
  if (!pairs.length) throw new Error(`no pages to compare${notes.skipped.length ? ` (${notes.skipped.slice(0, 3).join('; ')})` : ''}`);
  const out = opts.out || path.join('parity', 'seo');
  fs.mkdirSync(out, { recursive: true });
  const ua = opts.ua || DESKTOP_UA;
  const render = Boolean(opts.render);
  const conc = num(opts.concurrency, render ? 2 : 4);
  let browser = null;
  if (render) browser = await loadPlaywright().chromium.launch();
  const get = (url) => (render ? fetchRendered(browser, url, ua) : fetchRaw(url, ua));
  // a legacy URL (a canonical) as our path: the legacy origins either way round http/https
  const m = { sources: map?.sources || [], renamed: map?.renamed };
  if (opts.source) m.sources = sortSources([...m.sources.filter((s) => s.prefix), { prefix: '', origin: origin(opts.source) }]);
  const toOurs = (u) => {
    const r = ourPathFor(u, m) || ourPathFor(u.replace(/^http:/, 'https:'), m) || ourPathFor(u.replace(/^https:/, 'http:'), m);
    return r ? r.path : null;
  };

  let done = 0;
  const results = await pool(pairs, conc, async (pair) => {
    const [o, s] = await Promise.all([get(pair.ours), get(pair.source)]);
    const row = {
      ours: pair.ours, source: pair.source, how: pair.how, oursStatus: o.status, sourceStatus: s.status, oursFinal: o.url, sourceFinal: s.url,
    };
    if (o.chain.length) row.oursRedirects = o.chain;
    if (s.chain.length) row.sourceRedirects = s.chain;
    if (o.status !== 200 || o.error) row.problem = `ours answers ${o.status || o.error}${o.error && o.status ? ` (${o.error})` : ''}`;
    else if (s.status !== 200 || s.error) row.problem = `the source answers ${s.status || s.error}${s.error && s.status ? ` (${s.error})` : ''}`;
    else {
      const oh = readHead(o.html);
      const sh = readHead(s.html);
      let img;
      if (oh.og.image) {
        try { img = await imageStatus(new URL(oh.og.image, o.url).href, ua); } catch (e) { img = 0; }
      }
      row.signals = compare({
        url: o.url, head: oh, xRobots: o.xRobots, imageStatus: img,
      }, {
        url: s.url, head: sh, xRobots: s.xRobots,
      }, { toOurs });
      row.lang = { ours: oh.lang, source: sh.lang };
      row.oursXRobots = o.xRobots;
    }
    done += 1;
    if (done % 25 === 0) log(`${done}/${pairs.length} pages`);
    return row;
  });
  if (browser) await browser.close();

  // ---- the report ----
  const compared = results.filter((r) => r.signals);
  const problems = results.filter((r) => r.problem);
  const VERDICTS = ['same', 'differs', 'missing', 'extra', 'broken', 'neither'];
  const count = (sig, v) => compared.filter((r) => r.signals[sig].verdict === v).length;
  const oursPath = (r) => { try { return decodeURI(new URL(r.ours).pathname); } catch (e) { return r.ours; } };
  const of = (sig, verdicts) => compared.filter((r) => verdicts.includes(r.signals[sig].verdict));
  const platform = compared.some((r) => isPlatformHost(new URL(r.oursFinal).host) && /noindex/i.test(r.oursXRobots || ''));

  const suffixes = new Map();
  of('title', ['differs']).forEach((r) => { if (r.signals.title.suffix) suffixes.set(r.signals.title.suffix, (suffixes.get(r.signals.title.suffix) || 0) + 1); });
  const [topSuffix, topCount] = [...suffixes.entries()].sort((a, b) => b[1] - a[1])[0] || [];
  // our description came from the first paragraph and isn't the legacy one: the legacy description was lost
  const generated = of('description', ['differs']).filter((r) => r.signals.description.generated);
  const hosts = new Map();
  compared.forEach((r) => { if (r.signals.canonical.host) hosts.set(r.signals.canonical.host, (hosts.get(r.signals.canonical.host) || 0) + 1); });

  const first = [
    ...problems.filter((r) => r.problem.startsWith('ours')).map((r) => `${oursPath(r)}: ${r.problem}`),
    ...of('robots', ['differs']).filter((r) => r.signals.robots.note === 'now noindex').map((r) => `${oursPath(r)}: now noindex (the legacy page was indexable)`),
    ...of('canonical', ['differs', 'missing']).map((r) => `${oursPath(r)}: canonical ${r.signals.canonical.ours || 'missing'}${r.signals.canonical.note ? ` (${r.signals.canonical.note})` : ''}`),
    ...of('title', ['missing']).map((r) => `${oursPath(r)}: no title (the legacy page has "${r.signals.title.source}")`),
  ];

  const label = {
    title: 'Title', description: 'Description', canonical: 'Canonical (path)', robots: 'Robots (index, follow)', hreflang: 'hreflang', 'og:title': 'Open Graph title', 'og:description': 'Open Graph description', 'og:image': 'Open Graph image', 'twitter:card': 'Twitter card', 'json-ld': 'JSON-LD types', h1: 'H1',
  };
  const md = [
    `# SEO parity: ${pairs.length === 1 ? `${pairs[0].ours} vs ${pairs[0].source}` : `${origin(pairs[0].ours)} vs ${[...new Set(pairs.map((p) => origin(p.source)))].join(', ')}`}`,
    '',
    `Fetched ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, ${render ? 'after scripts ran (--render)' : 'as raw HTML: what a crawler reads before scripts run'}. ${pairs.length} page${pairs.length === 1 ? '' : 's'}${limit && all.length > limit ? ` (the first ${limit} of ${all.length})` : ''}: ${compared.length} compared, ${problems.length} not (${problems.filter((r) => r.problem.startsWith('ours')).length} ours, ${problems.filter((r) => !r.problem.startsWith('ours')).length} legacy).${map ? ` Legacy URLs from ${map.file}${map.renamed.size ? ` (${map.renamed.size} renamed)` : ''}.` : ''}`,
    '',
    '| Signal | Same | Differs | Missing on ours | Only on ours | Broken on ours | Neither |',
    '|---|---|---|---|---|---|---|',
    ...SIGNALS.map((sig) => `| ${label[sig]} | ${VERDICTS.map((v) => count(sig, v)).join(' | ')} |`),
    '',
  ];
  if (platform) md.push('Ours answers with `X-Robots-Tag: noindex`, which the platform sends on its *.aem.page and *.aem.live hosts by design. It isn\'t counted; check the production domain after cutover.', '');
  if (hosts.size) md.push(`Our canonical URLs name ${[...hosts.entries()].map(([h, n]) => `${h} (${n})`).join(', ')}. Only paths are compared: before cutover the platform's own host is expected there.`, '');

  md.push('## Fix first', '');
  if (first.length) {
    first.slice(0, 40).forEach((x) => md.push(`- ${x}`));
    if (first.length > 40) md.push(`- ... and ${first.length - 40} more in pages.csv`);
  } else md.push('Nothing: every page answers, none became noindex, canonicals point where the legacy ones did, and every page has a title.');
  md.push('');

  md.push('## Patterns', '');
  const patterns = [];
  if (topSuffix && (topCount >= 3 || topCount === of('title', ['differs']).length)) {
    patterns.push(`${topCount} titles lack the suffix "${topSuffix}" the legacy titles end with. One row in the bulk metadata sheet fixes them all: \`html-title:suffix\` adds it to \`<title>\` only, \`title:suffix\` to the Open Graph and Twitter titles too.`);
  }
  if (generated.length) patterns.push(`${generated.length} pages have no description in their metadata, so the platform used their first paragraph of ten words or more instead of the legacy description. Carry the legacy description into each page's metadata (Description), or the bulk metadata sheet for a whole section.`);
  const lostLang = of('hreflang', ['missing']);
  if (lostLang.length) patterns.push(`${lostLang.length} pages lost hreflang alternates from the head. The platform puts alternates in the sitemap (helix-sitemap.yaml), which it recommends, or in the head with \`hreflang:{lang}\` metadata. Check the sitemap before adding them to pages.`);
  const lostLd = of('json-ld', ['missing', 'broken']);
  if (lostLd.length) patterns.push(`${lostLd.length} pages lost JSON-LD types. A page's \`json-ld\` metadata renders a block, though the platform's docs suggest code for most cases; the content-ops \`structured-data\` skill writes them.`);
  const noH1 = compared.filter((r) => r.signals.h1.verdict === 'missing');
  if (noH1.length) patterns.push(`${noH1.length} pages have no H1 where the legacy page had one (without a title in the metadata, the platform takes the title from the first H1).`);
  const langOff = compared.filter((r) => r.lang.source && !r.lang.ours);
  if (langOff.length && !render) patterns.push(`${langOff.length} pages have no \`<html lang>\` in the raw HTML. The boilerplate sets it in the browser; \`html-lang\` metadata sets it in the HTML.`);
  if (patterns.length) patterns.forEach((p) => md.push(`- ${p}`));
  else md.push('None.');
  md.push('');

  SIGNALS.forEach((sig) => {
    const rows = of(sig, ['differs', 'missing', 'broken']);
    if (!rows.length) return;
    md.push(`## ${label[sig]}: ${rows.length} to look at`, '');
    rows.slice(0, 30).forEach((r) => {
      const x = r.signals[sig];
      md.push(`- ${oursPath(r)} (${x.verdict}${x.note ? `; ${x.note}` : ''}): ours "${x.ours || ''}", legacy "${x.source || ''}"`);
    });
    if (rows.length > 30) md.push(`- ... and ${rows.length - 30} more in pages.csv`);
    md.push('');
  });
  if (problems.length) {
    md.push('## Not compared', '');
    problems.slice(0, 40).forEach((r) => md.push(`- ${oursPath(r)} <- ${r.source}: ${r.problem}`));
    if (problems.length > 40) md.push(`- ... and ${problems.length - 40} more in report.json`);
    const legacyFails = problems.filter((r) => !r.problem.startsWith('ours'));
    if (legacyFails.length && legacyFails.length >= problems.length / 2 && legacyFails.some((r) => /\b(403|429|0)\b/.test(r.problem) && !render)) {
      md.push('', 'The legacy site refused many requests: it may turn scripts away. Try --render, or fewer at a time (--concurrency 1).');
    }
    if (legacyFails.some((r) => /answers 404/.test(r.problem)) && !map?.renamed.size) {
      md.push('', 'Some legacy URLs answer 404: their paths may differ from ours (.html, capitals). Build the renamed-URL file with legacy-redirects\' renamed.mjs, or pass the pairs (--pairs) or the legacy URLs (--source-urls).');
    }
    md.push('');
  }
  if (notes.skipped.length) md.push(`Left out: ${notes.skipped.slice(0, 10).join('; ')}${notes.skipped.length > 10 ? ` (+${notes.skipped.length - 10})` : ''}`, '');
  md.push('Details: report.json (every value), pages.csv (one row per difference).', '');

  const csv = [['ours', 'source', 'signal', 'verdict', 'ours_value', 'source_value', 'note'].join(',')];
  results.forEach((r) => {
    if (r.problem) csv.push([r.ours, r.source, 'status', 'not compared', r.oursStatus, r.sourceStatus, r.problem].map(csvCell).join(','));
    else {
      SIGNALS.forEach((sig) => {
        const x = r.signals[sig];
        if (['differs', 'missing', 'broken'].includes(x.verdict)) csv.push([r.ours, r.source, sig, x.verdict, x.ours, x.source, x.note || ''].map(csvCell).join(','));
      });
    }
  });
  fs.writeFileSync(path.join(out, 'report.md'), md.join('\n'));
  fs.writeFileSync(path.join(out, 'pages.csv'), `${csv.join('\n')}\n`);
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({
    measured: new Date().toISOString(), mode: render ? 'render' : 'raw', map: map?.file || null, pages: results,
  }, null, 1));
  log(md.slice(2, 5 + SIGNALS.length + 1).join('\n'));
  log(`report: ${path.join(out, 'report.md')}`);
  return {
    results, compared, problems, out, first, patterns,
  };
}

if (isMain(import.meta.url)) {
  const { opts } = parseArgs();
  if (!opts.ours && !opts.pairs) {
    console.error('usage: node seo.mjs --ours <url> --source <url> | --ours <origin> (--paths <file|a,b> | --index [url] | --source-urls <file>) | --pairs <file>  [--map <redirects config>] [--out parity/seo] [--render] [--limit N]');
    process.exit(1);
  }
  try {
    await seo(opts);
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
