// node --test adobe-eds-skills/legacy-redirects/scripts/check.test.mjs
// The sites are answered by a stand-in for fetch: nothing leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { check } from './check.mjs';

const LIVE = 'https://main--www--acme.aem.live';
const LEGACY = 'https://www.acme.example';

test('check --cutover: rows to the production origin loop or land on a missing page', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-'));
  const config = path.join(dir, 'redirects.config.json');
  fs.writeFileSync(config, JSON.stringify({
    org: 'acme', site: 'www', sources: [{ prefix: '', origin: LEGACY }], cutoverOrigins: [LEGACY],
  }));
  const file = path.join(dir, 'redirects.json');
  fs.writeFileSync(file, JSON.stringify({
    data: [
      { Source: '/contact', Destination: `${LEGACY}/contact` },
      { Source: '/Old_Page.html', Destination: `${LEGACY}/old-page` },
      { Source: '/About_Us.html', Destination: '/about-us' },
    ],
  }));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = new URL(String(input));
    const ok = u.origin === LEGACY || (u.origin === LIVE && u.pathname === '/about-us');
    const res = new Response(null, { status: ok ? 200 : 404 });
    Object.defineProperty(res, 'url', { value: String(input) });
    return res;
  };
  try {
    const before = await check({ config, file, 'no-status': true }, () => {});
    assert.equal(before.cutover.length, 2);
    assert.equal(before.self.length + before.broken.length + before.chain.length, 0, 'fine while the legacy site serves those URLs');

    const lines = [];
    const after = await check({
      config, file, 'no-status': true, cutover: true,
    }, (l) => lines.push(l));
    assert.deepEqual(after.self.map((r) => r.Source), ['/contact']);
    assert.deepEqual(after.broken.map((r) => [r.Source, r.status]), [['/Old_Page.html', 404]]);
    assert.match(lines[0], /checked as after cutover \(www\.acme\.example serve this site\)/);
    await assert.rejects(check({ config: path.join(dir, 'nope.json'), file }, () => {}), /No redirects config/);
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
