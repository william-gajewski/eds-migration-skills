// node --test adobe-eds-skills/source-parity/scripts/seo.test.mjs
// Two small sites on 127.0.0.1 stand in for ours and the legacy one: nothing leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import {
  clean, compare, decodeEntities, readHead, robotsFlags,
} from './lib/head.mjs';
import { seo } from './seo.mjs';

test('decodeEntities and clean', () => {
  assert.equal(decodeEntities('Tom &amp; Jerry &#x26; co &#38; &eacute;t&eacute; &hellip; &bogus;'), `Tom & Jerry & co & ${String.fromCharCode(233)}t${String.fromCharCode(233)} ${String.fromCharCode(8230)} &bogus;`);
  assert.equal(clean('  <b>Hello</b>\n  &nbsp;world  '), 'Hello world');
});

test('readHead reads the head, the H1s and JSON-LD', () => {
  const h = readHead(`<!DOCTYPE html><html lang="de"><head>
    <title> Caf&eacute; | Acme </title>
    <meta content="A &quot;quoted&quot; description > with a bracket" name="description">
    <meta name="robots" content="noindex"><meta name="ROBOTS" content="nofollow">
    <meta property="og:image" content="/img/a.jpg?w=1&#x26;h=2">
    <link rel="alternate" hreflang="EN" href="/en/"><link rel="canonical" href="https://x.example/de/">
    <!-- <meta name="description" content="commented out"> -->
    <script type="application/ld+json">{"@type":["WebPage","Thing"],"@graph":[{"@type":"Person"}]}</script>
    <script type="application/ld+json">{ not json }</script>
    <script>var s = '<meta name="description" content="in a script">';</script>
  </head><body><svg><title>icon</title></svg><h1>One</h1><h1> Two </h1>
    <p>Short one.</p><p>This paragraph has ten words in it, which is quite enough.</p></body></html>`);
  assert.equal(h.title, `Caf${String.fromCharCode(233)} | Acme`);
  assert.equal(h.description, 'A "quoted" description > with a bracket');
  assert.equal(h.robots, 'noindex, nofollow');
  assert.equal(h.og.image, '/img/a.jpg?w=1&h=2');
  assert.deepEqual(h.hreflang, { en: '/en/' });
  assert.equal(h.canonical, 'https://x.example/de/');
  assert.deepEqual(h.jsonld, { types: ['Person', 'Thing', 'WebPage'], invalid: 1 });
  assert.deepEqual(h.h1, ['One', 'Two']);
  assert.equal(h.lang, 'de');
  assert.equal(h.firstParagraph, 'This paragraph has ten words in it, which is quite enough.');
});

test('robots: the platform hosts\' header is not counted', () => {
  assert.deepEqual(robotsFlags('index, follow', 'noindex, nofollow'), { noindex: true, nofollow: true });
  assert.deepEqual(robotsFlags('none', ''), { noindex: true, nofollow: true });
  const head = readHead('<head><title>x</title></head>');
  const ours = { url: 'https://main--www--acme.aem.live/x', head, xRobots: 'noindex, nofollow' };
  const src = { url: 'https://www.acme.example/x', head, xRobots: '' };
  assert.equal(compare(ours, src).robots.verdict, 'same');
  assert.equal(compare({ ...ours, url: 'https://www.acme.example/x' }, src).robots.note, 'now noindex');
});

// ---- two sites ----

