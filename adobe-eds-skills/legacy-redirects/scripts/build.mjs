// Build the redirects sheet that keeps a partly migrated site free of 404s: every internal link that
// 404s on the new site goes to the same page on the legacy site, or to our page when the legacy
// site itself redirects to one we have, or when the link is written the legacy way (/x.html, /X or
// /x/ for our /x). Rows already in the sheet are re-checked, so a path that now has a DA document
// drops out. Legacy URLs whose path changed in the import (config "renamed", which renamed.mjs
// writes) get a row to our page once it's in DA, whether or not anything links to them.
//
// Paths are compared as delivery matches them: decoded, with case, ".html" and a trailing slash
// kept. /x.html, /X and /x/ answer 404 where /x is a page, and a row for /x catches none of them.
//
// It reads links from every page in the live query index, the fragments (config "fragments", plus
// the nav and footer paths in the bulk metadata sheet) and the link columns of config "sheets",
// on live and preview.
//
// usage: node build.mjs [--config .migration/redirects.config.json] [--out <dir>]
//          [--org o --site s --ref main] [--concurrency 8]
//   writes <out>/redirects.json (DA sheet format) and <out>/report.md; changes nothing on the site.
//   Read the report, check the file (check.mjs --file), then upload that file (upload.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  UA, adminFetch, detectSite, iso, isMain, loadConf, loadToken, normPath, parseArgs, pool, rowsOf, run, siteFetch, stamp,
} from './lib/site.mjs';
import {
  decodePath, docFile, edsPath, isPagePath, isPageUrl, renamedIndex,
} from '../../shared/urls/urls.mjs';

// The pages here that a path written the legacy way can mean, most likely first: without the
// trailing slash, without ".html", or named by the import's rule (/About_Us.html, /News/)
export function variants(p) {
  const noSlash = p.length > 1 ? p.replace(/\/+$/, '') : p;
  const out = [noSlash, noSlash.replace(/\.html?$/i, ''), edsPath(p), edsPath(noSlash)];
  return [...new Set(out)].filter((v) => v && v !== p && isPagePath(v));
}

// The report's line on DA's copy of the sheet, where another batch's regenerated sheet may be
// waiting unpublished. daStatus is the HTTP status of reading it, daDiff the row counts on one side
// only when it could be read.
export function daSheetLine(sheet, daStatus, daDiff) {
  if (daStatus === 404) return `- DA has no ${sheet} yet: uploading creates it.`;
  if (!daDiff) return `- **Couldn't read DA's ${sheet}** (HTTP ${daStatus}): look at it in DA before uploading, since someone's regenerated sheet may be waiting there.`;
  if (daDiff.onlyDa || daDiff.onlyLive) return `- **DA's ${sheet} differs from live** (${daDiff.onlyDa} rows only in DA, ${daDiff.onlyLive} only live): someone's regenerated sheet may be waiting there. Uploading replaces it; find out whose it is first.`;
  return `- DA's ${sheet} has the same rows as live.`;
}

