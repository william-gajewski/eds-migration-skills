// node --test adobe-eds-skills/shared/eds/live.test.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import {
  acceptsOrigin, checkPath, HEAD_MAX, headFacts,
} from './live.mjs';

// a stand-in host on 127.0.0.1; it records each request's path and query
async function standIn() {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.url);
    const p = req.url.split('?')[0];
    if (p === '/with-head') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.write('<html><head><title>Plans &amp; pricing</title><meta content="guides, wide" name="template"><meta name="description" content="Our plans"></head><body>');
      res.end('x'.repeat(HEAD_MAX * 4)); // the body, which the check doesn't download
      return;
    }
    if (req.method === 'OPTIONS') {
      const allow = { '/takes-it': req.headers.origin, '/takes-any': '*' }[p];
      res.writeHead(p === '/takes-none' ? 200 : 204, allow ? { 'access-control-allow-origin': allow } : {});
      res.end();
      return;
    }
    if (p === '/page' || p === '/redirects.json') res.writeHead(200);
    else if (p === '/moved') res.writeHead(301, { location: `http://${req.headers.host}/page` });
    else if (p === '/locked') res.writeHead(401);
    else if (p === '/oops') res.writeHead(500);
    else res.writeHead(404);
    res.end('body');
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { base: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise((resolve) => { server.close(resolve); }) };
}

test('checkPath: live, redirected (and where), not found, protected, any other answer', async () => {
  const host = await standIn();
  try {
    assert.deepEqual(await checkPath(host.base, '/page', 'page'), { found: 'live' });
    assert.deepEqual(await checkPath(host.base, '/page', 'page', 'preview'), { found: 'on preview' });
    assert.deepEqual(await checkPath(host.base, '/moved', 'page'), { found: 'redirected', to: '/page' });
    assert.deepEqual(await checkPath(host.base, '/gone', 'page'), { found: 'not found' });
    assert.deepEqual(await checkPath(host.base, '/locked', 'page'), { found: 'protected' });
    assert.deepEqual(await checkPath(host.base, '/oops', 'page'), { found: 'answered 500' });
    assert.deepEqual(await checkPath(host.base, '/redirects.json', 'sheet'), { found: 'live' });
    assert.ok(host.seen.every((u) => /[?&]nocache=/.test(u)), 'past the cache');
    assert.match(host.seen.find((u) => u.startsWith('/redirects.json')), /\?limit=1&nocache=/, 'a sheet: one row');
  } finally { await host.close(); }
  const gone = await standIn();
  await gone.close();
  assert.match((await checkPath(gone.base, '/page', 'page')).found, /^no answer \(/);
});

test('checkPath with { head: true }: the title, description and template of an HTML page', async () => {
  const host = await standIn();
  try {
    assert.deepEqual(await checkPath(host.base, '/with-head', 'page', 'live', { head: true }), {
      found: 'live', head: { title: 'Plans & pricing', description: 'Our plans', template: 'guides, wide' },
    });
    assert.deepEqual(await checkPath(host.base, '/with-head', 'page'), { found: 'live' }, 'no head unless asked');
    assert.deepEqual(await checkPath(host.base, '/page', 'page', 'live', { head: true }), { found: 'live' }, 'not HTML: no head');
    const whole = await checkPath(host.base, '/with-head', 'page', 'live', { body: true });
    assert.equal(whole.head.title, 'Plans & pricing');
    assert.ok(whole.html.startsWith('<html><head>') && whole.html.length > HEAD_MAX * 4, 'the whole page with { body: true }');
  } finally { await host.close(); }
});

test('acceptsOrigin: one preflight, whether the endpoint lets a page at that origin post', async () => {
  const host = await standIn();
  const origin = 'https://main--www--acme.aem.live';
  try {
    assert.deepEqual(await acceptsOrigin(`${host.base}/takes-it`, origin), { accepts: true, status: 204, allowOrigin: origin });
    assert.deepEqual(await acceptsOrigin(`${host.base}/takes-any`, origin), { accepts: true, status: 204, allowOrigin: '*' });
    assert.deepEqual(await acceptsOrigin(`${host.base}/takes-none`, origin), { accepts: false, status: 200, allowOrigin: null });
    assert.ok(host.seen.filter((u) => u.startsWith('/takes')).length === 3, 'one request each');
  } finally { await host.close(); }
  const gone = await standIn();
  await gone.close();
  assert.match((await acceptsOrigin(`${gone.base}/takes-it`, origin)).error, /^no answer \(/);
});

test('headFacts: missing is null, empty is \'\', entities decoded, either attribute order', () => {
  assert.deepEqual(headFacts('<meta name="viewport" content="x">'), { title: null, description: null, template: null });
  assert.deepEqual(headFacts('<title></title><meta name="description" content=""><meta name="template">'), { title: '', description: '', template: '' });
  assert.deepEqual(headFacts("<TITLE> A &#8211; B &#x27;C&#x27; </TITLE><meta content='home' name='template'>"), { title: `A ${String.fromCharCode(0x2013)} B 'C'`, description: null, template: 'home' });
});
