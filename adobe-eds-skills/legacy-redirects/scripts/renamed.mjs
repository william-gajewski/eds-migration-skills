// Keep the list of legacy URLs whose path changed in the import (/About_Us.html is /about-us here,
// /News/ is /news/), so that build.mjs can give each a row: to our page once it's in DA, and to
// the legacy page while something here links to it before then. After cutover these rows are what
// keeps old bookmarks, backlinks and search results working.
//
// Two inputs, either or both:
// - --list: the rows Experience Modernization Agent gives when asked to "list the source URLs whose
//   path changed, as rows for the sheet": a file with Source and Destination columns (CSV, TSV,
//   JSON, a DA sheet, or the Markdown table from the chat), as paths or URLs. It wins over the rule.
// - --urls: any file of legacy URLs (its site catalog's catalog/urls-all.json, a sitemap, a crawl's
//   list). Each one's path here comes from the import's naming rule, checked in DA.
//
// usage: node renamed.mjs [--list <file>]... [--urls <file>]... [--config .migration/redirects.config.json]
//          [--out .migration/renamed.json] [--no-da] [--org o --site s]
//   writes the renamed file (commit it with the config: it's the record of every renamed URL) and
//   sets the config's "renamed" to it. It changes nothing on the site. A report goes to
//   ~/.legacy-redirects/<org>-<site>/<time>-renamed/report.md.
//   --no-da: don't check the destinations in DA (no sign-in needed)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectSite, isMain, loadConf, loadToken, parseArgs, pool, run, stamp,
} from './lib/site.mjs';
import {
  DESTINATION_COLUMNS, SOURCE_COLUMNS, decodePath, docFile, edsPath, extractUrls, isPagePath, isPageUrl,
  legacyUrlFor, pick, readRows, servedPath, sortSources,
} from '../../shared/urls/urls.mjs';

const many = (v) => [].concat(v ?? []).filter((x) => typeof x === 'string');
const relative = (file) => path.relative(process.cwd(), path.resolve(file)).split(path.sep).join('/');

