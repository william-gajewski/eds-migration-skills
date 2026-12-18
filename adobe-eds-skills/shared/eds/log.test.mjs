// node --test adobe-eds-skills/shared/eds/log.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  firstPublished, folderPath, liveAt, notInLog, pathActions, published, readLog, waitingOnPreview, whoFrom,
} from './log.mjs';

const MIN = 60000;
const ENTRIES = [
  {
    timestamp: 1000, route: 'preview', method: 'POST', path: '/a', user: 'me@delivery.example', status: 200,
  },
  {
    timestamp: 2000, route: 'live', method: 'POST', path: '/a', user: 'me@delivery.example', status: 200,
  },
  {
    timestamp: 2000 + MIN, route: 'live', method: 'POST', paths: ['/a', '/b'], user: 'me@delivery.example', status: 200,
  },
  {
    timestamp: 5000 + 20 * MIN, route: 'live', method: 'DELETE', path: '/a', user: 'author@client.example', status: 204,
  },
  {
    timestamp: 3000, route: 'live', method: 'POST', path: '/c', user: 'me@delivery.example', status: 500,
  },
  {
    timestamp: 3000, route: 'code', ref: 'main', user: 'me@delivery.example',
  },
  {
    timestamp: 4000, route: 'live', method: 'POST', path: '/docs/index', user: 'author@client.example',
  },
];

test('folderPath: a folder\'s index document is its folder', () => {
  assert.equal(folderPath('/index'), '/');
  assert.equal(folderPath('/docs/index'), '/docs/');
  assert.equal(folderPath('/docs/indexes'), '/docs/indexes');
  assert.equal(folderPath('/x'), '/x');
});

test('pathActions: preview and publish actions per path, oldest first; a bulk entry only where a path has none of its own; failures left out', () => {
  const byPath = pathActions(ENTRIES);
  assert.deepEqual([...byPath.keys()].sort(), ['/a', '/b', '/docs/']);
  assert.deepEqual(byPath.get('/a').map((x) => `${x.route} ${x.method}${x.bulk ? ' bulk' : ''}`), ['preview POST', 'live POST', 'live DELETE'], 'the bulk publish of /a within 15 minutes of its own is not counted again');
  assert.deepEqual(byPath.get('/b').map((x) => `${x.route} ${x.method}${x.bulk ? ' bulk' : ''}`), ['live POST bulk']);
  assert.equal(byPath.has('/c'), false, 'a failed publish is not an action');
});

test('liveAt and firstPublished', () => {
  const a = pathActions(ENTRIES).get('/a');
  assert.equal(liveAt(a), false, 'unpublished last');
  assert.equal(liveAt(a, 3000), true, 'published at 2000, before 3000');
  assert.equal(liveAt(a, 1500), false, 'only previewed by then');
  assert.equal(firstPublished(a).t, 2000);
  assert.equal(firstPublished([{ t: 1, route: 'preview', method: 'POST' }]), null);
});

test('waitingOnPreview: a preview in the span that no publish or delete came after', () => {
  const at = (t, route, method = 'POST') => ({ t, route, method });
  const span = [100, 200];
  const waits = (actions) => waitingOnPreview(actions, ...span)?.t ?? null;
  assert.equal(waits([at(150, 'preview')]), 150);
  assert.equal(waits([at(150, 'preview'), at(160, 'preview', 'DELETE')]), null, 'previewed, then deleted: nothing waits on preview');
  assert.equal(waits([at(150, 'preview'), at(160, 'preview', 'DELETE'), at(170, 'preview')]), 170, 'previewed again after the delete');
  assert.equal(waits([at(150, 'preview'), at(160, 'live')]), null, 'published in the span');
  assert.equal(waits([at(50, 'live'), at(150, 'preview')]), 150, 'newer than what is live');
  assert.equal(waits([at(50, 'preview', 'DELETE'), at(150, 'preview')]), 150, 'a delete before the preview does not count');
  assert.equal(waits([at(150, 'preview'), at(160, 'live', 'DELETE')]), 150, 'an unpublish leaves the preview');
  assert.equal(waits([at(50, 'preview')]), null, 'previewed only before the span');
  assert.equal(waits([at(150, 'preview'), at(250, 'preview', 'DELETE')]), 150, 'a delete after the span is not seen');
});

