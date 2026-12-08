// Plan the Jira tickets for a round's fixes, and file them with --apply. One ticket per fix: the
// client's words, the pages, the block and every page that uses it, the change, how the fix will be
// checked, and the client's screenshots attached. A fix that already has a ticket (in the record,
// .migration/review-log.json, or a ticket carrying its label) is updated instead, with only what the
// ticket lacks: its new items as a comment, the round's label and the round's screenshots; a closed
// ticket the client raised again is reopened first. Without --apply nothing in Jira changes.
//
// usage: node tickets.mjs [--round N] [--apply] [--offline] [--no-site] [--org o --site s --ref main]
//   --apply: create and update the tickets the plan lists, then record them; --offline: plan without
//   asking Jira (no sign-in needed; existing tickets and required fields aren't checked); --no-site:
//   don't look up the pages that use a block
//   writes review-rounds/round-NN/plan.md and plan.json, again after --apply with the tickets' keys
//   (a later run with nothing to do leaves them); with --apply, the tickets and the record
import fs from 'node:fs';
import {
  FILLED_FIELDS, adf, adfText, browseUrl, jiraClient, loadConfig, loadCredentials, noReopen, reopenTransition,
} from './lib/jira.mjs';
import {
  LOG, TICKET_CLASSES, cell, checkTriage, clip, detectSite, isMain, loadLog, loadRound, pad, pagesUsing,
  parseArgs, pickRound, run, writeJson, writeText,
} from './lib/rounds.mjs';

const MAX_PAGES_LISTED = 15;
// A fix's own label. The settings' namespace keeps it apart from another repository's F1-01 in the
// same Jira project, whose ticket the label search would otherwise find.
const fixLabel = (namespace, fixId) => `rr-${namespace ? `${namespace}-` : ''}${String(fixId).toLowerCase()}`;
// The name a screenshot is attached under: the round, then its path in inputs/. Two rounds'
// image001.png stay apart, and a re-run can tell which ones the ticket has.
const shotName = (n, shot) => `round-${pad(n)}-${String(shot).replace(/^inputs[\\/]/, '').replace(/[\\/]+/g, '-')}`;
const plural = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;

// What a ticket has already: the items its description and comments name (an item's line starts
// "R1-02:"), the files attached to it, its labels and its status. An update adds only what's
// missing, so a run that stopped part-way, or a record that wasn't committed, never says anything
// twice.
async function ticketState(client, key) {
  const issue = await client.issue(key, ['description', 'attachment', 'labels', 'status']);
  const comments = await client.comments(key);
  const text = [issue?.fields?.description, ...comments.map((c) => c.body)].map(adfText).join('\n');
  const status = issue?.fields?.status;
  return {
    items: new Set([...text.matchAll(/^(R\d+-\d+):/gm)].map((m) => m[1])),
    files: new Set((issue?.fields?.attachment || []).map((a) => a.filename)),
    labels: new Set(issue?.fields?.labels || []),
    status: status?.name || null,
    closed: status?.statusCategory?.key === 'done',
  };
}

const checkText = (check, pageUrl) => {
  if (!check) return 'Looked at by a person on preview, then on live once published.';
  const page = check.page ? `${check.page}${pageUrl ? ` (${pageUrl(check.page)})` : ''}` : 'the page';
  if (check.type === 'text' && check.contains) return `${page} contains "${check.contains}".`;
  if (check.type === 'text' && check.absent) return `${page} no longer contains "${check.absent}".`;
  return `A person checks ${page}${check.width ? ` at ${check.width}px` : ''}: ${check.what || 'the change is there'}.`;
};

function itemLines(items, pageUrl, n) {
  return items.flatMap((it) => [
    adf.quote(it.quote),
    adf.p(
      `${it.id}: `,
      it.path ? adf.link(it.path, pageUrl ? pageUrl(it.path) : it.path) : 'no page given',
      it.width ? `, at ${it.width}px` : '',
      it.source ? `, from ${it.source}` : '',
      it.screenshot ? `, screenshot ${shotName(n, it.screenshot)} attached` : '',
    ),
  ]);
}