const page = ({
  title, description, canonical, robots, og = {}, twitter, jsonld, h1, p, lang, hreflang = {},
}) => `<!DOCTYPE html><html${lang ? ` lang="${lang}"` : ''}><head>
${title ? `<title>${title}</title>` : ''}
${canonical ? `<link rel="canonical" href="${canonical}">` : ''}
${description ? `<meta name="description" content="${description}">` : ''}
${robots ? `<meta name="robots" content="${robots}">` : ''}
${Object.entries(og).map(([k, v]) => `<meta property="og:${k}" content="${v}">`).join('\n')}
${twitter ? `<meta name="twitter:card" content="${twitter}">` : ''}
${Object.entries(hreflang).map(([l, h]) => `<link rel="alternate" hreflang="${l}" href="${h}">`).join('\n')}
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>` : ''}
<script src="/scripts/aem.js" type="module"></script>
</head><body><header></header><main><div>${h1 ? `<h1>${h1}</h1>` : ''}${p ? `<p>${p}</p>` : ''}</div></main></body></html>`;

let oursServer;
let legacyServer;
let OURS;
let LEGACY;
let dir;

function serve(routes) {
  const server = http.createServer((req, res) => {
    const r = routes(decodeURI(req.url.split('?')[0]));
    if (!r) { res.writeHead(404, { 'content-type': 'text/html' }); res.end('<h1>Not found</h1>'); return; }
    res.writeHead(r.status || 200, { 'content-type': r.type || 'text/html; charset=utf-8', ...(r.headers || {}) });
    res.end(req.method === 'HEAD' ? undefined : r.body);
  });
  return new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server)); });
}

before(async () => {
  const intro = 'We make widgets for everyone and have done so for fifty years now.';
  oursServer = await serve((p) => ({
    '/about-us': () => ({
      body: page({
        title: 'About us', description: intro, canonical: `${OURS}/about-us`, og: { title: 'About us', description: intro, image: `${OURS}/media_1.png?width=1200&#x26;format=pjpg` }, twitter: 'summary_large_image', h1: 'About us', p: intro,
      }),
    }),
    '/contact': () => ({ body: page({ title: 'Contact', canonical: `${OURS}/contact`, robots: 'noindex', h1: 'Contact', p: 'Write to us.' }) }),
    '/broken-image': () => ({ body: page({ title: 'Broken', canonical: `${OURS}/broken-image`, og: { image: `${OURS}/missing.png` }, h1: 'Broken' }) }),
    '/legacy-missing': () => ({ body: page({ title: 'New', canonical: `${OURS}/legacy-missing`, h1: 'New' }) }),
    '/moved': () => ({ status: 301, headers: { location: '/about-us' }, body: '' }),
    '/media_1.png': () => ({ type: 'image/png', body: 'png' }),
  }[p] || (() => null))());
  legacyServer = await serve((p) => ({
    '/About_Us.html': () => ({
      body: page({
        title: 'About us | Acme', description: 'Acme has made widgets since 1975.', canonical: `${LEGACY}/About_Us.html`, og: { title: 'About us', image: '/img/about.jpg' }, twitter: 'summary', h1: 'About us', p: 'Short.', lang: 'en', hreflang: { de: `${LEGACY}/de/About_Us.html` }, jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'Organization' }, { '@type': 'BreadcrumbList' }] },
      }),
    }),
    '/contact': () => ({ body: page({ title: 'Contact | Acme', description: 'Reach us.', h1: 'Contact', lang: 'en' }) }),
    '/broken-image': () => ({ body: page({ title: 'Broken | Acme', og: { image: '/img/b.jpg' }, h1: 'Broken' }) }),
    '/gone': () => ({ body: page({ title: 'Gone' }) }),
  }[p] || (() => null))());
  OURS = `http://127.0.0.1:${oursServer.address().port}`;
  LEGACY = `http://127.0.0.1:${legacyServer.address().port}`;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-'));
  const renamed = path.join(dir, 'renamed.json');
  fs.writeFileSync(renamed, JSON.stringify({ rows: [{ source: '/About_Us.html', destination: '/about-us', legacy: `${LEGACY}/About_Us.html`, from: 'rule' }] }));
  fs.writeFileSync(path.join(dir, 'redirects.config.json'), JSON.stringify({ org: 'acme', site: 'www', sources: [{ prefix: '', origin: LEGACY }], renamed }));
});