export async function renamed(opts = {}, log = console.log) {
  const lists = many(opts.list);
  const urlFiles = many(opts.urls);
  if (!lists.length && !urlFiles.length) throw new Error('usage: node renamed.mjs [--list <EMA\'s Source/Destination rows>]... [--urls <file of legacy URLs>]... [--out .migration/renamed.json] [--no-da]');
  const conf = loadConf(opts);
  const site = detectSite(opts, conf);
  const sources = sortSources(conf.sources);
  const outFile = opts.out || path.join('.migration', 'renamed.json');
  const rows = new Map();
  const notes = {
    foreign: new Set(), query: [], files: 0, unchanged: 0, identity: 0, invalid: [], badDestination: [], disagree: [], forced: [],
  };

  // a list's Source: a URL on a legacy origin, or a path in our path space (a single-host site's
  // legacy path is the same)
  const sourceOf = (value) => {
    if (/^https?:\/\//i.test(value)) {
      let u;
      try { u = new URL(value); } catch (e) { return { skip: 'invalid' }; }
      const s = sources.find((x) => x.origin === u.origin);
      if (!s) { notes.foreign.add(u.origin); return { skip: 'foreign' }; }
      if (u.search) { notes.query.push(value); return { skip: 'query' }; }
      u.hash = '';
      return { source: decodePath(`${s.prefix}${u.pathname}`), legacy: u.href };
    }
    const p = value.startsWith('/') ? value : `/${value}`;
    if (p.includes('?')) { notes.query.push(value); return { skip: 'query' }; }
    const source = decodePath(p);
    return { source, legacy: legacyUrlFor(source, { sources })?.url };
  };
  // a list's Destination: our page's path, from a path or a URL on any host
  const destinationOf = (value) => {
    let p = value;
    if (/^https?:\/\//i.test(value)) {
      try { p = new URL(value).pathname; } catch (e) { return null; }
    }
    p = decodePath(p.replace(/[?#].*$/, ''));
    if (!p.startsWith('/')) p = `/${p}`;
    p = servedPath(p.replace(/\.html$/, ''));
    return isPagePath(p) ? p : null;
  };

  // 1. the list Experience Modernization Agent gave
  for (const file of lists) {
    const table = readRows(fs.readFileSync(file, 'utf8'));
    if (!table.length) throw new Error(`${file}: no rows found (expected Source and Destination columns)`);
    if (!table.some((r) => pick(r, SOURCE_COLUMNS) && pick(r, DESTINATION_COLUMNS))) {
      throw new Error(`${file}: no Source and Destination columns (found: ${Object.keys(table[0]).join(', ')})`);
    }
    table.forEach((r) => {
      const src = pick(r, SOURCE_COLUMNS);
      const dst = pick(r, DESTINATION_COLUMNS);
      if (!src || !dst) return;
      const from = sourceOf(src);
      if (from.skip) return;
      const destination = destinationOf(dst);
      if (!destination) { notes.badDestination.push(`${src} -> ${dst}`); return; }
      if (destination === from.source) { notes.identity += 1; return; }
      rows.set(from.source, {
        source: from.source, destination, legacy: from.legacy, from: 'list',
      });
    });
  }

  // 2. legacy URLs, through the import's naming rule
  for (const file of urlFiles) {
    extractUrls(fs.readFileSync(file, 'utf8')).forEach((url) => {
      const u = new URL(url);
      const s = sources.find((x) => x.origin === u.origin);
      if (!s) { notes.foreign.add(u.origin); return; }
      if (!isPageUrl(u.pathname)) { notes.files += 1; return; }
      if (u.search) { notes.query.push(url); return; }
      const source = decodePath(`${s.prefix}${u.pathname}`);
      const p = edsPath(u.pathname);
      if (!p) { notes.invalid.push(url); return; }
      const destination = `${s.prefix}${p}`;
      if (source === destination) { notes.unchanged += 1; return; }
      // a folder URL also arrives without its slash (/News for /News/)
      const pairs = [[source, url]];
      if (source.length > 1 && source.endsWith('/')) pairs.push([source.slice(0, -1), `${u.origin}${u.pathname.slice(0, -1)}`]);
      pairs.forEach(([src, legacy]) => {
        if (src === destination) return;
        const have = rows.get(src);
        if (have) {
          if (have.from === 'list' && have.destination !== destination) notes.disagree.push({ source: src, list: have.destination, rule: destination });
          return;
        }
        rows.set(src, {
          source: src, destination, legacy, from: 'rule',
        });
      });
    });
  }
  if (!rows.size && !notes.unchanged && !notes.identity) throw new Error('no legacy URLs found in the inputs on the config\'s legacy origins');
  Object.keys(conf.force).forEach((k) => { if (rows.has(k)) notes.forced.push(k); });

  // 3. chains: a destination that is itself a renamed source
  const chains = [...rows.values()].filter((r) => rows.has(r.destination));

  // 4. is each destination a document in DA?
  const destinations = [...new Set([...rows.values()].map((r) => r.destination))];
  const token = opts['no-da'] ? null : loadToken({ optional: true });
  const inDa = new Map();
  const daFailed = [];
  if (token) {
    await pool(destinations, 6, async (d) => {
      const url = `https://admin.da.live/source/${site.org}/${site.site}${encodeURI(docFile(d))}`;
      const { status } = await fetch(url, { method: 'HEAD', headers: { Authorization: `Bearer ${token}` } }).catch(() => ({ status: 0 }));
      if (status === 200 || status === 404) inDa.set(d, status === 200);
      else daFailed.push(`${status} ${d}`);
    });
  }
  const missing = [...rows.values()].filter((r) => inDa.get(r.destination) === false);

  // 5. write the file, and point the config at it
  const list = [...rows.values()].sort((a, b) => (a.source < b.source ? -1 : 1));
  let previous = null;
  try { previous = JSON.parse(fs.readFileSync(outFile, 'utf8')).rows || null; } catch (e) { /* none yet */ }
  const was = new Map((previous || []).map((r) => [r.source, r.destination]));
  const diff = {
    added: list.filter((r) => !was.has(r.source)).length,
    changed: list.filter((r) => was.has(r.source) && was.get(r.source) !== r.destination).length,
    removed: [...was.keys()].filter((k) => !rows.has(k)).length,
  };
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, `${JSON.stringify({
    generated: new Date().toISOString(),
    inputs: [...lists.map((f) => `list: ${relative(f)}`), ...urlFiles.map((f) => `urls: ${relative(f)}`)],
    rows: list,
  }, null, 2)}\n`);
  const raw = JSON.parse(fs.readFileSync(conf.file, 'utf8'));
  const rel = relative(outFile);
  const configChanged = raw.renamed !== rel;
  if (configChanged) {
    raw.renamed = rel;
    fs.writeFileSync(conf.file, `${JSON.stringify(raw, null, 2)}\n`);
  }

  // 6. the report
  const byFrom = (f) => list.filter((r) => r.from === f).length;
  const md = [
    `# Renamed legacy URLs for ${site.org}/${site.site}: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    '',
    `- **${list.length} renamed URLs** in \`${rel}\`: ${byFrom('list')} from Experience Modernization Agent's list, ${byFrom('rule')} from the naming rule. Against the last file: ${previous ? `${diff.added} new, ${diff.changed} changed, ${diff.removed} gone` : 'none before'}.`,
    `- Unchanged paths (no row needed): ${notes.unchanged + notes.identity}. Files, not pages (PDFs, images; not listed): ${notes.files}.`,
    token ? `- In DA: ${destinations.length - missing.length - daFailed.length} of ${destinations.length} destinations have a document${missing.length ? `; **${missing.length} renamed URLs point at a path with none**` : ''}${daFailed.length ? `; ${daFailed.length} couldn't be checked (${daFailed.slice(0, 3).join(', ')})` : ''}.` : '- Destinations not checked in DA (--no-da, or no DA sign-in).',
    configChanged ? `- Set "renamed": "${rel}" in ${relative(conf.file)}.` : `- ${relative(conf.file)} already names this file.`,
    '',
    'build.mjs gives each a row: to our page once its document is in DA, to the legacy page while something here links to it before then, and none while neither is true.',
    '',
  ];
  const section = (title, items, line, more) => {
    md.push(`## ${title}`, '');
    if (!items.length) md.push('None.');
    else {
      if (more) md.push(more, '');
      items.slice(0, 40).forEach((x) => md.push(`- ${line(x)}`));
      if (items.length > 40) md.push(`- ... and ${items.length - 40} more`);
    }
    md.push('');
  };
  if (token) {
    section('Destinations with no document in DA', missing, (r) => `${r.source} -> ${r.destination} (${r.from === 'list' ? 'from the list' : 'by the rule'})`,
      'Not imported yet, or imported under another name. For a rule row, find the page\'s real path and pass Experience Modernization Agent\'s list with --list: it wins over the rule.');
  } else {
    md.push('## Destinations with no document in DA', '', 'Not checked (--no-da, or no DA sign-in). Run again signed in once the pages are imported.', '');
  }
  section('The list and the rule disagree (the list wins)', notes.disagree, (d) => `${d.source}: list ${d.list}, rule ${d.rule}`);
  section('Chains (a destination is itself renamed)', chains, (r) => `${r.source} -> ${r.destination} -> ${rows.get(r.destination).destination}`);
  section('Also forced in the config (the forced row wins)', notes.forced, (k) => `${k} -> ${conf.force[k]}`);
  section('URLs with a query string (not added)', notes.query, (u) => u,
    'A redirect row matches the path only, so these need a rule at the CDN, or none.');
  section('List rows whose destination isn\'t a page path here (not added)', notes.badDestination, (x) => x,
    'Put a row that must go elsewhere in the config\'s "force".');
  section('URLs with nothing left after the naming rule (not added)', notes.invalid, (u) => u);
  if (notes.foreign.size) md.push(`Ignored URLs on origins that aren't legacy sources in the config: ${[...notes.foreign].slice(0, 10).join(', ')}.`, '');

  const reportDir = path.join(os.homedir(), '.legacy-redirects', `${site.org}-${site.site}`, `${stamp()}-renamed`);
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, 'report.md'), md.join('\n'));
  log(md.slice(2, 6).join('\n'));
  log(`report: ${path.join(reportDir, 'report.md')}`);
  log('next: commit the file with the config, then run build.mjs.');
  return {
    rows: list, missing, notes, chains, diff, out: outFile, report: reportDir,
  };
}

if (isMain(import.meta.url)) {
  run(async () => {
    const { opts } = parseArgs();
    await renamed(opts);
  });
}