export async function build(opts = {}, log = console.log) {
  const conf = loadConf(opts);
  const site = detectSite(opts, conf);
  const auth = { Authorization: `Bearer ${loadToken()}` };
  const conc = Number(opts.concurrency || 8);
  const out = opts.out || path.join(os.homedir(), '.legacy-redirects', `${site.org}-${site.site}`, stamp());
  fs.mkdirSync(out, { recursive: true });
  const renamed = renamedIndex(conf.renamedRows);
  const cutover = new Set(conf.cutoverOrigins);

  // Responses that are neither a success nor a 404 (rate limiting, server errors) mean the run saw
  // an incomplete site: stop before writing a sheet. (A sheet built from 429s once came out with 13
  // of its 466 rows.)
  const failures = [];
  const note = (res, url) => {
    if (!res.ok && res.status !== 404) failures.push(`${res.status} ${url}`);
    return res;
  };
  const getJson = async (url) => {
    const r = note(await siteFetch(url, { headers: UA }), url);
    return r.ok ? r.json() : null;
  };
  const ownHosts = new Set([new URL(site.live).host, new URL(site.preview).host, ...(conf.ownOrigins || []).map((o) => new URL(o).host)]);

  // 1. what to read: pages, fragments, sheets
  const index = await getJson(`${site.live}${conf.index || '/query-index.json'}?limit=100000`);
  if (!index) throw new Error(`can't read the live query index (${conf.index || '/query-index.json'})`);
  const meta = conf.bulkMetadata === false ? null : await getJson(`${site.live}${conf.bulkMetadata || '/metadata.json'}?limit=10000`);
  const metaFragments = (meta?.data || []).flatMap((r) => [r.nav, r.footer, r.Nav, r.Footer]).filter((v) => typeof v === 'string' && v.startsWith('/'));
  const fragments = [...new Set(['/nav', '/footer', ...metaFragments, ...conf.fragments].map(normPath))];
  // index paths as they are: a folder's page (/news/) has its links at /news/index.plain.html, and
  // /news.plain.html redirects to a 404
  const pages = [...new Set([...fragments, ...index.data.map((r) => decodePath(r.path))])];
  const plainUrl = (host, p) => `${host}${encodeURI(p.endsWith('/') ? `${p}index` : p)}.plain.html`;

  // 2. internal links, and which documents link to them
  const from = new Map();
  const add = (p, doc) => {
    if (!from.has(p)) from.set(p, new Set());
    from.get(p).add(doc);
  };
  // absolute links to the legacy site, by the path they'd have here: imports keep them, and they
  // leave the site even once we have the page
  const legacyHosts = new Map(conf.sources.map((s) => [new URL(s.origin).host, s]));
  const legacyLinks = new Map();
  const internal = (href, doc) => {
    if (/\{\{|%7B%7B/i.test(href) || href.startsWith('//')) return; // tokens filled in the browser
    let u;
    try { u = new URL(href, site.live); } catch (e) { return; }
    if (!href.startsWith('/') && !ownHosts.has(u.host)) {
      const s = legacyHosts.get(u.host);
      if (s && isPageUrl(u.pathname)) { // pages, not files
        const p = decodePath(`${s.prefix || ''}${u.pathname}`);
        if (!legacyLinks.has(p)) legacyLinks.set(p, { href, docs: new Set() });
        legacyLinks.get(p).docs.add(doc);
      }
      return;
    }
    const p = decodePath(u.pathname);
    if (conf.ignore.some((re) => re.test(p))) return;
    add(p, doc);
  };
  const crawl = [...pages.map((p) => [site.live, p]), ...fragments.map((p) => [site.preview, p])];
  await pool(crawl, conc, async ([host, p]) => {
    const url = plainUrl(host, p);
    const res = note(await siteFetch(url, { headers: UA }), url);
    if (!res.ok) return;
    const html = await res.text();
    [...html.matchAll(/href="([^"]+)"/g)].forEach(([, h]) => internal(h.replace(/&amp;/g, '&'), p));
  });
  // sheet link columns; a row's source column (the item's URL on the legacy site) is its destination
  const listed = new Map();
  await pool(conf.sheets.flatMap((s) => [[site.live, s], [site.preview, s]]), 4, async ([host, s]) => {
    const j = await getJson(`${host}${s.path}?limit=100000`);
    (j?.data || []).forEach((row) => {
      const link = String(row[s.linkColumn || 'Link'] || '');
      if (!link.startsWith('/') || link.startsWith('//')) return;
      const p = decodePath(new URL(link, site.live).pathname);
      add(p, `sheet ${s.path}`);
      if (s.sourceColumn && row[s.sourceColumn]) listed.set(p, row[s.sourceColumn]);
    });
  });
  const targets = [...from.keys()];

  // 3. which of them 404 on live
  const statuses = await pool(targets, conc + 2, async (p) => {
    const url = `${site.live}${encodeURI(p)}`;
    const r = await siteFetch(url, { method: 'HEAD', redirect: 'manual', headers: UA });
    if (r.status === 429 || r.status >= 500) failures.push(`${r.status} ${url}`);
    return [p, r.status];
  });
  const dead = statuses.filter(([, s]) => s === 404).map(([p]) => p);
  const known = new Map(statuses);
  const liveStatus = async (p) => {
    if (!known.has(p)) known.set(p, (await siteFetch(`${site.live}${encodeURI(p)}`, { method: 'HEAD', redirect: 'manual', headers: UA })).status);
    return known.get(p);
  };
  // our live page for a legacy path: its renamed row, the path itself, or a variant of it
  const livePageFor = async (p) => {
    const tries = [...new Set([renamed.bySource.get(p)?.destination, p, ...variants(p)].filter(Boolean))];
    for (const t of tries) {
      if (await liveStatus(t) === 200) return t;
    }
    return null;
  };
  const legacyOurs = (await pool([...legacyLinks.keys()], conc + 2, async (p) => {
    const ours = await livePageFor(p);
    return ours ? { p, ours } : null;
  })).filter(Boolean);

  // 4. the sheet as it is: live, and DA (another batch's regenerated sheet may be waiting there)
  const live = await getJson(`${site.live}${conf.sheet}?limit=100000`);
  const currentRows = live?.data || [];
  const daRes = await fetch(`https://admin.da.live/source/${site.org}/${site.site}${conf.sheet}`, { headers: auth });
  const daRows = daRes.ok ? rowsOf(await daRes.json()) : null;
  const key = (r) => `${r.Source} -> ${r.Destination}`;
  const daDiff = daRows ? {
    onlyDa: daRows.filter((r) => !currentRows.some((c) => key(c) === key(r))).length,
    onlyLive: currentRows.filter((c) => !daRows.some((r) => key(c) === key(r))).length,
  } : null;

  if (failures.length) {
    throw new Error(`stopped: ${failures.length} requests failed (e.g. ${failures.slice(0, 3).join('; ')}). Nothing written; run again later.`);
  }

  // 5. one row per candidate path, or a reason it gets none
  const sourceOf = (p) => {
    const s = conf.sources.find((x) => !x.prefix || p === x.prefix || p.startsWith(`${x.prefix}/`));
    return { ...s, prefix: s.prefix || '', path: p.slice((s.prefix || '').length) || '/' };
  };
  // A DA answer other than 200 or 404 (401, 429, 5xx) says nothing about the document: treating it
  // as "no document" would keep a row over a page. Record it, and stop before writing.
  const daDoc = async (doc) => {
    const url = `https://admin.da.live/source/${site.org}/${site.site}${encodeURI(doc)}`;
    const { status } = await fetch(url, { method: 'HEAD', headers: auth }).catch(() => ({ status: 0 }));
    if (status !== 200 && status !== 404) failures.push(`${status} ${url}`);
    return status === 200;
  };
  // the DA page a path written the legacy way means, or a folder index there
  const daPageFor = async (p) => {
    for (const v of variants(p)) {
      if (await daDoc(docFile(v))) return v;
      if (!v.endsWith('/') && await daDoc(`${v}/index.html`)) return `${v}/`;
    }
    return null;
  };
  // the legacy page itself: a row to it, to our page when the legacy site redirects to one we have,
  // or none when it's gone
  const legacyRow = async (p, given) => {
    const s = sourceOf(p);
    const list = listed.get(p);
    const legacyUrl = list || given || `${s.origin}${encodeURI(s.path)}`;
    const src = await fetch(legacyUrl, { headers: UA }).catch(() => ({ status: 0 }));
    if (src.body?.cancel) src.body.cancel();
    // rate limiting or an outage on the legacy site would drop good rows: stop instead
    if ([0, 429, 502, 503, 504].includes(src.status)) failures.push(`${src.status} ${legacyUrl}`);
    if (src.status !== 200) return { skip: `the legacy page returns ${src.status}: fix the link`, kind: 'source' };
    if (list) return { Source: p, Destination: list, why: 'listed source URL' };
    const { origin } = new URL(legacyUrl);
    const final = new URL(src.url);
    const finalSource = conf.sources.find((x) => new URL(x.origin).origin === final.origin);
    if (finalSource && decodePath(final.pathname) !== decodePath(new URL(legacyUrl).pathname)) {
      // the legacy site itself redirects: when we have that page, send visitors to ours
      const ours = await livePageFor(decodePath(`${finalSource.prefix || ''}${final.pathname}`));
      if (ours) return { Source: p, Destination: ours, why: 'the legacy site redirects to a page we have' };
    }
    const offsite = final.origin !== origin;
    const keep = !offsite || s.offsite === 'keep';
    const dest = given || `${s.origin}${s.path}`;
    return { Source: p, Destination: keep ? dest : src.url, why: offsite ? `the legacy page redirects off-site${keep ? ' (kept: config offsite "keep")' : ''}` : 'legacy page' };
  };
  // a legacy URL whose path changed in the import: to our page once it's in DA; before that, a row
  // only while something here links to it, to the legacy page
  const renamedRow = async (p, r) => {
    if (isPagePath(p) && await daDoc(docFile(p))) return { skip: 'renamed, but the legacy path is a page here: a row would hide it', kind: 'renamed-conflict' };
    if (await daDoc(docFile(r.destination))) return { Source: p, Destination: r.destination, why: 'renamed in the import: our page', kind: 'renamed' };
    if (!from.has(p)) return { skip: 'renamed: its page isn\'t in DA yet, and nothing here links to it', kind: 'renamed-waiting' };
    return { ...(await legacyRow(p, r.legacy)), renamed: true };
  };
  const classify = async (p) => {
    if (conf.force[p]) return { Source: p, Destination: conf.force[p], why: `forced (config)${conf.forceWhy[p] ? `: ${conf.forceWhy[p]}` : ''}` };
    const r = renamed.bySource.get(p);
    if (r) return renamedRow(p, r);
    if (isPagePath(p)) {
      if (await daDoc(docFile(p))) return { skip: 'has a DA document', kind: 'doc' };
      if (p !== '/' && !p.endsWith('/') && await daDoc(`${p}/index.html`)) return { Source: p, Destination: `${p}/`, why: 'folder index: served with the trailing slash' };
    }
    // /x.html, /X or /x/ where /x is a page here (a path that is already a page's own form has no
    // variants, so this costs nothing for it)
    const ours = await daPageFor(p);
    if (ours) return { Source: p, Destination: ours, why: 'written the legacy way (.html, capitals or a trailing slash): our page', kind: 'variant' };
    return legacyRow(p);
  };
  const exact = (s) => decodePath(String(s || ''));
  const candidates = [...new Set([...dead, ...currentRows.map((r) => exact(r.Source)), ...Object.keys(conf.force), ...renamed.bySource.keys()])].sort();
  const results = await pool(candidates, 6, async (p) => ({ p, ...(await classify(p)) }));
  if (failures.length) {
    throw new Error(`stopped: ${failures.length} requests failed while classifying (e.g. ${failures.slice(0, 3).join('; ')}). Nothing written; run again later.`);
  }
  const rows = results.filter((r) => r.Source).map(({ Source, Destination }) => ({ Source, Destination }));

  // 6. rows that drop out: is the page they stood for published? If not, it 404s once the sheet is.
  // A path's live status: a page has a real source document; a row alone shows "markup:*".
  const published = async (p) => {
    const st = await adminFetch(`https://admin.hlx.page/status/${site.org}/${site.site}/${site.ref}${p === '/' ? '/index' : encodeURI(p.replace(/\/$/, '/index'))}`, { headers: auth });
    const lv = st.ok ? ((await st.json()).live || {}) : null;
    if (!lv) return `unknown (status ${st.status})`;
    return lv.status === 200 && lv.sourceLocation && lv.sourceLocation !== 'markup:*' ? iso(lv.lastModified) : false;
  };
  const before = new Map(currentRows.map((r) => [exact(r.Source), r.Destination]));
  const after = new Set(rows.map((r) => r.Source));
  const dropped = await pool(results.filter((r) => before.has(r.p) && !after.has(r.p)), 4, async (r) => ({
    ...r, was: before.get(r.p), published: r.kind === 'doc' ? await published(r.p) : null,
  }));
  const added = rows.filter((r) => !before.has(r.Source));
  const changed = rows.filter((r) => before.has(r.Source) && before.get(r.Source) !== r.Destination);
  // new and changed rows to a page here: a row to a page that isn't published leads to a 404
  const toUs = await pool([...added, ...changed].filter((r) => r.Destination.startsWith('/')), 4, async (r) => [r.Source, await published(r.Destination)]);
  const destPublished = new Map(toUs);
  const unpublishedLinks = results.filter((r) => r.kind === 'doc' && !before.has(r.p) && dead.includes(r.p));
  const brokenSource = results.filter((r) => r.kind === 'source');
  const legacyWritten = results.filter((r) => r.kind === 'variant' && from.has(r.p));
  const ren = {
    ours: results.filter((r) => r.kind === 'renamed'),
    legacy: results.filter((r) => r.renamed && r.Source),
    waiting: results.filter((r) => r.kind === 'renamed-waiting'),
    conflict: results.filter((r) => r.kind === 'renamed-conflict'),
  };
  const atCutover = rows.filter((r) => {
    try { return cutover.has(new URL(r.Destination, 'https://this.site').origin); } catch (e) { return false; }
  });

  // 7. write the sheet and the report
  const sheetFile = path.join(out, path.basename(conf.sheet));
  fs.writeFileSync(sheetFile, `${JSON.stringify({
    total: rows.length, offset: 0, limit: rows.length, data: rows, ':type': 'sheet',
  }, null, 2)}\n`);
  const linkers = (p) => [...(from.get(p) || [])].slice(0, 3).join(', ') + ((from.get(p)?.size || 0) > 3 ? ` (+${from.get(p).size - 3})` : '');
  const pub = (v) => {
    if (v === null || v === undefined) return 'n/a';
    if (v === false) return '**NO: it 404s once this sheet is published; publish the page with it**';
    return String(v).startsWith('unknown') ? v : `yes (${v})`;
  };
  const destNote = (r) => (destPublished.get(r.Source) === false ? ' (**the page isn\'t published: publish it with the sheet**)' : '');
  const md = [
    `# Redirects for ${site.org}/${site.site}: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    '',
    `- Read ${pages.length} pages and fragments (${fragments.length} fragments), ${conf.sheets.length} sheets: ${targets.length} internal link targets, ${dead.length} return 404 on live.`,
    `- Sheet: **${rows.length} rows** (live has ${currentRows.length}): ${added.length} new, ${changed.length} changed, ${dropped.length} dropped. Written to \`${sheetFile}\`.`,
    daSheetLine(conf.sheet, daRes.status, daDiff),
    ...(renamed.size ? [`- Renamed legacy URLs (${conf.renamed}, ${renamed.size}): ${ren.ours.length} go to our page, ${ren.legacy.length} to the legacy page (linked here, page not in DA yet), ${ren.waiting.length} wait for their page, ${ren.conflict.length} conflict with a page.`] : []),
    ...(cutover.size ? [`- ${atCutover.length ? `**${atCutover.length} rows point at an origin that serves this site after cutover**` : 'No rows point at an origin that serves this site after cutover'} (${[...cutover].join(', ')}).`] : []),
    '',
    '## Dropped rows: check before publishing',
    '',
    dropped.length ? '| Path | Was | Why dropped | Page published? |\n|---|---|---|---|' : 'None.',
    ...dropped.map((r) => `| ${r.p} | ${r.was} | ${r.skip || r.why} | ${pub(r.published)} |`),
    '',
    '## New and changed rows',
    '',
    ...(added.length || changed.length ? [
      ...added.map((r) => `- new: ${r.Source} -> ${r.Destination}${destNote(r)}`),
      ...changed.map((r) => `- changed: ${r.Source}: ${before.get(r.Source)} -> ${r.Destination}${destNote(r)}`),
    ] : ['None.']),
    '',
    '## Links to pages that exist in DA but aren\'t published (they 404 until published)',
    '',
    ...(unpublishedLinks.length ? unpublishedLinks.map((r) => `- ${r.p} (linked from ${linkers(r.p)})`) : ['None.']),
    '',
    '## Links whose legacy page doesn\'t exist either (fix the link)',
    '',
    ...(brokenSource.length ? brokenSource.map((r) => `- ${r.p}: ${r.skip} (linked from ${linkers(r.p)})`) : ['None.']),
    '',
    '## Links written the legacy way to pages this site has (link to the page\'s own path)',
    '',
    ...(legacyWritten.length ? [
      `${legacyWritten.length} links: /x.html, /X and /x/ answer 404 where /x is the page, so each needs its row until the link is fixed.`,
      '',
      ...legacyWritten.slice(0, 60).map((r) => `- ${r.p} -> ${r.Destination} (linked from ${linkers(r.p)})`),
      ...(legacyWritten.length > 60 ? [`- ... and ${legacyWritten.length - 60} more`] : []),
    ] : ['None.']),
    '',
    '## Absolute links to the legacy site for pages this site has (make them relative)',
    '',
    ...(legacyOurs.length ? [
      `${legacyOurs.length} pages: each of these links leaves the site although the page is here.`,
      '',
      ...legacyOurs.slice(0, 60).map(({ p, ours }) => {
        const { href, docs } = legacyLinks.get(p);
        return `- ${ours}: ${href} (in ${[...docs].slice(0, 3).join(', ')}${docs.size > 3 ? ` (+${docs.size - 3})` : ''})`;
      }),
      ...(legacyOurs.length > 60 ? [`- ... and ${legacyOurs.length - 60} more`] : []),
    ] : ['None.']),
    '',
  ];
  if (renamed.size) {
    md.push('## Renamed legacy URLs', '');
    md.push(`- To our page: ${ren.ours.length}. To the legacy page, because something here links to them before their page is in DA: ${ren.legacy.length}. Waiting for their page (no row yet): ${ren.waiting.length}.`);
    if (ren.conflict.length) {
      md.push(`- **Conflicts: ${ren.conflict.length}.** The legacy path is a page here too, so a row would hide that page. Fix the renamed file, or rename the page:`);
      ren.conflict.slice(0, 30).forEach((r) => md.push(`  - ${r.p} (renamed to ${renamed.bySource.get(r.p).destination})`));
    }
    md.push('');
  }
  if (cutover.size) {
    md.push('## Rows that break at cutover', '');
    if (atCutover.length) {
      md.push(`These rows send visitors to ${[...cutover].join(', ')}, which serves this site after cutover: a row to the same path loops, and one to another path lands on a page that may not be here. Migrate those pages before cutover, or point the legacy source at a host that stays up (\`sources[].origin\`). \`check.mjs --cutover\` checks the sheet as it will behave then.`, '');
      atCutover.slice(0, 60).forEach((r) => md.push(`- ${r.Source} -> ${r.Destination}`));
      if (atCutover.length > 60) md.push(`- ... and ${atCutover.length - 60} more`);
    } else md.push('None.');
    md.push('');
  }
  fs.writeFileSync(path.join(out, 'report.md'), md.join('\n'));
  log(md.slice(0, md.indexOf('', 2)).filter((l) => l !== '').join('\n'));
  log(`report: ${path.join(out, 'report.md')}`);

  log(`next: read the report, check the file (check.mjs --file "${sheetFile}"), then upload it (upload.mjs "${sheetFile}").`);
  if (opts.upload) log('(build doesn\'t upload: upload the reviewed file with upload.mjs)');
  return {
    rows, added, changed, dropped, dead, out, legacyOurs, legacyWritten, renamed: ren, atCutover, destPublished,
  };
}

if (isMain(import.meta.url)) run(async () => { await build(parseArgs().opts); });
