// Check and annotate a round's items, once Claude has written them from the client's feedback: give
// each an id (R<round>-<nn>) and a key (its page and words), turn the page the client named into our
// path, mark a point made twice (in this round, or in an earlier one), and read each page to list
// its blocks and find the block an item's "target" text is in.
//
// usage: node items.mjs [--round N] [--host preview|live] [--no-site] [--org o --site s --ref main]
//   --round: the round (default the latest); --host: whose pages to read (default preview, where the
//   client reviews); --no-site: don't read pages (offline)
//   writes the annotations back into review-rounds/round-NN/items.json, and items.md: a table of the
//   items and the blocks on each page
import fs from 'node:fs';
import path from 'node:path';
import {
  blocksOf, cell, clip, detectSite, fetchPlain, isMain, itemKey, loadLegacyMap, loadRound, parseArgs, pathOf,
  pickRound, pool, readJson, roundDir, rounds, run, writeJson, writeText, locate,
} from './lib/rounds.mjs';

export async function annotate(opts = {}, log = console.log) {
  const n = pickRound(opts);
  const round = loadRound(n);
  const { items } = round.items;
  const legacy = loadLegacyMap();
  const site = opts['no-site'] ? null : detectSite(opts);
  const host = site && (opts.host === 'live' ? site.live : site.preview);

  // 1. ids, keys and our paths
  const taken = new Set(items.map((i) => i.id).filter((id) => new RegExp(`^R${n}-\\d+$`).test(String(id))));
  let next = 1;
  const nextId = () => {
    while (taken.has(`R${n}-${String(next).padStart(2, '0')}`)) next += 1;
    const id = `R${n}-${String(next).padStart(2, '0')}`;
    taken.add(id);
    return id;
  };
  const problems = [];
  const ids = new Set();
  items.forEach((it, i) => {
    if (!it.quote) problems.push(`#${i + 1}: no "quote"`);
    if (!it.id || !new RegExp(`^R${n}-\\d+$`).test(String(it.id)) || ids.has(it.id)) it.id = nextId();
    ids.add(it.id);
    it.path = pathOf(it.page, { legacy });
    it.key = itemKey(it.path, it.quote);
    if (it.screenshot && !fs.existsSync(`${round.dir}/${it.screenshot}`)) problems.push(`${it.id}: screenshot ${it.screenshot} isn't in ${round.dir}/`);
  });

  // 2. the same point twice: earlier in this round, or in an earlier round's items
  const firstByKey = new Map();
  items.forEach((it) => {
    const first = firstByKey.get(it.key);
    if (first && !it.duplicateOf) it.duplicateOf = first;
    if (!first) firstByKey.set(it.key, it.id);
  });
  const earlier = new Map();
  rounds().filter((r) => r < n).forEach((r) => {
    const prev = readJson(path.join(roundDir(r), 'items.json'), { items: [] }).items || [];
    prev.forEach((p) => { if (p.key && !earlier.has(p.key)) earlier.set(p.key, { id: p.id, fix: p.fix, class: p.class }); });
  });
  items.forEach((it) => {
    const e = earlier.get(it.key);
    if (e) it.seenIn = e;
    else delete it.seenIn;
  });

  // 3. the pages: their blocks, and where each target text is
  const pages = {};
  if (host) {
    const paths = [...new Set(items.map((i) => i.path).filter(Boolean))];
    await pool(paths, 6, async (p) => {
      const { status, html } = await fetchPlain(host, p);
      pages[p] = { status, html, blocks: html ? blocksOf(html).blocks.map((b) => [b.name, ...b.variants].join(' ')) : [] };
    });
    items.forEach((it) => {
      const pg = it.path && pages[it.path];
      if (!pg) return;
      it.pageStatus = pg.status;
      if (it.target && pg.html) {
        const at = locate(pg.html, it.target);
        it.located = at || { notFound: true };
      }
      if (it.block && pg.html && !pg.blocks.some((b) => b.split(' ')[0] === it.block)) problems.push(`${it.id}: block "${it.block}" isn't on ${it.path}`);
    });
  }
  writeJson(`${round.dir}/items.json`, round.items);

  // 4. the table
  const flags = (it) => [
    it.duplicateOf && `same as ${it.duplicateOf}`,
    it.seenIn && `seen in ${it.seenIn.id}${it.seenIn.fix ? ` (fix ${it.seenIn.fix})` : ''}`,
    it.pageStatus && it.pageStatus !== 200 && `page answers ${it.pageStatus}`,
    it.located?.notFound && 'target text not on the page',
  ].filter(Boolean).join('; ');
  const where = (it) => {
    if (it.located?.block) return `${it.located.block} (section ${it.located.section})`;
    if (it.located?.section) return `default content, section ${it.located.section}`;
    return it.block || '';
  };
  const md = [
    `# Round ${n}: items`,
    '',
    `${items.length} items${round.items.from ? ` from ${round.items.from}` : ''}${round.items.received ? `, received ${round.items.received}` : ''}. Pages read on ${host || 'no host (--no-site, or no site found)'}.`,
    '',
    '| Item | Page | What the client said | Where on the page | Flags |',
    '|:--|:--|:--|:--|:--|',
    ...items.map((it) => `| ${it.id} | ${cell(it.path || '(general)')}${it.width ? ` @${it.width}` : ''} | ${cell(clip(it.quote))} | ${cell(where(it))} | ${cell(flags(it))} |`),
    '',
  ];
  if (Object.keys(pages).length) {
    md.push('## Blocks on each page', '');
    Object.entries(pages).sort().forEach(([p, pg]) => md.push(`- ${p}: ${pg.html ? (pg.blocks.join(', ') || 'default content only') : `not read (${pg.status || 'no answer'})`}`));
    md.push('');
  }
  if (problems.length) md.push('## To fix in items.json', '', ...problems.map((p) => `- ${p}`), '');
  writeText(`${round.dir}/items.md`, md.join('\n'));
  log(`round ${n}: ${items.length} items; ${items.filter((i) => i.duplicateOf).length} repeat another in this round, ${items.filter((i) => i.seenIn).length} were raised before${problems.length ? `; ${problems.length} problems (see items.md)` : ''}`);
  log(`table: ${round.dir}/items.md`);
  return { n, items, pages, problems };
}

if (isMain(import.meta.url)) run(async () => { await annotate(parseArgs(process.argv.slice(2), { flags: ['no-site'] }).opts); });