test('published: what the log or the index says is published, each path once, with its kind', () => {
  const byPath = pathActions(ENTRIES);
  const out = Object.fromEntries(published({ byPath, indexPaths: ['/a', '/x', '/nav', '/docs/index', '/modals/zip'] }).map((x) => [x.path, x]));
  assert.deepEqual(Object.keys(out).sort(), ['/a', '/b', '/docs/', '/modals/zip', '/nav', '/x']);
  assert.deepEqual([out['/b'].inLog, out['/b'].inIndex, out['/b'].kind], [true, false, 'page'], 'live by the log, missing from the index');
  assert.deepEqual([out['/a'].inLog, out['/a'].inIndex, out['/a'].first.t], [false, true, 2000], 'unpublished by the log, still in the index: kept for the live check');
  assert.deepEqual([out['/docs/'].inLog, out['/docs/'].inIndex], [true, true], '/docs/index in the index is /docs/');
  assert.deepEqual([out['/x'].inLog, out['/x'].first], [false, null], 'in the index only: published before the log\'s history');
  assert.equal(out['/nav'].kind, 'fragment');
  assert.equal(out['/modals/zip'].kind, 'fragment');
});

test('notInLog: the index paths the log has no action for, each once', () => {
  const byPath = pathActions(ENTRIES);
  assert.deepEqual(notInLog(['/a', '/old/page', '/docs/index', '/docs/', '/old/page', '/nav'], byPath), ['/old/page', '/nav']);
  assert.deepEqual(notInLog([], byPath), []);
});

test('whoFrom: ours or others by the team list; unassigned without one', () => {
  const who = whoFrom(['@delivery.example', 'someone@client.example', '+helper@users.noreply.github.com']);
  assert.deepEqual(who('Me@Delivery.example'), { who: 'ours', domain: 'delivery.example' });
  assert.deepEqual(who('someone@client.example'), { who: 'ours', domain: 'client.example' });
  assert.deepEqual(who('author@client.example'), { who: 'others', domain: 'client.example' });
  assert.deepEqual(who('12345+helper@users.noreply.github.com'), { who: 'ours', domain: '+helper@users.noreply.github.com' });
  assert.deepEqual(who(''), { who: 'unknown', domain: '-' });
  assert.deepEqual(who('scheduler'), { who: 'system', domain: 'scheduler' });
  assert.deepEqual(whoFrom([])('me@delivery.example'), { who: 'unassigned', domain: 'delivery.example' });
});

// fetch stood in by `answer(url, init, n)`
function standIn(answer) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: init?.headers || {} });
    return answer(String(url), init, calls.length);
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const LOG = {
  org: 'acme', site: 'www', from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-02T00:00:00Z'), token: 't0ken',
};

test('readLog: every page through links.next, the token as a bearer token', async () => {
  const f = standIn((url) => (url.includes('page=2')
    ? json({ entries: [{ timestamp: 2 }] })
    : json({ entries: [{ timestamp: 1 }], links: { next: 'https://admin.hlx.page/log/acme/www/main?page=2' } })));
  try {
    const pages = [];
    const r = await readLog({ ...LOG, onPage: (n) => pages.push(n) });
    assert.deepEqual(r, { entries: [{ timestamp: 1 }, { timestamp: 2 }], source: 'the admin API' });
    assert.deepEqual(pages, [1, 2]);
    assert.match(f.calls[0].url, /^https:\/\/admin\.hlx\.page\/log\/acme\/www\/main\?from=2026-12-01T00%3A00%3A00\.000Z&to=2026-12-02/);
    assert.equal(f.calls[0].headers.Authorization, 'Bearer t0ken');
  } finally { f.restore(); }
});

test('readLog: a 401 to the bearer token tries x-auth-token; refusals say what they mean', async () => {
  const f = standIn((url, init, n) => (n === 1 ? json({}, 401) : json({ entries: [] })));
  try {
    assert.deepEqual(await readLog(LOG), { entries: [], source: 'the admin API' });
    assert.equal(f.calls[1].headers['x-auth-token'], 't0ken');
    assert.equal(f.calls[1].headers.Authorization, undefined);
  } finally { f.restore(); }
  for (const [status, said] of [[403, /needs the author role or higher/], [404, /doesn't know acme\/www/], [500, /answered 500/]]) {
    const g = standIn(() => json({}, status));
    try { assert.match((await readLog(LOG)).error, said); } finally { g.restore(); }
  }
  assert.deepEqual(await readLog({ ...LOG, token: null }), { error: 'no sign-in' });
});

test('readLog: the token never follows a link off admin.hlx.page', async () => {
  const f = standIn(() => json({ entries: [], links: { next: 'https://elsewhere.example/log?page=2' } }));
  try {
    assert.match((await readLog(LOG)).error, /pointed to https:\/\/elsewhere\.example: not followed/);
    assert.equal(f.calls.length, 1);
  } finally { f.restore(); }
});
