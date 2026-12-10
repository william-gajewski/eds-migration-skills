// Write the reply to the client for a round: a line for each point they made, with what we'll do or
// have done and where to check it, then the questions we need them to answer. A point is "Fixed"
// only once verify.mjs passed its fix after the point was filed. Also the round's summary (counts by
// class, tickets, fixed, open, waiting on the client) for the project's records.
//
// usage: node reply.mjs [--round N] [--host preview|live] [--org o --site s --ref main]
//   --host: where "where to check" links point (default preview, where the client reviews)
//   writes review-rounds/round-NN/reply.md (render it with render-pdf.mjs) and summary.json
import { loadConfig } from './lib/jira.mjs';
import {
  CLASSES, TICKET_CLASSES, cell, clip, detectSite, isMain, loadLog, loadRound, parseArgs, passedFor, pickRound, run,
  writeJson, writeText,
} from './lib/rounds.mjs';

const longDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', {
  month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

export function reply(opts = {}, log = console.log) {
  const n = pickRound(opts);
  const round = loadRound(n);
  const ledger = loadLog();
  const conf = loadConfig({ optional: true });
  const site = detectSite(opts);
  const host = site && (opts.host === 'live' ? site.live : site.preview);
  const items = round.items.items;
  const untriaged = items.filter((i) => !CLASSES.includes(i.class));
  if (untriaged.length) throw new Error(`${untriaged.length} items have no class yet (${untriaged.map((i) => i.id || i.quote?.slice(0, 30)).join(', ')}): triage them first`);

  const number = new Map(items.map((it, i) => [it.id, i + 1]));
  const fixOf = (it) => (it.fix ? ledger.fixes[it.fix] || null : null);
  const state = (it) => {
    if (!TICKET_CLASSES.includes(it.class)) return it.class;
    return passedFor(fixOf(it), it.id) ? 'fixed' : 'to-fix';
  };
  const answerOf = (it) => {
    const s = state(it);
    const same = it.duplicateOf && number.has(it.duplicateOf) ? `Same point as ${number.get(it.duplicateOf)}. ` : '';
    const ticket = conf?.clientSeesJira && fixOf(it)?.ticket ? ` (${fixOf(it).ticket})` : '';
    if (it.answer) return `${same}${it.answer}${ticket}`;
    if (s === 'fixed') return `${same}Fixed.${ticket}`;
    return `${same}We'll fix this.${ticket}`;
  };
  const where = (it) => (state(it) === 'fixed' && it.path && host ? `[${it.path}](${host}${encodeURI(it.path)})` : '');

  const byClass = Object.fromEntries(CLASSES.map((c) => [c, items.filter((i) => i.class === c).length]).filter(([, v]) => v));
  const fixed = items.filter((i) => state(i) === 'fixed').length;
  const toFix = items.filter((i) => state(i) === 'to-fix').length;
  const questions = items.filter((i) => ['question', 'not-reproduced'].includes(i.class));
  const when = round.items.received || new Date().toISOString().slice(0, 10);
  // the verb agrees with the count: "1 works", "2 work"
  const verb = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const parts = [
    toFix && `${toFix} we'll fix`,
    fixed && `${fixed} fixed`,
    byClass['as-is'] && verb(byClass['as-is'], 'works as the current site does', 'work as the current site does'),
    byClass['out-of-scope'] && `${byClass['out-of-scope']} out of scope`,
    byClass.platform && `${byClass.platform} the platform doesn't allow`,
    questions.length && verb(questions.length, 'needs more from you', 'need more from you'),
  ].filter(Boolean);

  const md = [
    '---',
    `title: "Review round ${n}: our answers"`,
    `subtitle: "Your comments of ${longDate(when)}${round.items.from ? ` (${round.items.from.replace(/"/g, '\'')})` : ''}"`,
    `date: "${longDate(new Date().toISOString().slice(0, 10))}"`,
    '---',
    '',
    '# Summary',
    '',
    `You made ${items.length} point${items.length === 1 ? '' : 's'}: ${parts.join(', ')}.`,
    '',
    '# Our answers',
    '',
    '| # | Page | What you said | Our answer | Where to check |',
    '|:--|:--|:--|:--|:--|',
    ...items.map((it) => `| ${number.get(it.id)} | ${cell(it.path || 'General')} | ${cell(clip(it.quote, 160))} | ${cell(answerOf(it))} | ${where(it)} |`),
    '',
  ];
  if (questions.length) {
    md.push('# What we need from you', '');
    questions.forEach((it) => md.push(`- **${number.get(it.id)}.** ${it.answer}`));
    md.push('');
  }
  const file = `${round.dir}/reply.md`;
  writeText(file, md.join('\n'));

  const fixes = [...new Set(items.filter((i) => i.fix).map((i) => i.fix))];
  const summary = {
    round: n,
    received: round.items.received || null,
    from: round.items.from || null,
    written: new Date().toISOString(),
    items: items.length,
    byClass,
    fixes: fixes.length,
    tickets: fixes.filter((f) => ledger.fixes[f]?.ticket).length,
    fixed,
    open: toFix,
    waitingOnClient: questions.map((i) => i.id),
  };
  writeJson(`${round.dir}/summary.json`, summary);
  log(`round ${n}: ${items.length} point${items.length === 1 ? '' : 's'}; ${parts.join(', ')}`);
  log(`reply: ${file} (render-pdf.mjs makes the PDF); summary: ${round.dir}/summary.json`);
  return { file, summary };
}

if (isMain(import.meta.url)) run(async () => { reply(parseArgs(process.argv.slice(2)).opts); });
