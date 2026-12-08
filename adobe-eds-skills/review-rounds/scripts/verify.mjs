// Check the fixes whose tickets the team has closed, before the client hears they're fixed. A text
// check reads the page itself (preview by default); a look needs a person, who passes the result and
// the evidence in. A fix that passes gets a comment with the evidence; one that fails gets the
// comment and its closed ticket is reopened (an open one is left as it is). A fix that passed is
// checked again once the client raises it again. Without --apply nothing in Jira changes.
//
// usage: node verify.mjs [--host preview|live] [--statuses <file>] [--result F1-02=pass|fail]...
//          [--evidence F1-02=<file>]... [--note F1-02=<text>]... [--all] [--apply] [--offline]
//          [--org o --site s --ref main]
//   --statuses: the tickets' statuses from a file ({ "KEY-1": "Done" }, or a Jira search's JSON)
//   instead of asking Jira; --result, --evidence, --note: what a person found for a fix (repeat
//   them); --all: check fixes that passed before, too; --offline: don't ask Jira
//   writes review-rounds/verify-<date>.md (a report of changes made in Jira is kept: a later run that
//   day writes verify-<date>-2.md); with --apply, the comments, the reopenings and the record
import fs from 'node:fs';
import path from 'node:path';
import {
  adf, browseUrl, jiraClient, loadConfig, loadCredentials, noReopen, reopenTransition,
} from './lib/jira.mjs';
import {
  LOG, ROOT, cell, clip, detectSite, fetchPlain, isMain, loadLog, normText, parseArgs, passedAll, readJson, run, textOf,
  today, writeJson, writeText,
} from './lib/rounds.mjs';

// the heading of a report's record of what --apply did in Jira
const APPLIED = '## Done in Jira';

// "F1-02=pass" options, as { F1-02: "pass" }
const pairs = (v) => Object.fromEntries([].concat(v || []).filter((x) => typeof x === 'string' && x.includes('='))
  .map((x) => [x.slice(0, x.indexOf('=')).trim(), x.slice(x.indexOf('=') + 1).trim()]));

// statuses from a file: { "KEY-1": "Done" }, { "KEY-1": { "name", "category" } }, or a search result
function readStatuses(file) {
  const j = readJson(file, null);
  if (!j) throw new Error(`--statuses ${file}: no such file`);
  const out = {};
  const issues = Array.isArray(j) ? j : j.issues;
  if (Array.isArray(issues)) {
    issues.forEach((i) => {
      const s = i.fields?.status;
      if (i.key && s) out[i.key] = { name: s.name, category: s.statusCategory?.key || null };
    });
  } else {
    Object.entries(j).forEach(([k, v]) => {
      out[k] = typeof v === 'string' ? { name: v, category: null } : { name: v.name, category: v.category || null };
    });
  }
  return out;
}
const isDone = (s) => Boolean(s && (s.category === 'done' || (!s.category && /^(done|closed|resolved|fixed)$/i.test(s.name || ''))));

// The day's report. One that records changes made in Jira is kept: a later run that day takes the
// next free name.
function reportFile() {
  const base = `${ROOT}/verify-${today()}`;
  for (let k = 1; ; k += 1) {
    const file = k === 1 ? `${base}.md` : `${base}-${k}.md`;
    if (!fs.existsSync(file) || !fs.readFileSync(file, 'utf8').includes(APPLIED)) return file;
  }
}