function describe(fix, items, { n, pageUrl, usedOn }) {
  const where = [];
  if (fix.block) where.push([adf.text('Block: '), adf.code(fix.block)]);
  const reported = [...new Set(items.map((i) => i.path).filter(Boolean))];
  if (reported.length) where.push(['Reported on: ', ...reported.flatMap((p, i) => [i ? ', ' : '', adf.link(p, pageUrl ? pageUrl(p) : p)])]);
  if (usedOn) {
    const shown = usedOn.slice(0, MAX_PAGES_LISTED);
    where.push([`Used on ${plural(usedOn.length, 'published page')}, to check after the change${shown.length ? ': ' : '.'}`,
      ...shown.flatMap((p, i) => [i ? ', ' : '', adf.link(p, pageUrl ? pageUrl(p) : p)]),
      usedOn.length > shown.length ? ` and ${usedOn.length - shown.length} more` : '']);
  }
  if (fix.pages?.length) where.push([`Also affects: ${fix.pages.join(', ')}`]);
  return adf.doc(
    adf.h(3, 'What the client said'),
    itemLines(items, pageUrl, n),
    adf.h(3, 'What to change'),
    adf.p(fix.change),
    where.length ? [adf.h(3, 'Where'), adf.ul(where)] : [],
    adf.h(3, 'How we check it'),
    adf.p(checkText(fix.check, pageUrl)),
    adf.p(adf.text(`Filed by review-rounds from round ${n}, fix ${fix.id}.`, [{ type: 'em' }])),
  );
}