after(() => {
  oursServer.close();
  legacyServer.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('seo: many pages, mapped through the redirects config', async () => {
  const out = path.join(dir, 'out');
  const r = await seo({
    ours: OURS, paths: 'about-us,contact,gone,broken-image,legacy-missing', map: path.join(dir, 'redirects.config.json'), out,
  }, () => {});
  const by = Object.fromEntries(r.results.map((x) => [new URL(x.ours).pathname, x]));
  assert.equal(by['/about-us'].source, `${LEGACY}/About_Us.html`);
  const a = by['/about-us'].signals;
  assert.equal(a.title.verdict, 'differs');
  assert.equal(a.title.suffix, ' | Acme');
  assert.equal(a.description.verdict, 'differs');
  assert.equal(a.description.generated, true);
  assert.equal(a.canonical.verdict, 'same', 'the legacy canonical maps to our page through renamed.json');
  assert.equal(a.robots.verdict, 'same');
  assert.deepEqual([a.hreflang.verdict, a.hreflang.note], ['missing', 'none in the head: de']);
  assert.equal(a['og:title'].verdict, 'same');
  assert.equal(a['og:description'].verdict, 'extra');
  assert.equal(a['og:image'].verdict, 'same');
  assert.equal(a['twitter:card'].verdict, 'differs');
  assert.deepEqual([a['json-ld'].verdict, a['json-ld'].note], ['missing', 'missing: BreadcrumbList Organization']);
  assert.equal(a.h1.verdict, 'same');

  const c = by['/contact'].signals;
  assert.equal(c.description.verdict, 'missing');
  assert.equal(c.canonical.verdict, 'extra');
  assert.deepEqual([c.robots.verdict, c.robots.note], ['differs', 'now noindex']);
  assert.deepEqual([by['/broken-image'].signals['og:image'].verdict, by['/broken-image'].signals['og:image'].note], ['broken', 'our image answers 404']);
  assert.equal(by['/gone'].problem, 'ours answers 404');
  assert.equal(by['/legacy-missing'].problem, 'the source answers 404');

  const report = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
  assert.match(report, /\| Title \| 0 \| 3 \| 0 \| 0 \| 0 \| 0 \|/);
  assert.match(report, /3 titles lack the suffix " \| Acme"/);
  assert.match(report, /- \/contact: now noindex/);
  assert.match(report, /- \/gone: ours answers 404/);
  assert.match(report, /1 pages have no description in their metadata/);
  const csv = fs.readFileSync(path.join(out, 'pages.csv'), 'utf8').trim().split('\n');
  assert.equal(csv[0], 'ours,source,signal,verdict,ours_value,source_value,note');
  assert.ok(csv.some((l) => l.includes(',robots,differs,') && l.endsWith(',now noindex')));
  const json = JSON.parse(fs.readFileSync(path.join(out, 'report.json'), 'utf8'));
  assert.equal(json.pages.length, 5);
  assert.equal(json.mode, 'raw');
});

test('seo: pairs from a file, with redirects followed and recorded', async () => {
  const pairs = path.join(dir, 'pairs.csv');
  fs.writeFileSync(pairs, 'Source,Destination\n/About_Us.html,/moved\n');
  const r = await seo({
    pairs, ours: OURS, source: LEGACY, map: path.join(dir, 'redirects.config.json'), out: path.join(dir, 'out2'),
  }, () => {});
  assert.equal(r.results.length, 1);
  assert.deepEqual(r.results[0].oursRedirects, [`301 ${OURS}/moved`]);
  assert.equal(new URL(r.results[0].oursFinal).pathname, '/about-us');
  assert.equal(r.results[0].signals.canonical.verdict, 'same');
});

test('seo: a path Git Bash rewrote is refused with the fix', async () => {
  await assert.rejects(seo({ ours: OURS, source: LEGACY, paths: 'C:/Program Files/Git/about-us' }, () => {}), /Git Bash rewrote/);
});
