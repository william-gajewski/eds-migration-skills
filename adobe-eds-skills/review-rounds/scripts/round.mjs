// Start a review round, or list the rounds so far. A new round is review-rounds/round-NN/, with
// inputs/ for the client's email, PDFs and screenshots (kept out of git) and an items.json to fill.
//
// usage: node round.mjs [--new] [--from "<where the feedback came from>"] [--received YYYY-MM-DD]
//   --new: start the next round; without it, list the rounds with their items, fixes and tickets
//   writes review-rounds/round-NN/items.json and inputs/ with --new
import fs from 'node:fs';
import {
  CLASSES, ROOT, isMain, loadLog, pad, parseArgs, readJson, roundDir, rounds, run, today, writeJson,
} from './lib/rounds.mjs';

export function startRound(opts = {}, log = console.log) {
  const all = rounds();
  const n = (all[all.length - 1] || 0) + 1;
  const dir = roundDir(n);
  fs.mkdirSync(`${dir}/inputs`, { recursive: true });
  const received = typeof opts.received === 'string' ? opts.received : today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(received)) throw new Error(`--received ${received}: expected YYYY-MM-DD`);
  writeJson(`${dir}/items.json`, {
    round: n,
    received,
    from: typeof opts.from === 'string' ? opts.from : '',
    items: [],
  });
  log(`started round ${n}: ${dir}/`);
  log(`put the client's email, PDFs and screenshots in ${dir}/inputs/, then write one entry per point in ${dir}/items.json (classes: ${CLASSES.join(', ')})`);
  return { n, dir };
}

export function listRounds(log = console.log) {
  const all = rounds();
  if (!all.length) {
    log(`no rounds yet in ${ROOT}/: start one with --new`);
    return [];
  }
  const ledger = loadLog();
  return all.map((n) => {
    const dir = roundDir(n);
    const items = readJson(`${dir}/items.json`, { items: [] }).items || [];
    const fixes = readJson(`${dir}/fixes.json`, { fixes: [] }).fixes || [];
    const ticketed = fixes.filter((f) => ledger.fixes[f.id]?.ticket).length;
    const triaged = items.filter((i) => CLASSES.includes(i.class)).length;
    const meta = readJson(`${dir}/items.json`, {});
    log(`round ${pad(n)} (${meta.received || '?'}${meta.from ? `, ${meta.from}` : ''}): ${items.length} items, ${triaged} triaged; ${fixes.length} fixes, ${ticketed} with a ticket`);
    return {
      n, items: items.length, triaged, fixes: fixes.length, ticketed,
    };
  });
}

if (isMain(import.meta.url)) {
  run(async () => {
    const { opts } = parseArgs(process.argv.slice(2), { flags: ['new'] });
    if (opts.new) startRound(opts);
    else listRounds();
  });
}
