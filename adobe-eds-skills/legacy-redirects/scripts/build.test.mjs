// node --test adobe-eds-skills/legacy-redirects/scripts/build.test.mjs
// A small site, its legacy site, DA and the admin API, all answered by a stand-in for fetch: nothing
// leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { build, daSheetLine, variants } from './build.mjs';
import { parseArgs } from './lib/site.mjs';

const LIVE = 'https://main--www--acme.aem.live';
const PREVIEW = 'https://main--www--acme.aem.page';
const LEGACY = 'https://www.acme.example';
const DA = 'https://admin.da.live/source/acme/www';
const STATUS = 'https://admin.hlx.page/status/acme/www/main';

// fetch, answered from a function of (url, method); every call is recorded
function stub(answer) {
  const calls = [];
  const fn = async (input, init = {}) => {
    const url = String(input);
    const method = (init.method || 'GET').toUpperCase();
    calls.push(`${method} ${url}`);
    const r = answer(url, method) || { status: 404 };
    let body = null;
    if (method !== 'HEAD' && r.body !== undefined) body = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    const res = new Response(body, { status: r.status || 200, headers: r.headers || {} });
    Object.defineProperty(res, 'url', { value: r.url || url });
    return res;
  };
  fn.calls = calls;
  return fn;
}

const links = (...hrefs) => `<div>${hrefs.map((h) => `<a href="${h}">x</a>`).join(' ')}</div>`;

// daSheet: how DA answers for its copy of the sheet (default: the same rows as live)
function site({ daSheet } = {}) {
  const plain = {
    '/nav': links('/', '/news/'),
    '/footer': links('/'),
    '/index': links('/about-us', '/About_Us.html', '/contact', '/team.html', '/old-stuff', `${LEGACY}/about-us`, `${LEGACY}/Careers_Page.html`),
    '/news/index': links('/news/item-1', '/Products/'),
    '/about-us': links('/about-us/', '/Old_Page.html'),
  };
  const live200 = new Set(['/', '/about-us', '/news/', '/news/item-1', '/careers']);
  const daDocs = new Set(['/index.html', '/about-us.html', '/news/index.html', '/news/item-1.html', '/team.html', '/products/index.html',
    '/gone.html', '/careers.html', '/conflict-page.html', '/forced.html']);
  const publishedPaths = new Set(['/about-us', '/team', '/careers']);
  const sheet = { data: [{ Source: '/Forced_Page.html', Destination: '/forced' }, { Source: '/gone', Destination: `${LEGACY}/gone` }] };
  return (url, method) => {
    const u = new URL(url);
    if (url.startsWith(`${LIVE}/query-index.json`)) return { body: { data: [{ path: '/' }, { path: '/about-us' }, { path: '/news/' }] } };
    if (url.startsWith(`${LIVE}/metadata.json`)) return { status: 404 };
    if (url.startsWith(`${LIVE}/redirects.json`)) return { body: sheet };
    if (url === `${DA}/redirects.json` && method === 'GET') return daSheet || { body: sheet };
    if ((u.origin === LIVE || u.origin === PREVIEW) && u.pathname.endsWith('.plain.html')) {
      const p = decodeURI(u.pathname).replace(/\.plain\.html$/, '');
      return plain[p] !== undefined ? { body: plain[p] } : { status: 404 };
    }
    if (u.origin === LIVE && method === 'HEAD') return { status: live200.has(decodeURI(u.pathname)) ? 200 : 404 };
    if (url.startsWith(`${DA}/`) && method === 'HEAD') return { status: daDocs.has(decodeURI(url.slice(DA.length))) ? 200 : 404 };
    if (url.startsWith(`${STATUS}/`)) {
      const p = decodeURI(url.slice(STATUS.length)).replace(/\/index$/, '/').replace(/^\/$/, '/');
      const pub = publishedPaths.has(p);
      return { body: { live: pub ? { status: 200, sourceLocation: `markup:https://content.da.live/acme/www${p}`, lastModified: '2026-11-30T10:00:00Z' } : { status: 404 } } };
    }
    if (u.origin === LEGACY) {
      if (['/contact', '/Old_Page.html'].includes(decodeURI(u.pathname))) return { body: '<html></html>' };
      return { status: 404 };
    }
    return { status: 404 };
  };
}

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-redirects-'));
  fs.mkdirSync(path.join(dir, '.migration'));
  const renamedFile = path.join(dir, '.migration', 'renamed.json');
  fs.writeFileSync(renamedFile, JSON.stringify({
    rows: [
      { source: '/About_Us.html', destination: '/about-us', legacy: `${LEGACY}/About_Us.html`, from: 'list' },
      { source: '/Careers_Page.html', destination: '/careers', legacy: `${LEGACY}/Careers_Page.html`, from: 'rule' },
      { source: '/Old_Page.html', destination: '/old-page', legacy: `${LEGACY}/Old_Page.html`, from: 'rule' },
      { source: '/Waiting_Page.html', destination: '/waiting-page', legacy: `${LEGACY}/Waiting_Page.html`, from: 'rule' },
      { source: '/careers-old', destination: '/careers', legacy: `${LEGACY}/careers-old`, from: 'list' },
      { source: '/conflict-page', destination: '/elsewhere', legacy: `${LEGACY}/conflict-page`, from: 'list' },
    ],
  }));
  const config = path.join(dir, '.migration', 'redirects.config.json');
  fs.writeFileSync(config, JSON.stringify({
    org: 'acme',
    site: 'www',
    sources: [{ prefix: '', origin: LEGACY }],
    force: { '/Forced_Page.html': { to: '/forced', why: 'a legacy URL with capitals' } },
    renamed: renamedFile,
    cutoverOrigins: [LEGACY],
  }));
  return { dir, config };
}

