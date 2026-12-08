// node --test adobe-eds-skills/review-rounds/scripts/tickets.test.mjs
// Jira and the site are answered by a stand-in for fetch: nothing leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { plan } from './tickets.mjs';
import { adfText } from './lib/jira.mjs';
import {
  inProject, json, project, quiet, standIn,
} from './lib/testing.mjs';

const SITE = 'https://acme.atlassian.net';
const LIVE = 'https://main--www--acme.aem.live';
const SIGN_IN = { JIRA_EMAIL: 'dev@acme.example', JIRA_API_TOKEN: 'test-token-not-real' };

const round1 = {
  round: 1,
  received: '2026-12-02',
  items: [
    {
      id: 'R1-01', quote: 'The hero image is cut off on my phone', path: '/about-us', width: 390, screenshot: 'inputs/hero.png', class: 'block', fix: 'F1-01', key: 'k1',
    },
    {
      id: 'R1-02', quote: 'Hero photo cropped on mobile', path: '/careers', class: 'block', fix: 'F1-01', key: 'k2',
    },
    {
      id: 'R1-03', quote: 'The phone number is wrong', path: '/contact', class: 'content', fix: 'F1-02', key: 'k3',
    },
    {
      id: 'R1-04', quote: 'Please reword the intro', path: '/about-us', class: 'out-of-scope', answer: 'Copy stays as it is until launch, as agreed on November 20.', decided: '2026-11-20: copy migrated word for word', key: 'k4',
    },
    {
      id: 'R1-05', quote: 'The body font looks lighter', path: '/about-us', class: 'as-is', answer: 'The current site uses the same weight.', evidence: 'parity/about-us/report.md', key: 'k5',
    },
    {
      id: 'R1-06', quote: 'Something is off on the map', path: '/contact', class: 'question', answer: 'Which map do you mean, and on which device?', key: 'k6',
    },
  ],
};
const fixes1 = {
  fixes: [
    {
      id: 'F1-01', class: 'block', block: 'hero', title: 'Hero image crops the subject on phones', change: 'Keep the focal point in view below 600px.', check: { type: 'look', page: '/about-us', width: 390, what: 'the whole subject is in view' }, priority: 'High',
    },
    {
      id: 'F1-02', class: 'content', title: 'Correct the phone number on Contact', change: 'Change 555-0100 to 555-0199 in DA.', check: { type: 'text', page: '/contact', contains: '555-0199' }, priority: 'Low',
    },
  ],
};

