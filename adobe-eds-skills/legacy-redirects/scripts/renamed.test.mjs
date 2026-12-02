// node --test adobe-eds-skills/legacy-redirects/scripts/renamed.test.mjs
// DA is answered by a stand-in for fetch: nothing leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { renamed } from './renamed.mjs';

const LEGACY = 'https://www.acme.example';
const PARTNERS = 'https://partners.acme.example';
const DA = 'https://admin.da.live/source/acme/www';

// renamed.mjs writes its report under the home folder: point that at the test's folder
function homeAt(dir) {
  const was = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = dir;
  process.env.USERPROFILE = dir;
  return () => Object.entries(was).forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; });
}

test('renamed: the list wins over the rule, and every destination is checked in DA', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'renamed-'));
  const config = path.join(dir, 'redirects.config.json');
  fs.writeFileSync(config, `${JSON.stringify({
    org: 'acme',
    site: 'www',
    sources: [{ prefix: '/partners', origin: PARTNERS }, { prefix: '', origin: LEGACY }],
    force: { '/Forced.html': '/forced' },
  }, null, 2)}\n`);
  // the rows as Experience Modernization Agent's chat gives them
  const list = path.join(dir, 'ema-redirects.md');
  fs.writeFileSync(list, [
    'Here are the source URLs whose path changed:',
    '',
    '| Source | Destination |',
    '|---|---|',
    `| ${LEGACY}/About_Us.html | /about-us |`,
    '| /Team_Page.html | https://main--www--acme.aem.page/team |',
    '| /x.html | /x/index |',
    '| https://other.example/y | /y |',
    '| /q?id=1 | /q |',
    '| /Bad.html | https://elsewhere.example/Not_A_Page.HTML |',
    '',
  ].join('\n'));
  // the site catalog's URL list: field names don't matter
  const urls = path.join(dir, 'urls-all.json');
  fs.writeFileSync(urls, JSON.stringify({
    urls: [
      { url: `${LEGACY}/About_Us.html` }, { url: `${LEGACY}/News/` }, { url: `${LEGACY}/contact` },
      { url: `${LEGACY}/files/doc.pdf` }, { url: `${PARTNERS}/Claims_Form.html` }, { url: `${LEGACY}/Team_Page.html` },
      { url: `${LEGACY}/Forced.html` }, { url: `${LEGACY}/___.html` },
    ],
  }));
  const inDa = new Set(['/about-us.html', '/team.html', '/news/index.html', '/forced.html']);
  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    asked.push(`${init.method || 'GET'} ${url}`);
    if (url.startsWith(`${DA}/`) && init.method === 'HEAD') return new Response(null, { status: inDa.has(decodeURI(url.slice(DA.length))) ? 200 : 404 });
    return new Response(null, { status: 500 });
  };
  process.env.DA_TOKEN = 'test-token';
  const restoreHome = homeAt(dir);
  const out = path.join(dir, 'renamed.json');
  try {
    const r = await renamed({
      config, list, urls, out,
    }, () => {});
    assert.deepEqual(r.rows.map((x) => [x.source, x.destination, x.from]), [
      ['/About_Us.html', '/about-us', 'list'],
      ['/Forced.html', '/forced', 'rule'],
      ['/News', '/news/', 'rule'],
      ['/News/', '/news/', 'rule'],
      ['/Team_Page.html', '/team', 'list'],
      ['/partners/Claims_Form.html', '/partners/claims-form', 'rule'],
      ['/x.html', '/x/', 'list'],
    ]);
    assert.equal(r.rows.find((x) => x.source === '/partners/Claims_Form.html').legacy, `${PARTNERS}/Claims_Form.html`);
    assert.equal(r.rows.find((x) => x.source === '/Team_Page.html').legacy, `${LEGACY}/Team_Page.html`);
    assert.equal(r.rows.find((x) => x.source === '/News').legacy, `${LEGACY}/News`);
    assert.deepEqual(r.notes.disagree, [{ source: '/Team_Page.html', list: '/team', rule: '/team-page' }]);
    assert.deepEqual(r.notes.forced, ['/Forced.html']);
    assert.deepEqual(r.notes.query, ['/q?id=1']);
    assert.deepEqual(r.notes.badDestination, ['/Bad.html -> https://elsewhere.example/Not_A_Page.HTML']);
    assert.deepEqual(r.notes.invalid, [`${LEGACY}/___.html`]);
    assert.equal(r.notes.files, 1);
    assert.equal(r.notes.unchanged, 1); // /contact
    assert.deepEqual([...r.notes.foreign], ['https://other.example']);
    assert.deepEqual(r.missing.map((x) => x.source).sort(), ['/partners/Claims_Form.html', '/x.html']);
    assert.ok(asked.every((a) => a.startsWith(`HEAD ${DA}/`)), 'only DA HEAD requests');

    // the file, and the config pointing at it
    const file = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(file.rows.length, 7);
    assert.deepEqual(file.inputs.map((i) => i.split(':')[0]), ['list', 'urls']);
    const conf = JSON.parse(fs.readFileSync(config, 'utf8'));
    // Windows paths compare without case (the drive letter can come either way)
    const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
    assert.equal(norm(conf.renamed), norm(out));
    assert.deepEqual(Object.keys(conf), ['org', 'site', 'sources', 'force', 'renamed']);
    assert.ok(r.report.startsWith(dir), 'the report stays in the test folder');
    const report = fs.readFileSync(path.join(r.report, 'report.md'), 'utf8');
    assert.match(report, /\*\*7 renamed URLs\*\*/);
    assert.match(report, /\*\*2 renamed URLs point at a path with none\*\*/);

    // a second run with the same inputs changes nothing
    const again = await renamed({
      config, list, urls, out,
    }, () => {});
    assert.deepEqual(again.diff, { added: 0, changed: 0, removed: 0 });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.DA_TOKEN;
    restoreHome();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('renamed: a list without Source and Destination columns is refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'renamed-'));
  const config = path.join(dir, 'redirects.config.json');
  fs.writeFileSync(config, JSON.stringify({ org: 'acme', site: 'www', sources: [{ prefix: '', origin: LEGACY }] }));
  const list = path.join(dir, 'list.csv');
  fs.writeFileSync(list, 'Page,Title\n/a,A\n');
  const restoreHome = homeAt(dir);
  try {
    await assert.rejects(renamed({ config, list, 'no-da': true }, () => {}), /no Source and Destination columns \(found: Page, Title\)/);
  } finally {
    restoreHome();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