test('variants: the pages a path written the legacy way can mean', () => {
  assert.deepEqual(variants('/About_Us.html'), ['/about-us']);
  assert.deepEqual(variants('/about-us/'), ['/about-us']);
  assert.deepEqual(variants('/team.html'), ['/team']);
  assert.deepEqual(variants('/Products/'), ['/products/', '/products']);
  assert.deepEqual(variants('/about-us'), []);
});

test('daSheetLine: DA\'s copy of the sheet, read or not', () => {
  assert.equal(daSheetLine('/redirects.json', 200, { onlyDa: 0, onlyLive: 0 }), '- DA\'s /redirects.json has the same rows as live.');
  assert.match(daSheetLine('/redirects.json', 200, { onlyDa: 2, onlyLive: 1 }), /^- \*\*DA's \/redirects\.json differs from live\*\* \(2 rows only in DA, 1 only live\)/);
  assert.equal(daSheetLine('/redirects.json', 404, null), '- DA has no /redirects.json yet: uploading creates it.');
  // a sheet DA wouldn't show (a 403 on a site whose permissions keep sheets from this sign-in) is
  // not "the same rows as live"
  assert.match(daSheetLine('/redirects.json', 403, null), /^- \*\*Couldn't read DA's \/redirects\.json\*\* \(HTTP 403\)/);
});

test('build: DA\'s sheet unreadable, or a workbook with one tab', async () => {
  const realFetch = globalThis.fetch;
  process.env.DA_TOKEN = 'test-token';
  const report = async (daSheet) => {
    const { dir, config } = project();
    globalThis.fetch = stub(site({ daSheet }));
    try {
      const lines = [];
      const r = await build({ config, out: path.join(dir, 'out') }, (l) => lines.push(l));
      const md = fs.readFileSync(path.join(r.out, 'report.md'), 'utf8');
      const line = md.split('\n').find((l) => /^- (\*\*)?(DA\b|DA's|Couldn't read DA's)/.test(l));
      assert.ok(line && lines.join('\n').includes(line), 'the console summary has the same line');
      return md;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  try {
    const unreadable = await report({ status: 403 });
    assert.match(unreadable, /\*\*Couldn't read DA's \/redirects\.json\*\* \(HTTP 403\)/);
    assert.doesNotMatch(unreadable, /has the same rows as live/);
    assert.match(await report({ status: 404 }), /- DA has no \/redirects\.json yet/);
    const workbook = {
      body: {
        ':names': ['data'], ':type': 'multi-sheet', data: { total: 2, data: [{ Source: '/Forced_Page.html', Destination: '/forced' }, { Source: '/gone', Destination: `${LEGACY}/gone` }] },
      },
    };
    assert.match(await report(workbook), /- DA's \/redirects\.json has the same rows as live\./);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.DA_TOKEN;
  }
});

test('parseArgs collects a repeated option', () => {
  assert.deepEqual(parseArgs(['x', '--list', 'a.csv', '--list=b.csv', '--no-da']), { opts: { list: ['a.csv', 'b.csv'], 'no-da': true }, pos: ['x'] });
});

test('build: exact paths, renamed URLs and the cutover', async () => {
  const { dir, config } = project();
  const realFetch = globalThis.fetch;
  const fetchStub = stub(site());
  globalThis.fetch = fetchStub;
  process.env.DA_TOKEN = 'test-token';
  try {
    const r = await build({ config, out: path.join(dir, 'out') }, () => {});
    const rows = Object.fromEntries(r.rows.map((x) => [x.Source, x.Destination]));
    assert.deepEqual(rows, {
      '/About_Us.html': '/about-us', // renamed, page in DA
      '/Careers_Page.html': '/careers', // renamed, page in DA
      '/Forced_Page.html': '/forced', // forced
      '/Old_Page.html': `${LEGACY}/Old_Page.html`, // renamed, page not in DA, linked here: the legacy page
      '/Products/': '/products/', // written the legacy way: the folder page /products/
      '/about-us/': '/about-us', // a trailing slash on a page
      '/careers-old': '/careers', // renamed (a page path, but no page there)
      '/contact': `${LEGACY}/contact`, // not migrated: the legacy page
      '/team.html': '/team', // .html on a page path
    });
    // a forced /x.html row neither drops nor comes back as new
    assert.ok(!r.dropped.some((d) => d.p.startsWith('/Forced')), 'no phantom drop');
    assert.ok(!r.added.some((a) => a.Source === '/Forced_Page.html'), 'no phantom new row');
    assert.deepEqual(r.dropped.map((d) => [d.p, d.published]), [['/gone', false]]);
    assert.deepEqual(r.renamed.waiting.map((x) => x.p), ['/Waiting_Page.html']);
    assert.deepEqual(r.renamed.conflict.map((x) => x.p), ['/conflict-page']);
    assert.deepEqual(r.renamed.legacy.map((x) => x.p), ['/Old_Page.html']);
    assert.deepEqual(r.legacyWritten.map((x) => x.p).sort(), ['/Products/', '/about-us/', '/team.html']);
    assert.deepEqual(r.legacyOurs.map((x) => [x.p, x.ours]).sort(), [['/Careers_Page.html', '/careers'], ['/about-us', '/about-us']]);
    assert.deepEqual(r.atCutover.map((x) => x.Source).sort(), ['/Old_Page.html', '/contact']);
    assert.equal(r.destPublished.get('/Products/'), false, 'the folder page /products/ is not published');
    assert.ok(String(r.destPublished.get('/About_Us.html')).startsWith('2026-11-30'));

    // the folder page's links were read from /news/index.plain.html
    assert.ok(fetchStub.calls.includes(`GET ${LIVE}/news/index.plain.html`));
    assert.ok(!fetchStub.calls.some((c) => c.includes('/news.plain.html')));

    const report = fs.readFileSync(path.join(r.out, 'report.md'), 'utf8');
    assert.match(report, /Renamed legacy URLs \(.*renamed\.json, 6\): 3 go to our page, 1 to the legacy page .* 1 wait for their page, 1 conflict with a page/);
    assert.match(report, /\*\*2 rows point at an origin that serves this site after cutover\*\*/);
    assert.match(report, /- new: \/Products\/ -> \/products\/ \(\*\*the page isn't published: publish it with the sheet\*\*\)/);
    assert.match(report, /\| \/gone \| https:\/\/www\.acme\.example\/gone \| has a DA document \| \*\*NO/);
    assert.match(report, /- \/old-stuff: the legacy page returns 404: fix the link/);
    const sheet = JSON.parse(fs.readFileSync(path.join(r.out, 'redirects.json'), 'utf8'));
    assert.equal(sheet.total, 9);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.DA_TOKEN;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