// A small Jira and the live site: the issues created, and those `existing` names by label, with
// their labels, comments, attachments and status; `failUploads` uploads and `failTransitions`
// transitions fail first; `doneOnly`: no way back to To Do; `indexTotal` pages in the query index,
// of which it lists three; `priorityRequired` on Task's create screen
const TO_DO = { name: 'To Do', statusCategory: { key: 'new' } };
const DONE = { name: 'Done', statusCategory: { key: 'done' } };
function jira({
  existing = {}, required = true, failUploads = 0, failTransitions = 0, doneOnly = false, indexTotal = 3, priorityRequired = false,
} = {}) {
  let next = 100;
  let uploadsToFail = failUploads;
  let transitionsToFail = failTransitions;
  const issues = {};
  Object.entries(existing).forEach(([lbl, key]) => { issues[key] = { fields: { labels: [lbl], attachment: [] }, comments: [] }; });
  const answer = (c) => {
    const u = new URL(c.url);
    if (u.origin === LIVE) {
      if (u.pathname === '/query-index.json') return { body: { total: indexTotal, data: [{ path: '/' }, { path: '/about-us' }, { path: '/careers' }] } };
      if (u.pathname === '/about-us.plain.html' || u.pathname === '/careers.plain.html') return { body: '<div><div class="hero"><div><div>x</div></div></div></div>' };
      if (u.pathname === '/index.plain.html') return { body: '<div><p>home</p></div>' };
      return { status: 404 };
    }
    if (u.origin !== SITE) return { status: 404 };
    if (u.pathname === '/rest/api/3/search/jql') {
      const label = (json(c).jql.match(/labels = "([^"]+)"/) || [])[1];
      return { body: { issues: Object.keys(issues).filter((key) => issues[key].fields.labels.includes(label)).map((key) => ({ key })), isLast: true } };
    }
    if (u.pathname === '/rest/api/3/issue/createmeta/WEB/issuetypes') return { body: { issueTypes: [{ id: '1', name: 'Task' }, { id: '2', name: 'Bug' }], total: 2 } };
    if (u.pathname === '/rest/api/3/issue/createmeta/WEB/issuetypes/2') {
      return { body: { fields: [{ fieldId: 'summary', name: 'Summary', required: true }, { fieldId: 'priority', name: 'Priority' }, ...(required ? [{ fieldId: 'customfield_10050', name: 'Team', required: true, hasDefaultValue: false }] : [])], total: 3 } };
    }
    if (u.pathname === '/rest/api/3/issue/createmeta/WEB/issuetypes/1') {
      return { body: { fields: [{ fieldId: 'summary', name: 'Summary', required: true }, ...(priorityRequired ? [{ fieldId: 'priority', name: 'Priority', required: true, hasDefaultValue: false }] : [])], total: 1 } };
    }
    if (u.pathname === '/rest/api/3/issue' && c.method === 'POST') {
      next += 1;
      issues[`WEB-${next}`] = { fields: { ...json(c).fields, attachment: [] }, comments: [] };
      return { status: 201, body: { key: `WEB-${next}` } };
    }
    const m = u.pathname.match(/^\/rest\/api\/3\/issue\/(WEB-\d+)(?:\/(\w+))?$/);
    const issue = m && issues[m[1]];
    if (m && !issue) return { status: 404, body: { errorMessages: ['Issue does not exist or you do not have permission to see it.'] } };
    if (m && !m[2] && c.method === 'GET') {
      return {
        body: {
          key: m[1],
          fields: {
            description: issue.fields.description || null, labels: issue.fields.labels, attachment: issue.fields.attachment, status: issue.fields.status || TO_DO,
          },
        },
      };
    }
    if (m && !m[2] && c.method === 'PUT') {
      (json(c).update?.labels || []).forEach((l) => { if (!issue.fields.labels.includes(l.add)) issue.fields.labels.push(l.add); });
      return { status: 204 };
    }
    if (m && m[2] === 'comment' && c.method === 'GET') return { body: { comments: issue.comments, startAt: 0, total: issue.comments.length } };
    if (m && m[2] === 'comment') { issue.comments.push({ body: json(c).body }); return { status: 201, body: { id: String(issue.comments.length) } }; }
    if (m && m[2] === 'attachments') {
      if (uploadsToFail > 0) { uploadsToFail -= 1; return { status: 500, body: { errorMessages: ['upload failed'] } }; }
      issue.fields.attachment.push({ filename: c.body.get('file').name });
      return { body: [{ id: '1' }] };
    }
    if (m && m[2] === 'transitions' && c.method === 'GET') {
      return { body: { transitions: [...(doneOnly ? [] : [{ id: '11', name: 'To Do', to: TO_DO }]), { id: '31', name: 'Done', to: DONE }] } };
    }
    if (m && m[2] === 'transitions') {
      if (transitionsToFail > 0) { transitionsToFail -= 1; return { status: 500, body: { errorMessages: ['transition failed'] } }; }
      issue.fields.status = json(c).transition.id === '11' ? TO_DO : DONE;
      return { status: 204 };
    }
    return { status: 404, body: {} };
  };
  answer.issues = issues;
  return answer;
}