export async function verify(opts = {}, log = console.log) {
  const ledger = loadLog();
  const withTickets = Object.entries(ledger.fixes).filter(([, f]) => f.ticket);
  if (!withTickets.length) throw new Error(`no fixes with a ticket in ${LOG} yet: file them with tickets.mjs --apply`);
  const conf = loadConfig({ optional: true });
  const creds = opts.offline ? null : loadCredentials({ optional: true });
  const online = Boolean(conf && creds && !opts.offline);
  if (opts.apply && !online) throw new Error('--apply needs .migration/jira.json and a Jira sign-in, and not --offline');
  const client = online ? jiraClient(conf, creds) : null;
  const results = pairs(opts.result);
  const evidence = pairs(opts.evidence);
  const notes = pairs(opts.note);
  // a fix named with no ticket in the record (a typo, or not filed yet) stops the run: ignored, a
  // person's result would be lost
  const known = withTickets.map(([id]) => id);
  [['--result', results], ['--evidence', evidence], ['--note', notes]].forEach(([flag, given]) => Object.keys(given).forEach((id) => {
    if (!known.includes(id)) throw new Error(`${flag} ${id}: no fix by that id has a ticket in ${LOG} (${known.join(', ')})`);
  }));
  Object.entries(results).forEach(([id, r]) => { if (!['pass', 'fail'].includes(r)) throw new Error(`--result ${id}=${r}: expected pass or fail`); });
  Object.entries(evidence).forEach(([id, f]) => { if (!fs.existsSync(f)) throw new Error(`--evidence ${id}=${f}: no such file`); });

  // 1. the tickets' statuses
  let statuses = {};
  if (opts.statuses) statuses = readStatuses(opts.statuses);
  else if (client) {
    const keys = withTickets.map(([, f]) => f.ticket);
    for (let i = 0; i < keys.length; i += 100) {
      // eslint-disable-next-line no-await-in-loop
      const found = await client.search(`key in (${keys.slice(i, i + 100).join(', ')})`, ['status']);
      found.forEach((x) => { statuses[x.key] = { name: x.fields?.status?.name, category: x.fields?.status?.statusCategory?.key || null }; });
    }
  }

  // 2. which fixes to check: closed, and not yet passed for every item they have now (or --all);
  // and any a person reported on
  const site = detectSite(opts);
  const host = site && (opts.host === 'live' ? site.live : site.preview);
  const targets = withTickets.filter(([id, f]) => results[id] || (isDone(statuses[f.ticket]) && (opts.all || !passedAll(f))));
  const rows = [];
  for (const [id, f] of targets) {
    const row = {
      fix: id, ticket: f.ticket, status: statuses[f.ticket]?.name || 'unknown', check: f.check, evidence: evidence[id] || null, note: notes[id] || null,
    };
    if (results[id]) {
      row.result = results[id];
      row.how = 'a person checked it';
    } else if (f.check?.type === 'text' && f.check.page && !host) {
      row.result = 'error';
      row.how = 'no site to read the page on: .migration/project.json, fstab.yaml, or --org and --site';
    } else if (f.check?.type === 'text' && f.check.page) {
      // the page's content as authored (.plain.html): no header, footer or head to match by chance
      // eslint-disable-next-line no-await-in-loop -- a page per fix
      const { status, html } = await fetchPlain(host, f.check.page);
      const text = html === null ? null : normText(textOf(html));
      if (text === null) {
        row.result = 'error';
        row.how = `${host}${f.check.page} answered ${status || 'nothing'}`;
      } else if (f.check.contains) {
        row.result = text.includes(normText(f.check.contains)) ? 'pass' : 'fail';
        row.how = `${host}${f.check.page} ${row.result === 'pass' ? 'contains' : 'doesn\'t contain'} "${f.check.contains}"`;
      } else {
        row.result = text.includes(normText(f.check.absent)) ? 'fail' : 'pass';
        row.how = `${host}${f.check.page} ${row.result === 'pass' ? 'no longer contains' : 'still contains'} "${f.check.absent}"`;
      }
    } else {
      row.result = 'look';
      row.how = f.check?.type === 'look' ? `needs a person: ${f.check.what || 'look at the change'}${f.check.width ? ` at ${f.check.width}px` : ''} on ${f.check.page || 'the page'}` : 'no automatic check: a person looks at it';
    }
    // a failed fix's closed ticket is reopened; one still open (a person's result) only gets the comment
    row.action = {
      pass: 'comment', fail: isDone(statuses[f.ticket]) ? 'reopen' : 'comment', look: 'none', error: 'none',
    }[row.result];
    rows.push(row);
  }

  // 3. the report, written again as --apply changes Jira
  const file = reportFile();
  const closedNotChecked = withTickets.filter(([id, f]) => isDone(statuses[f.ticket]) && !targets.some(([t]) => t === id)).length;
  const closed = withTickets.filter(([, f]) => isDone(statuses[f.ticket])).length;
  const md = [
    `# Fixes checked on ${today()}`,
    '',
    `${withTickets.length} ${withTickets.length === 1 ? 'fix has' : 'fixes have'} a ticket; ${Object.keys(statuses).length ? `${closed} ${closed === 1 ? 'is' : 'are'} closed` : 'their statuses weren\'t read (no sign-in, --offline, and no --statuses)'}; ${rows.length} checked here${closedNotChecked ? `, ${closedNotChecked} passed before (--all checks them again)` : ''}. Pages read on ${host || 'no host'}.`,
    '',
    '| Fix | Ticket | Status | Result | How | Action |',
    '|:--|:--|:--|:--|:--|:--|',
    ...rows.map((r) => `| ${r.fix} | ${r.ticket} | ${cell(r.status)} | ${r.result} | ${cell(clip(r.how, 160))}${r.note ? `: ${cell(clip(r.note, 200))}` : ''}${r.evidence ? ` (evidence: ${cell(r.evidence)})` : ''} | ${r.action === 'reopen' ? '**reopen**' : r.action} |`),
    '',
  ];
  if (rows.some((r) => r.result === 'look')) md.push('A look needs a person: capture the page (source-parity\'s capture.mjs or interact.mjs at the width), look, then pass `--result <fix>=pass|fail --evidence <fix>=<screenshot>`.', '');
  const done = [];
  const writeReport = () => writeText(file, [...md, ...(done.length ? [APPLIED, '', ...done.map((d) => `- ${d}`), ''] : [])].join('\n'));
  writeReport();
  log(md[2]);
  log(`report: ${file}`);
  if (!opts.apply) {
    if (rows.some((r) => r.action === 'comment' || r.action === 'reopen')) log('Nothing changed in Jira. Read the report, then run again with --apply.');
    return { rows, file };
  }

  // 4. --apply: a comment with the evidence on each, and the failed ones reopened. The way back to
  // To Do is found for every one first, so a missing one stops the run before anything is written,
  // and a run after fixing "reopen" doesn't comment twice.
  const reopenBy = {};
  /* eslint-disable no-await-in-loop -- one ticket at a time */
  for (const r of rows.filter((x) => x.action === 'reopen')) {
    const ts = await client.transitions(r.ticket);
    reopenBy[r.fix] = reopenTransition(ts, conf.reopen);
    if (!reopenBy[r.fix]) throw new Error(`${noReopen(r.ticket, ts, conf.reopen)}. Nothing was changed in Jira.`);
  }
  for (const r of rows.filter((x) => x.action === 'comment' || x.action === 'reopen')) {
    const said = `Checked ${today()}: ${r.result === 'pass' ? 'the fix is there' : 'the fix isn\'t there yet'}. ${r.how}.${r.note ? ` ${r.note}` : ''}`;
    await client.comment(r.ticket, adf.doc(adf.p(said), r.evidence ? adf.p(`Evidence attached: ${path.basename(r.evidence)}.`) : null));
    if (r.evidence) await client.attach(r.ticket, r.evidence);
    if (r.action === 'reopen') {
      await client.transition(r.ticket, reopenBy[r.fix].id);
      log(`reopened ${r.ticket} (${r.fix}): ${browseUrl(conf, r.ticket)}`);
      done.push(`${r.ticket} (${r.fix}): failed; commented and reopened`);
    } else {
      log(`commented on ${r.ticket} (${r.fix}): ${r.result === 'pass' ? 'passed' : 'failed, the ticket still open'}`);
      done.push(`${r.ticket} (${r.fix}): ${r.result === 'pass' ? 'passed' : 'failed, the ticket still open'}; commented`);
    }
    // the items this check covers: a point the client raises later isn't fixed by it
    const fix = ledger.fixes[r.fix];
    fix.verified = {
      at: new Date().toISOString(), result: r.result, how: r.how, evidence: r.evidence, note: r.note, items: [...(fix.items || [])],
    };
    writeJson(LOG, ledger);
    writeReport();
  }
  /* eslint-enable no-await-in-loop */
  return { rows, file };
}

if (isMain(import.meta.url)) run(async () => { await verify(parseArgs(process.argv.slice(2), { repeat: true, flags: ['all', 'apply', 'offline'] }).opts); });
