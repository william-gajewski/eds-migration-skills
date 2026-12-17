// node --test adobe-eds-skills/shared/script/fetch.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_RATE, isRateLimited, limiter, pacedFetch, rateFor, waitMs,
} from './fetch.mjs';

// fetch stood in by `answer(url, init, n)`, n counting the calls from 1; each call's time recorded
function standIn(answer) {
  const real = globalThis.fetch;
  const calls = [];
  const start = Date.now();
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init, at: Date.now() - start });
    return answer(String(url), init, calls.length);
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
const ok = () => new Response('ok', { status: 200 });

test('rateFor: the admin APIs 8 a second, aem.live and aem.page 100, any other host 10', () => {
  assert.equal(rateFor('admin.hlx.page'), 8);
  assert.equal(rateFor('admin.da.live'), 8);
  assert.equal(rateFor('main--www--acme.aem.live'), 100);
  assert.equal(rateFor('feature--www--acme.aem.page'), 100);
  assert.equal(rateFor('www.legacy.example'), DEFAULT_RATE);
  assert.equal(rateFor('api.github.com'), 10);
  assert.equal(rateFor('localhost:3000'), 10);
  assert.equal(rateFor('evil.aem.live.example'), 10, 'a look-alike host gets the default');
});

test('isRateLimited: a 429, or a 503 whose x-error says (429); no other answer', () => {
  assert.equal(isRateLimited(new Response(null, { status: 429 })), true);
  assert.equal(isRateLimited(new Response(null, { status: 503, headers: { 'x-error': 'Unable to preview: (429) Too many requests' } })), true);
  assert.equal(isRateLimited(new Response(null, { status: 503 })), false);
  assert.equal(isRateLimited(new Response(null, { status: 500 })), false);
  assert.equal(isRateLimited(new Response(null, { status: 200 })), false);
});

test('waitMs: the header in seconds, else 2 to the power of the attempt, at most 90 seconds', () => {
  const r = (headers) => new Response(null, { status: 429, headers });
  assert.equal(waitMs(r({ 'x-retry-after': '3' }), 1), 3250);
  assert.equal(waitMs(r({ 'retry-after': '1' }), 1), 1250);
  assert.equal(waitMs(r({ 'x-retry-after': '0' }), 4), 250, 'zero means try again now');
  assert.equal(waitMs(r({}), 1), 2250);
  assert.equal(waitMs(r({}), 3), 8250);
  assert.equal(waitMs(r({ 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }), 2), 4250, 'a date counts as no number');
  assert.equal(waitMs(r({ 'x-retry-after': '600' }), 1), 90250);
});

test('limiter: one schedule for every host, 1000 / rate milliseconds apart', async () => {
  const f = standIn(ok);
  try {
    const paced = limiter(20);
    await Promise.all([
      paced('https://one.example/a'), paced('https://two.example/b'), paced('https://one.example/c'),
    ]);
    // each call starts no earlier than its slot, 50 ms after the one before (a late timer can make
    // two starts closer together, never one early)
    const at = f.calls.map((c) => c.at).sort((a, b) => a - b);
    assert.ok(at[1] >= 45 && at[2] >= 95, `slots at 0, 50 and 100 ms: ${at.join(', ')}`);
  } finally { f.restore(); }
});

test('pacedFetch: each host has its own schedule', async () => {
  const f = standIn(ok);
  try {
    await Promise.all([
      pacedFetch('https://www.first.example/1'), pacedFetch('https://www.first.example/2'), pacedFetch('https://www.second.example/1'),
    ]);
    const first = f.calls.filter((c) => c.url.includes('first')).map((c) => c.at);
    const second = f.calls.find((c) => c.url.includes('second')).at;
    assert.ok(first[1] >= 95, `a host at 10 a second: the second call's slot is at 100 ms: ${first.join(', ')}`);
    assert.ok(second < 50, `another host doesn't wait for it: ${second}`);
  } finally { f.restore(); }
});

test('a 429 is waited out and tried again; a 503 that says (429) too', async () => {
  const f = standIn((url, init, n) => (n === 1
    ? new Response('slow down', { status: 429, headers: { 'x-retry-after': '0' } })
    : ok()));
  try {
    const res = await limiter(1000)('https://admin.hlx.page/status/acme/www/main/');
    assert.equal(res.status, 200);
    assert.equal(f.calls.length, 2);
    assert.ok(f.calls[1].at >= 240, `waited the header's 0 s and a quarter second: ${f.calls[1].at}`);
  } finally { f.restore(); }
  const g = standIn((url, init, n) => (n === 1
    ? new Response(null, { status: 503, headers: { 'x-error': '(429) rate limited by the content source', 'retry-after': '0' } })
    : ok()));
  try {
    assert.equal((await limiter(1000)('https://admin.hlx.page/preview/acme/www/main/x')).status, 200);
    assert.equal(g.calls.length, 2);
  } finally { g.restore(); }
});

test('nothing else is retried: a 503, a 500 or a network error goes back as it came', async () => {
  for (const status of [503, 500, 404]) {
    const f = standIn(() => new Response(null, { status }));
    try {
      assert.equal((await limiter(1000)('https://www.legacy.example/x')).status, status);
      assert.equal(f.calls.length, 1, `${status} isn't retried`);
    } finally { f.restore(); }
  }
  const g = standIn(() => { throw new TypeError('fetch failed'); });
  try {
    await assert.rejects(limiter(1000)('https://www.legacy.example/x'), /fetch failed/);
    assert.equal(g.calls.length, 1);
  } finally { g.restore(); }
});

test('after its last try a rate limit goes back to the caller', async () => {
  const f = standIn(() => new Response(null, { status: 429, headers: { 'retry-after': '0' } }));
  try {
    assert.equal((await limiter(1000, 3)('https://main--www--acme.aem.live/x')).status, 429);
    assert.equal(f.calls.length, 3);
  } finally { f.restore(); }
});

test('timeoutMs: a time limit for each try, not passed on to fetch', async () => {
  const f = standIn(ok);
  try {
    await limiter(1000)('https://www.legacy.example/x', { timeoutMs: 5000, headers: { a: 'b' } });
    const { init } = f.calls[0];
    assert.equal('timeoutMs' in init, false);
    assert.ok(init.signal instanceof AbortSignal);
    assert.deepEqual(init.headers, { a: 'b' });
  } finally { f.restore(); }
});
