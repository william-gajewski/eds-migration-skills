// node --test adobe-eds-skills/review-rounds/scripts/verify.test.mjs
// Jira and the site are answered by a stand-in for fetch: nothing leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { verify } from './verify.mjs';
import { reply } from './reply.mjs';
import { adfText } from './lib/jira.mjs';
import {
  inProject, json, project, quiet, standIn,
} from './lib/testing.mjs';

const SITE = 'https://acme.atlassian.net';
const PREVIEW = 'https://main--www--acme.aem.page';
const SIGN_IN = { JIRA_EMAIL: 'dev@acme.example', JIRA_API_TOKEN: 'test-token-not-real' };

const ledger = {
  items: {},
  fixes: {
    'F1-01': {
      ticket: 'WEB-101', round: 1, class: 'block', check: { type: 'look', page: '/about-us', width: 390, what: 'the whole subject is in view' }, items: ['R1-01', 'R1-02'],
    },
    'F1-02': {
      ticket: 'WEB-102', round: 1, class: 'content', check: { type: 'text', page: '/contact', contains: '555-0199' }, items: ['R1-03'],
    },
    'F1-03': {
      ticket: 'WEB-103', round: 1, class: 'fragment', check: { type: 'text', page: '/footer', contains: 'Careers' }, items: ['R1-07'],
    },
    'F1-04': {
      ticket: 'WEB-104', round: 1, class: 'content', check: { type: 'text', page: '/about-us', absent: 'Lorem' }, items: ['R1-08'],
    },
  },
};
const statuses = {
  'WEB-101': 'Done', 'WEB-102': 'Done', 'WEB-103': 'Done', 'WEB-104': 'In Progress',
};

function site(c) {
  const u = new URL(c.url);
  if (u.origin === PREVIEW) {
    const pages = { '/contact.plain.html': '<div><h1>Contact</h1><p>Call 555-0199.</p></div>', '/footer.plain.html': '<div><ul><li>About</li><li>Jobs</li></ul></div>' };
    return pages[u.pathname] ? { body: pages[u.pathname] } : { status: 404 };
  }
  if (u.origin !== SITE) return { status: 404 };
  if (u.pathname === '/rest/api/3/search/jql') {
    const cat = (name) => (name === 'Done' ? 'done' : 'indeterminate');
    return { body: { issues: Object.entries(statuses).map(([key, name]) => ({ key, fields: { status: { name, statusCategory: { key: cat(name) } } } })), isLast: true } };
  }
  if (/\/transitions$/.test(u.pathname) && c.method === 'GET') {
    return { body: { transitions: [{ id: '31', name: 'Done', to: { statusCategory: { key: 'done' } } }, { id: '11', name: 'Back to To Do', to: { statusCategory: { key: 'new' } } }] } };
  }
  if (/\/transitions$/.test(u.pathname)) return { status: 204 };
  if (/\/comment$/.test(u.pathname)) return { status: 201, body: { id: '1' } };
  if (/\/attachments$/.test(u.pathname)) return { body: [{ id: '2' }] };
  return { status: 404, body: {} };
}

const files = () => project({
  '.migration/project.json': { sites: { www: { previewOrg: 'acme', previewSite: 'www' } } },
  '.migration/jira.json': { site: SITE, project: 'WEB' },
  '.migration/review-log.json': ledger,
  'statuses.json': statuses,
  'shot.png': 'png',
  'review-rounds/round-01/items.json': {
    round: 1,
    received: '2026-12-02',
    from: 'email of Dec 2',
    items: [
      {
        id: 'R1-01', quote: 'The hero image is cut off on my phone', path: '/about-us', class: 'block', fix: 'F1-01',
      },
      {
        id: 'R1-02', quote: 'Hero photo cropped | on mobile', path: '/careers', class: 'block', fix: 'F1-01', duplicateOf: 'R1-01',
      },
      {
        id: 'R1-03', quote: 'The phone number is wrong', path: '/contact', class: 'content', fix: 'F1-02',
      },
      {
        id: 'R1-04', quote: 'Please reword the intro', path: '/about-us', class: 'out-of-scope', answer: 'Copy stays as it is until launch, as agreed on November 20.', decided: '2026-11-20',
      },
      {
        id: 'R1-05', quote: 'The body font looks lighter', path: '/about-us', class: 'as-is', answer: 'The current site uses the same weight.', evidence: 'parity',
      },
      {
        id: 'R1-06', quote: 'Something is off on the map', path: '/contact', class: 'question', answer: 'Which map do you mean, and on which device?',
      },
      {
        id: 'R1-07', quote: 'Careers link missing from the footer', path: '/footer', class: 'fragment', fix: 'F1-03',
      },
    ],
  },
});