function setup(conf = {}) {
  return project({
    '.migration/project.json': { sites: { www: { previewOrg: 'acme', previewSite: 'www' } } },
    '.migration/jira.json': {
      site: SITE, project: 'WEB', namespace: 'www', issueTypes: { default: 'Task', block: 'Bug' }, labels: ['review-rounds-test'], summaryPrefix: '[Review] ', epic: 'WEB-1', components: { block: 'Frontend' }, ...conf,
    },
    'review-rounds/round-01/items.json': round1,
    'review-rounds/round-01/fixes.json': fixes1,
    'review-rounds/round-01/inputs/hero.png': 'png',
  });
}

test('an incomplete triage stops the plan, and plan.md says what to fix', async () => {
  const dir = setup();
  const bad = JSON.parse(JSON.stringify(round1));
  delete bad.items[2].class;
  bad.items[3].decided = '';
  fs.writeFileSync(`${dir}/review-rounds/round-01/items.json`, JSON.stringify(bad));
  await inProject(dir, standIn(jira()), async () => {
    await assert.rejects(plan({}, quiet), /the triage isn't complete \(3 problems/);
    const md = fs.readFileSync('review-rounds/round-01/plan.md', 'utf8');
    assert.match(md, /R1-03\): "class" must be one of/);
    assert.match(md, /R1-04\): out of scope needs "decided"/);
    assert.match(md, /fixes\.json F1-02: no item points at it/);
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('without a sign-in the plan is made offline, with the pages that use the block', async () => {
  const dir = setup();
  const fetchFn = standIn(jira({ indexTotal: 2500 }));
  await inProject(dir, fetchFn, async () => {
    const r = await plan({}, quiet);
    assert.deepEqual(r.entries.map((e) => [e.fix, e.action, e.fields.issuetype.name]), [['F1-01', 'create', 'Bug'], ['F1-02', 'create', 'Task']]);
    assert.deepEqual(r.entries[0].usedOn, ['/about-us', '/careers']);
    assert.ok(r.notes.some((n) => /No Jira sign-in/.test(n)));
    assert.ok(r.notes.some((n) => /The live query index has 2500 pages and the first 3 were read, so the pages using a block may be more than listed/.test(n)), 'a cut-off index is said');
    assert.ok(fetchFn.calls.every((c) => c.url.startsWith(LIVE)), 'only the site was read');
    const md = fs.readFileSync('review-rounds/round-01/plan.md', 'utf8');
    assert.match(md, /2 to create, 0 to update, 0 unchanged; 3 items get no ticket/);
    assert.match(md, /\| R1-04 \| out-of-scope \| Copy stays as it is/);
    await assert.rejects(plan({ apply: true }, quiet), /--apply needs a Jira sign-in/);

    // settings without a namespace: the plan warns that the fix labels can be shared
    assert.ok(!r.notes.some((x) => /namespace/.test(x)));
    assert.ok(r.entries[0].fields.labels.includes('rr-www-f1-01'));
    const conf = JSON.parse(fs.readFileSync('.migration/jira.json', 'utf8'));
    delete conf.namespace;
    fs.writeFileSync('.migration/jira.json', JSON.stringify(conf));
    const bare = await plan({}, quiet);
    assert.ok(bare.notes.some((x) => /has no "namespace": another repository filing into WEB would share this one's fix labels \(rr-f1-01\)/.test(x)));
    assert.ok(bare.entries[0].fields.labels.includes('rr-f1-01'));
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('--apply files one ticket per fix, attaches screenshots and records them; a re-run files nothing', async () => {
  const dir = setup();
  const fetchFn = standIn(jira());
  await inProject(dir, fetchFn, async () => {
    // Jira requires a field the tickets don't fill: the plan says so and --apply refuses
    const dry = await plan({}, quiet);
    assert.deepEqual(dry.needed, ['Bug requires Team (customfield_10050): give it a value in .migration/jira.json "fields"']);
    await assert.rejects(plan({ apply: true }, quiet), /not filing: Jira needs 1 thing first, listed in review-rounds\/round-01\/plan\.md/);
    assert.equal(fetchFn.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/rest/api/3/issue')).length, 0);

    const conf = JSON.parse(fs.readFileSync('.migration/jira.json', 'utf8'));
    conf.fields = { customfield_10050: { value: 'Web' } };
    fs.writeFileSync('.migration/jira.json', JSON.stringify(conf));
    const r = await plan({ apply: true }, quiet);
    const creates = fetchFn.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/rest/api/3/issue')).map((c) => json(c).fields);
    assert.equal(creates.length, 2);
    const [hero, phone] = creates;
    assert.equal(hero.summary, '[Review] Hero image crops the subject on phones');
    assert.deepEqual(hero.issuetype, { name: 'Bug' });
    assert.deepEqual(hero.labels, ['review-rounds-test', 'review-rounds', 'review-round-1', 'rr-www-f1-01', 'rr-block']);
    assert.deepEqual(hero.parent, { key: 'WEB-1' });
    assert.deepEqual(hero.components, [{ name: 'Frontend' }]);
    assert.deepEqual(hero.customfield_10050, { value: 'Web' });
    const text = adfText(hero.description);
    assert.match(text, /The hero image is cut off on my phone/);
    assert.match(text, /R1-01: \/about-us, at 390px, screenshot round-01-hero\.png attached/);
    assert.match(text, /Hero photo cropped on mobile/);
    assert.match(text, /Used on 2 published pages/);
    assert.match(text, /A person checks \/about-us .* at 390px: the whole subject is in view/);
    assert.equal(phone.components, undefined);
    assert.deepEqual(hero.priority, { name: 'High' }, 'Bug has Priority on its create screen');
    assert.equal(phone.priority, undefined, 'Task has no Priority on its create screen');
    assert.ok(r.notes.some((x) => /F1-02: Task has no Priority on its create screen, so its priority \(Low\) is left out/.test(x)));
    assert.deepEqual(r.entries.map((e) => e.ticket), ['WEB-101', 'WEB-102']);
    const attached = fetchFn.calls.filter((c) => /\/attachments$/.test(c.url));
    assert.deepEqual(attached.map((c) => new URL(c.url).pathname), ['/rest/api/3/issue/WEB-101/attachments']);
    assert.equal(attached[0].body.get('file').name, 'round-01-hero.png', 'named with its round');
    const ledger = JSON.parse(fs.readFileSync('.migration/review-log.json', 'utf8'));
    assert.deepEqual(ledger.fixes['F1-01'].items, ['R1-01', 'R1-02']);
    assert.equal(ledger.fixes['F1-02'].ticket, 'WEB-102');
    assert.equal(Object.keys(ledger.items).length, 6, 'every item recorded, with or without a ticket');
    assert.equal(ledger.items['R1-04'].ticket, null);
    // the plan, written again: what was filed, with the keys
    const filed = fs.readFileSync('review-rounds/round-01/plan.md', 'utf8');
    assert.match(filed, /^# Round 1: tickets\n\nFiled on \d{4}-\d{2}-\d{2}\. 2 to create/);
    assert.match(filed, /\| F1-01 \| create \| WEB-101 \| Bug \|/);
    assert.match(filed, /## F1-02: new Task, WEB-102/);
    assert.ok(JSON.parse(fs.readFileSync('review-rounds/round-01/plan.json', 'utf8')).applied);

    // the same round again: nothing new to file
    const before = fetchFn.calls.length;
    const again = await plan({ apply: true }, quiet);
    assert.deepEqual(again.entries.map((e) => e.action), ['none', 'none']);
    assert.ok(fetchFn.calls.slice(before).every((c) => c.method === 'GET' || c.url.includes('/search/jql') || c.url.startsWith(LIVE)), 'no writes on a re-run');
    // nothing to do, so the plan of the run that filed stays the round's record, dry run or not
    await plan({}, quiet);
    assert.match(fs.readFileSync('review-rounds/round-01/plan.md', 'utf8'), /^# Round 1: tickets\n\nFiled on \d{4}-\d{2}-\d{2}\. 2 to create/);
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a later round adds to an earlier fix\'s ticket, and finds a ticket by its label', async () => {
  const dir = setup({ fields: { customfield_10050: { value: 'Web' } } });
  // WEB-77 carries F2-01's label; WEB-55 is another repository's F1-01, filed without a namespace
  const fake = jira({ existing: { 'rr-www-f2-01': 'WEB-77', 'rr-f1-01': 'WEB-55' } });
  const fetchFn = standIn(fake);
  await inProject(dir, fetchFn, async () => {
    const first = await plan({ apply: true }, quiet);
    assert.deepEqual(first.entries.map((e) => [e.fix, e.action, e.ticket]), [['F1-01', 'create', 'WEB-101'], ['F1-02', 'create', 'WEB-102']], 'not the other repository\'s ticket');
    // the team closes F1-01's ticket; round 2 says it's still broken
    fake.issues['WEB-101'].fields.status = DONE;
    fs.mkdirSync('review-rounds/round-02/inputs', { recursive: true });
    fs.writeFileSync('review-rounds/round-02/inputs/hero-again.png', 'png');
    fs.writeFileSync('review-rounds/round-02/items.json', JSON.stringify({
      round: 2,
      items: [
        {
          id: 'R2-01', quote: 'Still cut off', path: '/about-us', screenshot: 'inputs/hero-again.png', class: 'block', fix: 'F1-01', key: 'k7',
        },
        {
          id: 'R2-02', quote: 'Footer link to Careers is broken', path: '/footer', class: 'fragment', fix: 'F2-01', key: 'k8',
        },
      ],
    }));
    fs.writeFileSync('review-rounds/round-02/fixes.json', JSON.stringify({
      fixes: [{
        id: 'F2-01', class: 'fragment', title: 'Fix the Careers link in the footer', change: 'Point it at /careers.', check: { type: 'text', page: '/footer', contains: 'Careers' },
      }],
    }));
    const start = fetchFn.calls.length;
    const r = await plan({ round: 2, apply: true }, quiet);
    assert.deepEqual(r.entries.map((e) => [e.fix, e.action, e.ticket]), [['F2-01', 'update', 'WEB-77'], ['F1-01', 'update', 'WEB-101']]);
    const writes = fetchFn.calls.slice(start).filter((c) => c.method !== 'GET' && !c.url.includes('/search/jql')).map((c) => `${c.method} ${new URL(c.url).pathname}`);
    assert.deepEqual(writes, [
      'POST /rest/api/3/issue/WEB-77/comment', 'PUT /rest/api/3/issue/WEB-77',
      'POST /rest/api/3/issue/WEB-101/transitions', 'POST /rest/api/3/issue/WEB-101/comment', 'PUT /rest/api/3/issue/WEB-101', 'POST /rest/api/3/issue/WEB-101/attachments',
    ], 'the closed ticket is reopened before its comment; the open one only gets the comment');
    assert.deepEqual(fake.issues['WEB-101'].fields.status, TO_DO);
    const reopen = fetchFn.calls.find((c) => c.method === 'POST' && c.url.endsWith('WEB-101/transitions'));
    assert.deepEqual(json(reopen), { transition: { id: '11' } });
    const label = fetchFn.calls.find((c) => c.method === 'PUT' && c.url.endsWith('WEB-101'));
    assert.deepEqual(json(label), { update: { labels: [{ add: 'review-round-2' }] } });
    const ledger = JSON.parse(fs.readFileSync('.migration/review-log.json', 'utf8'));
    assert.deepEqual(ledger.fixes['F1-01'].items, ['R1-01', 'R1-02', 'R2-01']);
    assert.deepEqual(ledger.fixes['F1-01'].rounds, [1, 2]);
    assert.equal(ledger.fixes['F2-01'].ticket, 'WEB-77');
    const md = fs.readFileSync('review-rounds/round-02/plan.md', 'utf8');
    assert.match(md, /\| F2-01 \| update \(found by its label\) \| WEB-77 \|/);
    assert.match(md, /## F1-01: reopen and add to WEB-101\n\nReopens it \(to To Do\), then adds a comment, the label review-round-2, round-02-hero-again\.png\./);
    assert.ok(r.notes.some((x) => /F1-01: WEB-101 is Done, and the client raised it again \(R2-01\): --apply reopens it\./.test(x)));
    assert.ok(!r.notes.some((x) => /WEB-77 is/.test(x)), 'an open ticket isn\'t flagged');

    // the team fixes it and closes it again: running round 2 again leaves it closed
    fake.issues['WEB-101'].fields.status = DONE;
    const before = fetchFn.calls.length;
    const again = await plan({ round: 2, apply: true }, quiet);
    assert.deepEqual(again.entries.map((e) => e.action), ['none', 'none']);
    assert.ok(!fetchFn.calls.slice(before).some((c) => c.method === 'POST' && c.url.endsWith('/transitions')), 'no new point, no reopening');
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});

// Round 1 filed, F1-01's ticket closed, and round 2 raising F1-01 again
async function closedThenRaisedAgain(fake) {
  await plan({ apply: true }, quiet);
  fake.issues['WEB-101'].fields.status = DONE;
  fs.mkdirSync('review-rounds/round-02', { recursive: true });
  fs.writeFileSync('review-rounds/round-02/items.json', JSON.stringify({
    round: 2,
    items: [{
      id: 'R2-01', quote: 'Still cut off', path: '/about-us', class: 'block', fix: 'F1-01', key: 'k7',
    }],
  }));
}

test('a closed ticket raised again, with no way back to To Do: the plan says so and --apply writes nothing', async () => {
  const dir = setup({ fields: { customfield_10050: { value: 'Web' } } });
  const fake = jira({ doneOnly: true });
  const fetchFn = standIn(fake);
  await inProject(dir, fetchFn, async () => {
    await closedThenRaisedAgain(fake);
    const dry = await plan({ round: 2 }, quiet);
    assert.deepEqual(dry.needed, ['WEB-101: no To Do transition (it has Done); set "reopen" in .migration/jira.json']);
    const before = fetchFn.calls.length;
    await assert.rejects(plan({ round: 2, apply: true }, quiet), /not filing: Jira needs 1 thing first/);
    assert.ok(fetchFn.calls.slice(before).every((c) => c.method === 'GET' || c.url.includes('/search/jql') || c.url.startsWith(LIVE)), 'nothing written');
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a reopening that failed is tried again by the next run, and the comment is posted once', async () => {
  const dir = setup({ fields: { customfield_10050: { value: 'Web' } } });
  const fake = jira({ failTransitions: 1 });
  const fetchFn = standIn(fake);
  await inProject(dir, fetchFn, async () => {
    await closedThenRaisedAgain(fake);
    await assert.rejects(plan({ round: 2, apply: true }, quiet), /transitions: 500, transition failed/);
    assert.equal(fake.issues['WEB-101'].comments.length, 0, 'nothing posted before the reopening');
    const r = await plan({ round: 2, apply: true }, quiet);
    assert.deepEqual(r.entries.map((e) => [e.fix, e.action, Boolean(e.reopen)]), [['F1-01', 'update', true]]);
    assert.deepEqual(fake.issues['WEB-101'].fields.status, TO_DO);
    assert.equal(fake.issues['WEB-101'].comments.length, 1);
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a fix without a priority, where Jira requires one: the plan says so and --apply refuses', async () => {
  const dir = setup({ fields: { customfield_10050: { value: 'Web' } } });
  const fixes = JSON.parse(JSON.stringify(fixes1));
  delete fixes.fixes[1].priority;
  fs.writeFileSync(`${dir}/review-rounds/round-01/fixes.json`, JSON.stringify(fixes));
  await inProject(dir, standIn(jira({ priorityRequired: true })), async () => {
    const dry = await plan({}, quiet);
    assert.deepEqual(dry.needed, ['F1-02: Task requires a priority: give the fix one in fixes.json']);
    await assert.rejects(plan({ apply: true }, quiet), /not filing: Jira needs 1 thing first/);
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a record that wasn\'t committed: the tickets are found by their labels and nothing is said twice', async () => {
  const dir = setup({ fields: { customfield_10050: { value: 'Web' } } });
  const fetchFn = standIn(jira());
  await inProject(dir, fetchFn, async () => {
    await plan({ apply: true }, quiet);
    fs.rmSync('.migration/review-log.json');
    const start = fetchFn.calls.length;
    const r = await plan({ apply: true }, quiet);
    assert.deepEqual(r.entries.map((e) => [e.fix, e.action, e.found, e.ticket]), [['F1-01', 'none', 'label', 'WEB-101'], ['F1-02', 'none', 'label', 'WEB-102']]);
    assert.ok(fetchFn.calls.slice(start).every((c) => c.method === 'GET' || c.url.includes('/search/jql')), 'no comment, label or upload again');
    const ledger = JSON.parse(fs.readFileSync('.migration/review-log.json', 'utf8'));
    assert.equal(ledger.fixes['F1-01'].ticket, 'WEB-101', 'the record is back');
    assert.deepEqual(ledger.fixes['F1-01'].items, ['R1-01', 'R1-02']);

    // a ticket the record names that Jira doesn't have
    ledger.fixes['F1-02'].ticket = 'WEB-999';
    fs.writeFileSync('.migration/review-log.json', JSON.stringify(ledger));
    await assert.rejects(plan({}, quiet), /F1-02's ticket WEB-999, in \.migration\/review-log\.json, isn't in Jira or the account can't see it/);
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a run stopped by a failed upload: the next attaches the screenshot and files the rest, nothing twice', async () => {
  const dir = setup({ fields: { customfield_10050: { value: 'Web' } } });
  const fake = jira({ failUploads: 1 });
  const fetchFn = standIn(fake);
  await inProject(dir, fetchFn, async () => {
    await assert.rejects(plan({ apply: true }, quiet), /attachments: 500, upload failed/);
    assert.equal(JSON.parse(fs.readFileSync('.migration/review-log.json', 'utf8')).fixes['F1-01'].ticket, 'WEB-101', 'recorded before the upload');
    // meanwhile the team closed it: finishing the upload brings no new point, so it stays closed
    fake.issues['WEB-101'].fields.status = DONE;
    const start = fetchFn.calls.length;
    const r = await plan({ apply: true }, quiet);
    assert.deepEqual(r.entries.map((e) => [e.fix, e.action, e.ticket]), [['F1-01', 'update', 'WEB-101'], ['F1-02', 'create', 'WEB-102']]);
    const writes = fetchFn.calls.slice(start).filter((c) => c.method !== 'GET' && !c.url.includes('/search/jql')).map((c) => `${c.method} ${new URL(c.url).pathname}`);
    assert.deepEqual(writes, ['POST /rest/api/3/issue/WEB-101/attachments', 'POST /rest/api/3/issue']);
    assert.deepEqual(fake.issues['WEB-101'].fields.status, DONE);
    assert.deepEqual(fake.issues['WEB-101'].fields.attachment.map((a) => a.filename), ['round-01-hero.png']);
    assert.equal(fake.issues['WEB-101'].comments.length, 0);
    assert.match(fs.readFileSync('review-rounds/round-01/plan.md', 'utf8'), /## F1-01: add to WEB-101\n\nAdds round-01-hero\.png\./);
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});
