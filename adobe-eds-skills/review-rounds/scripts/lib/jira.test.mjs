// node --test adobe-eds-skills/review-rounds/scripts/lib/jira.test.mjs
// Jira is answered by a stand-in for fetch: nothing leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  adf, adfText, jiraClient, loadConfig, loadCredentials,
} from './jira.mjs';
import {
  inProject, json, project, standIn,
} from './testing.mjs';

const SITE = 'https://acme.atlassian.net';
const TOKEN = 'test-token-not-real';

test('the sign-in: the environment, then the file, and an error that never holds a token', async () => {
  const dir = project({ 'creds.json': { email: 'dev@acme.example', token: TOKEN } });
  await inProject(dir, null, async () => {
    assert.equal(loadCredentials({ optional: true }), null);
    const err = (() => { try { loadCredentials(); return null; } catch (e) { return e; } })();
    assert.match(err.message, /\.jira[\\/]credentials\.json/);
    assert.match(err.message, /Don't paste a token into a chat/);
  });
  await inProject(dir, null, async () => {
    assert.deepEqual(loadCredentials(), { email: 'dev@acme.example', token: TOKEN, from: path.join(dir, 'creds.json') });
  }, { JIRA_CREDENTIALS_FILE: path.join(dir, 'creds.json') });
  await inProject(dir, null, async () => {
    fs.mkdirSync(path.join(dir, '.home', '.jira'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.home', '.jira', 'credentials.json'), JSON.stringify({ email: 'me@acme.example', token: TOKEN }));
    assert.equal(loadCredentials().email, 'me@acme.example');
    // the key other Jira tools use for the token, next to keys this one doesn't read
    fs.writeFileSync(path.join(dir, '.home', '.jira', 'credentials.json'), JSON.stringify({ url: 'https://acme.atlassian.net', email: 'me@acme.example', apiToken: TOKEN }));
    assert.equal(loadCredentials().token, TOKEN);
  });
  await inProject(dir, null, async () => {
    assert.equal(loadCredentials().from, 'JIRA_EMAIL and JIRA_API_TOKEN');
  }, { JIRA_EMAIL: 'ci@acme.example', JIRA_API_TOKEN: TOKEN });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the settings: checked, with defaults', async () => {
  const dir = project({ '.migration/jira.json': { site: `${SITE}/`, project: 'WEB' } });
  await inProject(dir, null, async () => {
    const c = loadConfig();
    assert.equal(c.site, SITE);
    assert.equal(c.api, SITE);
    assert.deepEqual(c.issueTypes, { default: 'Task' });
    fs.writeFileSync('.migration/jira.json', JSON.stringify({ site: SITE, project: 'web' }));
    assert.throws(() => loadConfig(), /"project" must be a project key/);
    // the token goes to Atlassian only
    fs.writeFileSync('.migration/jira.json', JSON.stringify({ site: 'https://jira.acme.example', project: 'WEB' }));
    assert.throws(() => loadConfig(), /must be a Jira Cloud site/);
    fs.writeFileSync('.migration/jira.json', JSON.stringify({ site: SITE, api: 'https://collector.example/ex/jira/1', project: 'WEB' }));
    assert.throws(() => loadConfig(), /"api" must be the site or https:\/\/api\.atlassian\.com/);
    fs.writeFileSync('.migration/jira.json', JSON.stringify({ site: SITE, api: 'https://api.atlassian.com/ex/jira/0a1b-2c', project: 'WEB' }));
    assert.equal(loadConfig().api, 'https://api.atlassian.com/ex/jira/0a1b-2c');
    assert.throws(() => jiraClient({ site: 'http://acme.atlassian.net', project: 'WEB' }, { email: 'a', token: 'b' }), /must be a Jira Cloud site/);
    fs.writeFileSync('.migration/jira.json', '{ "site": ');
    assert.throws(() => loadConfig(), /^Error: \.migration\/jira\.json isn't valid JSON/);
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Atlassian Document Format: empty parts are left out', () => {
  const d = adf.doc(adf.h(3, 'What the client said'), adf.quote('Too small'), adf.p('R1-01: ', adf.link('/about', 'https://x.example/about'), '', null, ', at 390px'));
  assert.equal(d.type, 'doc');
  assert.equal(d.version, 1);
  assert.equal(d.content[2].content.length, 3);
  assert.equal(adfText(d), 'What the client said\nToo small\nR1-01: /about, at 390px');
  assert.deepEqual(adf.p(''), { type: 'paragraph' });
});

test('the client: pages of issue types and fields, searches, files and retries', async () => {
  let rateLimited = false;
  const fetchFn = standIn((c) => {
    const u = new URL(c.url);
    assert.match(c.headers.Authorization, /^Basic /);
    // Jira Cloud answers a POST sent with a browser's user agent with 403 "XSRF check failed"
    assert.ok(c.headers['User-Agent'] && !/Mozilla|Chrome|Safari|Gecko/i.test(c.headers['User-Agent']), `a browser's user agent: ${c.headers['User-Agent']}`);
    if (u.pathname === '/rest/api/3/myself') return { body: { accountId: 'a1', displayName: 'Dev' } };
    if (u.pathname === '/rest/api/3/issue/createmeta/WEB/issuetypes') {
      const start = Number(u.searchParams.get('startAt'));
      return { body: { issueTypes: start === 0 ? [{ id: '1', name: 'Task' }] : [{ id: '2', name: 'Bug' }], total: 2 } };
    }
    if (u.pathname === '/rest/api/3/issue/createmeta/WEB/issuetypes/1') return { body: { values: [{ fieldId: 'summary', required: true }], total: 1 } };
    if (u.pathname === '/rest/api/3/search/jql') {
      const b = json(c);
      if (!b.nextPageToken) return { body: { issues: [{ key: 'WEB-1' }], nextPageToken: 't1' } };
      if (b.nextPageToken === 't1') return { body: { issues: [{ key: 'WEB-2' }], nextPageToken: 't1' } }; // repeats its token
      return { body: { issues: [] } };
    }
    if (u.pathname === '/rest/api/3/issue' && c.method === 'POST') {
      if (!rateLimited) { rateLimited = true; return { status: 429, headers: { 'Retry-After': '0.01' }, body: {} }; }
      return { status: 201, body: { id: '10', key: 'WEB-3' } };
    }
    if (u.pathname === '/rest/api/3/issue/WEB-3/attachments') {
      assert.equal(c.headers['X-Atlassian-Token'], 'no-check');
      assert.equal(c.body.get('file').name, 'shot.png');
      return { body: [{ id: '5' }] };
    }
    if (u.pathname === '/rest/api/3/issue/WEB-9') return { status: 401, body: { errorMessages: ['Client must be authenticated'] } };
    if (u.pathname === '/rest/api/3/issue/WEB-8/comment') return { status: 403, body: 'XSRF check failed' };
    if (u.pathname === '/rest/api/3/issue/WEB-7') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    return { status: 404, body: {} };
  });
  const dir = project({ 'shot.png': 'png' });
  await inProject(dir, fetchFn, async () => {
    const client = jiraClient({ site: SITE, project: 'WEB' }, { email: 'dev@acme.example', token: TOKEN });
    assert.equal((await client.myself()).displayName, 'Dev');
    assert.deepEqual((await client.issueTypes()).map((t) => t.name), ['Task', 'Bug']);
    assert.deepEqual((await client.fields('1')).map((f) => f.fieldId), ['summary']);
    assert.deepEqual((await client.search('project = WEB')).map((i) => i.key), ['WEB-1', 'WEB-2'], 'stops when a page token repeats');
    assert.equal((await client.create({ summary: 'x' })).key, 'WEB-3', 'waits out a 429 and tries again');
    await client.attach('WEB-3', path.join(dir, 'shot.png'));
    const err = await client.edit('WEB-9', {}).catch((e) => e);
    assert.equal(err.status, 401);
    assert.match(err.message, /Client must be authenticated/);
    assert.match(err.message, /token may have expired/);
    assert.ok(!err.message.includes(TOKEN) && !err.message.includes('Basic'), 'no sign-in in the error');
    // Jira's answer when it isn't JSON, and not the permissions hint, which would mislead
    const xsrf = await client.comment('WEB-8', adf.doc(adf.p('x'))).catch((e) => e);
    assert.match(xsrf.message, /403, XSRF check failed \/ Jira refuses a write sent with a browser's user agent/);
    assert.doesNotMatch(xsrf.message, /permissions/);
    // no answer at all: where it went, and why, without the request
    const down = await client.issue('WEB-7').catch((e) => e);
    assert.equal(down.message, 'Jira GET /rest/api/3/issue/WEB-7: no answer from acme.atlassian.net (ENOTFOUND)');
  });
  fs.rmSync(dir, { recursive: true, force: true });
});