test('verify.mjs offline, with statuses from a file: text checks pass and fail, a look waits for a person', async () => {
  const dir = files();
  const fetchFn = standIn(site);
  await inProject(dir, fetchFn, async () => {
    const r = await verify({ statuses: 'statuses.json', offline: true }, quiet);
    assert.deepEqual(r.rows.map((x) => [x.fix, x.result, x.action]), [['F1-01', 'look', 'none'], ['F1-02', 'pass', 'comment'], ['F1-03', 'fail', 'reopen']]);
    assert.ok(fetchFn.calls.every((c) => c.url.startsWith(PREVIEW)), 'no Jira call offline');
    const md = fs.readFileSync(r.file, 'utf8');
    assert.match(md, /\| F1-03 \| WEB-103 \| Done \| fail \| .*\/footer doesn't contain "Careers" \| \*\*reopen\*\* \|/);
    assert.match(md, /A look needs a person/);
    await assert.rejects(verify({ statuses: 'statuses.json', offline: true, apply: true }, quiet), /--apply needs/);
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('verify.mjs --apply comments with the evidence, reopens what failed, and records it', async () => {
  const dir = files();
  const fetchFn = standIn(site);
  await inProject(dir, fetchFn, async () => {
    const r = await verify({ apply: true, result: ['F1-01=pass'], evidence: [`F1-01=${path.join(dir, 'shot.png')}`] }, quiet);
    assert.deepEqual(r.rows.map((x) => [x.fix, x.result]), [['F1-01', 'pass'], ['F1-02', 'pass'], ['F1-03', 'fail']]);
    const writes = fetchFn.calls.filter((c) => c.method !== 'GET' && c.url.startsWith(SITE) && !c.url.includes('/search/jql')).map((c) => `${c.method} ${new URL(c.url).pathname}`);
    assert.deepEqual(writes, [
      'POST /rest/api/3/issue/WEB-101/comment', 'POST /rest/api/3/issue/WEB-101/attachments',
      'POST /rest/api/3/issue/WEB-102/comment',
      'POST /rest/api/3/issue/WEB-103/comment', 'POST /rest/api/3/issue/WEB-103/transitions',
    ]);
    const reopen = fetchFn.calls.find((c) => c.method === 'POST' && c.url.endsWith('WEB-103/transitions'));
    assert.deepEqual(json(reopen), { transition: { id: '11' } });
    const comment = fetchFn.calls.find((c) => c.url.endsWith('WEB-103/comment'));
    assert.match(adfText(json(comment).body), /the fix isn't there yet\. .*\/footer doesn't contain "Careers"/);
    const saved = JSON.parse(fs.readFileSync('.migration/review-log.json', 'utf8'));
    assert.equal(saved.fixes['F1-02'].verified.result, 'pass');
    assert.equal(saved.fixes['F1-03'].verified.result, 'fail');
    assert.equal(saved.fixes['F1-04'].verified, undefined, 'still in progress: not checked');

    // the client's reply: fixed items link to the page, repeats point at the first, questions listed
    const out = reply({ round: 1 }, quiet);
    const md = fs.readFileSync(out.file, 'utf8');
    assert.match(md, /^---\ntitle: "Review round 1: our answers"\nsubtitle: "Your comments of December 2, 2026 \(email of Dec 2\)"/);
    assert.match(md, /You made 7 points: 1 we'll fix, 3 fixed, 1 work as the current site does, 1 out of scope, 1 need more from you\./);
    assert.match(md, /\| 1 \| \/about-us \| The hero image is cut off on my phone \| Fixed\. \| \[\/about-us\]\(https:\/\/main--www--acme\.aem\.page\/about-us\) \|/);
    assert.match(md, /\| 2 \| \/careers \| Hero photo cropped \\\| on mobile \| Same point as 1\. Fixed\. \|/);
    assert.match(md, /\| 7 \| \/footer \| Careers link missing from the footer \| We'll fix this\. \| {2}\|/);
    assert.match(md, /# What we need from you\n\n- \*\*6\.\*\* Which map do you mean, and on which device\?/);
    assert.ok(!/WEB-\d+/.test(md), 'no ticket keys: the client doesn\'t see our Jira');
    assert.deepEqual(out.summary.waitingOnClient, ['R1-06']);
    assert.equal(out.summary.fixed, 3);
    assert.equal(out.summary.tickets, 3);
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('verify.mjs --apply: a failed fix with no way back to To Do stops the run before anything is written', async () => {
  const dir = files();
  const doneOnly = { body: { transitions: [{ id: '31', name: 'Done', to: { statusCategory: { key: 'done' } } }] } };
  const fetchFn = standIn((c) => (/\/transitions$/.test(c.url) && c.method === 'GET' ? doneOnly : site(c)));
  await inProject(dir, fetchFn, async () => {
    await assert.rejects(verify({ apply: true }, quiet), /WEB-103: no To Do transition \(it has Done\); set "reopen" in \.migration\/jira\.json\. Nothing was changed in Jira\./);
    assert.deepEqual(fetchFn.calls.filter((c) => c.method === 'POST' && !c.url.includes('/search/jql')).map((c) => c.url), [], 'no comment, no transition');
    assert.equal(JSON.parse(fs.readFileSync('.migration/review-log.json', 'utf8')).fixes['F1-02'].verified, undefined);
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});