export async function plan(opts = {}, log = console.log) {
  const n = pickRound(opts);
  const round = loadRound(n);
  const ledger = loadLog();
  const problems = checkTriage(round, ledger);
  const planMd = `${round.dir}/plan.md`;
  if (problems.length) {
    writeText(planMd, [`# Round ${n}: tickets`, '', 'The triage isn\'t complete; fix items.json and fixes.json, then run this again:', '', ...problems.map((p) => `- ${p}`), ''].join('\n'));
    throw new Error(`the triage isn't complete (${plural(problems.length, 'problem')}, listed in ${planMd})`);
  }

  // what's in play: this round's fixes, and earlier fixes this round's items add to
  const items = round.items.items;
  const ticketItems = items.filter((i) => TICKET_CLASSES.includes(i.class));
  const fixes = [
    ...round.fixes.fixes.map((f) => ({ ...f, earlier: false })),
    ...[...new Set(ticketItems.map((i) => i.fix))].filter((id) => !round.fixes.fixes.some((f) => f.id === id)).map((id) => ({ ...ledger.fixes[id], id, earlier: true })),
  ];

  // Jira: the settings and the sign-in, unless offline
  const conf = loadConfig({ optional: true });
  const creds = opts.offline ? null : loadCredentials({ optional: true });
  const online = Boolean(conf && creds && !opts.offline);
  if (opts.apply && !online) throw new Error(`--apply needs ${conf ? 'a Jira sign-in' : '.migration/jira.json (setup.mjs)'}${opts.offline ? ', and not --offline' : ''}`);
  const client = online ? jiraClient(conf, creds) : null;
  const notes = [];
  if (!conf) notes.push('No .migration/jira.json yet (setup.mjs): issue types, labels and the parent are the defaults.');
  else if (!online) notes.push(opts.offline ? 'Offline: existing tickets and required fields weren\'t checked in Jira.' : 'No Jira sign-in: existing tickets and required fields weren\'t checked in Jira.');
  if (conf && !conf.namespace) notes.push(`${conf.file} has no "namespace": another repository filing into ${conf.project} would share this one's fix labels (${fixLabel('', 'F1-01')}) and find its tickets. Add one, as "namespace": "www".`);
  const settings = conf || {
    namespace: '', issueTypes: { default: 'Task' }, labels: [], summaryPrefix: '', components: {}, fields: {},
  };

  // the site: links to pages, and the pages that use each block
  const site = detectSite(opts);
  const pageUrl = site ? (p) => `${site.preview}${encodeURI(p)}` : null;
  const blocks = [...new Set(fixes.filter((f) => !f.earlier && f.class === 'block' && f.block).map((f) => f.block))];
  let usage = { pages: {} };
  if (blocks.length && site && !opts['no-site']) {
    usage = await pagesUsing(site, blocks);
    if (usage.error) notes.push(`The pages that use each block weren't found: ${usage.error}.`);
    if (usage.total > usage.listed) notes.push(`The live query index has ${usage.total} pages and the first ${usage.listed} were read, so the pages using a block may be more than listed.`);
    if (usage.failed) notes.push(`${usage.failed} of the query index's pages didn't answer, so the pages using a block may be more than listed.`);
  }

  // which fixes have a ticket already: the record, else a ticket with the fix's label
  const existing = {};
  for (const f of fixes) {
    if (ledger.fixes[f.id]?.ticket) existing[f.id] = { key: ledger.fixes[f.id].ticket, how: 'record' };
    else if (client) {
      // eslint-disable-next-line no-await-in-loop -- one search per new fix
      const found = await client.search(`project = "${conf.project}" AND labels = "${fixLabel(settings.namespace, f.id)}" ORDER BY created ASC`, ['summary', 'status']);
      if (found.length) existing[f.id] = { key: found[0].key, how: 'label' };
    }
  }

  // what each of those tickets has already
  const state = {};
  for (const f of fixes.filter((x) => client && existing[x.id])) {
    const { key, how } = existing[f.id];
    // eslint-disable-next-line no-await-in-loop -- two reads per ticket
    state[f.id] = await ticketState(client, key).catch((e) => {
      if (e.status === 404 && how === 'record') throw new Error(`${f.id}'s ticket ${key}, in ${LOG}, isn't in Jira or the account can't see it. If it was deleted, take ${f.id} out of the record to file it again.`);
      throw e;
    });
  }

  // required fields the tickets don't fill, per issue type used; and the fields each type's create
  // screen has (a fix's priority is set only where Priority is on it)
  const typeOf = (cls) => settings.issueTypes[cls] || settings.issueTypes.default || 'Task';
  const needed = [];
  const onScreen = {};
  if (client) {
    const types = await client.issueTypes();
    const filled = new Set([...FILLED_FIELDS, ...Object.keys(settings.fields || {})]);
    for (const name of [...new Set(fixes.filter((f) => !existing[f.id]).map((f) => typeOf(f.class)))]) {
      const t = types.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!t) needed.push(`project ${conf.project} has no issue type "${name}"`);
      else {
        // eslint-disable-next-line no-await-in-loop
        const fields = await client.fields(t.id);
        onScreen[name] = new Map(fields.map((x) => [x.fieldId || x.key, x]));
        fields.filter((x) => x.required && !x.hasDefaultValue && !filled.has(x.fieldId || x.key)).forEach((x) => needed.push(`${name} requires ${x.name} (${x.fieldId || x.key}): give it a value in .migration/jira.json "fields"`));
      }
    }
  }
  const priorityFor = (f, type) => {
    const field = onScreen[type]?.get('priority');
    if (!f.priority) {
      if (field?.required && !field.hasDefaultValue && !settings.fields?.priority) needed.push(`${f.id}: ${type} requires a priority: give the fix one in fixes.json`);
      return {};
    }
    if (onScreen[type] && !field) {
      notes.push(`${f.id}: ${type} has no Priority on its create screen, so its priority (${f.priority}) is left out.`);
      return {};
    }
    return { priority: { name: String(f.priority) } };
  };

  // one entry per fix
  const entries = fixes.map((f) => {
    const mine = ticketItems.filter((i) => i.fix === f.id);
    const st = state[f.id];
    // filed already: in the record, or named on the ticket
    const filed = new Set([...(ledger.fixes[f.id]?.items || []), ...(st ? st.items : [])]);
    const fresh = mine.filter((i) => !filed.has(i.id));
    // screenshots: with the ticket read, the round's that it lacks; else the new items'
    const shots = [...new Set((st ? mine : fresh).map((i) => i.screenshot).filter(Boolean))].filter((s) => !st || !st.files.has(shotName(n, s)));
    const usedOn = f.class === 'block' && usage.pages[f.block] ? usage.pages[f.block] : null;
    const e = {
      fix: f.id,
      class: f.class,
      title: f.title,
      items: mine.map((i) => i.id),
      newItems: fresh.map((i) => i.id),
      attachments: shots,
      usedOn,
    };
    if (existing[f.id]) {
      e.ticket = existing[f.id].key;
      e.found = existing[f.id].how;
      e.comment = fresh.length ? adf.doc(
        adf.p(`Round ${n}: ${fresh.length === 1 ? 'the client raised this again' : `the client raised this ${fresh.length} more times`}.`),
        itemLines(fresh, pageUrl, n),
      ) : null;
      e.addLabel = st?.labels.has(`review-round-${n}`) ? null : `review-round-${n}`;
      e.action = (fresh.length || shots.length || (st && e.addLabel)) ? 'update' : 'none';
      // the client raised a closed ticket's point again: it's reopened. Only for new points, so a
      // run that finishes an upload, or a run after the team closed it again, leaves it closed.
      if (st?.closed && fresh.length) {
        e.reopen = true;
        notes.push(`${f.id}: ${e.ticket} is ${st.status}, and the client raised it again (${e.newItems.join(', ')}): --apply reopens it.`);
      }
    } else {
      e.action = 'create';
      e.fields = {
        project: { key: settings.project || 'KEY' },
        issuetype: { name: typeOf(f.class) },
        summary: `${settings.summaryPrefix || ''}${f.title}`.slice(0, 255),
        description: describe(f, mine, { n, pageUrl, usedOn }),
        labels: [...new Set([...(settings.labels || []), 'review-rounds', `review-round-${n}`, fixLabel(settings.namespace, f.id), `rr-${f.class}`])],
        ...(settings.epic ? { parent: { key: settings.epic } } : {}),
        ...(settings.components?.[f.class] ? { components: [{ name: settings.components[f.class] }] } : {}),
        ...priorityFor(f, typeOf(f.class)),
        ...(settings.fields || {}),
      };
    }
    return e;
  });

  // the way back to To Do for each ticket to reopen, found now: without one, --apply refuses before
  // anything is written
  for (const e of entries.filter((x) => x.reopen)) {
    // eslint-disable-next-line no-await-in-loop -- a ticket each
    const ts = await client.transitions(e.ticket);
    const t = reopenTransition(ts, settings.reopen);
    if (t) e.reopen = { id: String(t.id), name: t.name, to: t.to?.name || null };
    else needed.push(noReopen(e.ticket, ts, settings.reopen));
  }

  // the plan, to read before --apply; written again after it, with the tickets' keys
  const others = items.filter((i) => !TICKET_CLASSES.includes(i.class));
  const count = (action) => entries.filter((e) => e.action === action).length;
  const headline = `${count('create')} to create, ${count('update')} to update, ${count('none')} unchanged; ${others.length} items get no ticket.${conf ? ` Jira project ${conf.project} on ${conf.site}.` : ''}`;
  const planned = new Date().toISOString();
  const writePlan = (applied) => {
    const md = [
      `# Round ${n}: tickets${applied ? '' : ' (plan)'}`,
      '',
      applied ? `Filed on ${applied.slice(0, 10)}. ${headline}` : headline,
      '',
      ...notes.map((x) => `- ${x}`),
      ...needed.map((x) => `- **${x}**`),
      ...(notes.length || needed.length ? [''] : []),
      '| Fix | Action | Ticket | Type | Summary | Items | Attachments | Pages using the block |',
      '|:--|:--|:--|:--|:--|:--|:--|:--|',
      ...entries.map((e) => `| ${e.fix} | ${e.action}${e.found === 'label' ? ' (found by its label)' : ''} | ${e.ticket || ''} | ${e.fields ? e.fields.issuetype.name : ''} | ${cell(clip(e.title, 80))} | ${e.items.join(', ')}${e.action === 'update' && e.newItems.length ? ` (new: ${e.newItems.join(', ')})` : ''} | ${e.attachments.length} | ${e.usedOn ? e.usedOn.length : ''} |`),
      '',
    ];
    entries.filter((e) => e.action !== 'none').forEach((e) => {
      if (e.fields) {
        md.push(`## ${e.fix}: new ${e.fields.issuetype.name}${e.ticket ? `, ${e.ticket}` : ''}`, '', `**${e.fields.summary}**`, '', `Labels: ${e.fields.labels.join(', ')}${e.fields.parent ? `; parent ${e.fields.parent.key}` : ''}${e.fields.priority ? `; priority ${e.fields.priority.name}` : ''}${e.fields.components ? `; component ${e.fields.components.map((c) => c.name).join(', ')}` : ''}`, '');
        md.push('```text', adfText(e.fields.description), '```', '');
        return;
      }
      const adds = [e.comment ? 'a comment' : '', e.addLabel ? `the label ${e.addLabel}` : '', ...e.attachments.map((s) => shotName(n, s))].filter(Boolean);
      const reopens = e.reopen ? `Reopens it${e.reopen.to ? ` (to ${e.reopen.to})` : ''}, then adds` : 'Adds';
      md.push(`## ${e.fix}: ${e.reopen ? 'reopen and add to' : 'add to'} ${e.ticket}`, '', `${reopens} ${adds.join(', ')}.`, '');
      if (e.comment) md.push('```text', adfText(e.comment), '```', '');
    });
    if (others.length) {
      md.push('## No ticket', '', '| Item | Class | Answer for the client |', '|:--|:--|:--|');
      others.forEach((i) => md.push(`| ${i.id} | ${i.class} | ${cell(clip(i.answer, 160))} |`));
      md.push('');
    }
    writeText(planMd, md.join('\n'));
    writeJson(`${round.dir}/plan.json`, {
      round: n, planned, ...(applied ? { applied } : {}), online, notes, needed, entries,
    });
  };
  // a run with nothing to do keeps the plan of the run that filed the round: it's the round's record
  const keep = entries.every((e) => e.action === 'none') && fs.existsSync(planMd) && /^Filed on /m.test(fs.readFileSync(planMd, 'utf8'));
  if (!keep) writePlan(null);
  log(headline);
  [...notes, ...needed].forEach((x) => log(`- ${x}`));
  log(keep ? `plan: nothing to do, so ${planMd} keeps what was filed` : `plan: ${planMd}`);
  if (!opts.apply) {
    log(online ? `Nothing changed in Jira.${keep ? '' : ' Read the plan, then run again with --apply.'}` : 'Nothing changed in Jira.');
    return { n, entries, notes, needed };
  }
  if (needed.length) throw new Error(`not filing: Jira needs ${plural(needed.length, 'thing')} first, listed in ${planMd}`);

  // --apply: create or update, record, then attach. Each fix is recorded as soon as Jira has its
  // ticket, so a run stopped by a failed upload files nothing twice; the next run attaches the rest.
  const save = () => writeJson(LOG, ledger);
  const recordItems = (ids, fixId, key) => ids.forEach((id) => {
    const it = items.find((x) => x.id === id);
    ledger.items[id] = {
      round: n, key: it.key, class: it.class, fix: fixId || null, path: it.path || null, quote: clip(it.quote, 200), ticket: key || null,
    };
  });
  for (const e of entries) {
    const f = fixes.find((x) => x.id === e.fix);
    /* eslint-disable no-await-in-loop -- one ticket at a time: Jira limits writes per issue */
    if (e.action === 'create') {
      e.ticket = (await client.create(e.fields)).key;
      log(`created ${e.ticket} for ${e.fix}: ${browseUrl(conf, e.ticket)}`);
    } else if (e.action === 'update') {
      // reopened before the comment: until the comment is there, a run again still sees the points
      // as new, so a reopening that failed is tried again
      if (e.reopen) await client.transition(e.ticket, e.reopen.id);
      if (e.comment) await client.comment(e.ticket, e.comment);
      if (e.addLabel) await client.edit(e.ticket, { update: { labels: [{ add: e.addLabel }] } });
      log(`updated ${e.ticket} for ${e.fix}: ${[e.reopen ? 'reopened' : '', e.newItems.length ? plural(e.newItems.length, 'new item') : '', e.addLabel ? `label ${e.addLabel}` : '', e.attachments.length ? plural(e.attachments.length, 'screenshot') : ''].filter(Boolean).join(', ')}`);
    }
    // the record, also for a ticket found by its label that had everything already
    const rec = ledger.fixes[e.fix] || {
      ticket: e.ticket, round: n, rounds: [], class: f.class, title: f.title, block: f.block || null, check: f.check || null, items: [],
    };
    rec.items = [...new Set([...rec.items, ...e.items])];
    rec.rounds = [...new Set([...(rec.rounds || []), n])];
    ledger.fixes[e.fix] = rec;
    recordItems(e.items, e.fix, e.ticket);
    save();
    for (const shot of e.attachments) await client.attach(e.ticket, `${round.dir}/${shot}`, shotName(n, shot));
    /* eslint-enable no-await-in-loop */
  }
  recordItems(others.map((i) => i.id), null, null);
  save();
  if (!keep) writePlan(new Date().toISOString());
  log(`recorded in ${LOG}${keep ? '' : `; ${planMd} has the tickets' keys`}`);
  return { n, entries, notes, needed };
}

if (isMain(import.meta.url)) run(async () => { await plan(parseArgs(process.argv.slice(2), { flags: ['apply', 'offline', 'no-site'] }).opts); });
