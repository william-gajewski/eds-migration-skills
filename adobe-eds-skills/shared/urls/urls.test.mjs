// node --test adobe-eds-skills/shared/urls/urls.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  docFile, docPath, edsPath, extractUrls, isPagePath, isPageUrl, legacyUrlFor, ourPathFor, pick,
  readRenamed, readRows, renamedIndex, servedPath, sortSources, SOURCE_COLUMNS, DESTINATION_COLUMNS,
  unmangle, kindOf, sectionOf,
} from './urls.mjs';

test('sectionOf: the first folder; a top-level page is in /', () => {
  assert.equal(sectionOf('/about/us'), '/about');
  assert.equal(sectionOf('/about/'), '/about');
  assert.equal(sectionOf('/about'), '/');
  assert.equal(sectionOf('/'), '/');
  assert.equal(sectionOf('/providers/news/2026/x'), '/providers');
});

test('kindOf: pages, fragments (nav, footer, /fragments/, /modals/), sheets, files, drafts, the library', () => {
  const kinds = {
    '/': 'page',
    '/about/us': 'page',
    '/docs/guides/': 'page',
    '/nav': 'fragment',
    '/member/fragments/bcbs/footer': 'fragment',
    '/providers/fragments/sidenav/claims': 'fragment',
    '/modals/zip-county': 'fragment',
    '/shop/modals/terms': 'fragment',
    '/redirects.json': 'sheet',
    '/docs/form.PDF': 'file',
    '/drafts/new-home': 'draft',
    '/docs/library/blocks': 'library',
    '/tools/sidekick/config': 'library',
    '/navigation': 'page',
  };
  Object.entries(kinds).forEach(([p, k]) => assert.equal(kindOf(p), k, p));
});

test('unmangle undoes the Windows path Git Bash makes of a /path argument, and nothing else', () => {
  const said = console.error;
  const notes = [];
  console.error = (m) => notes.push(m);
  try {
    assert.equal(unmangle('C:/Program Files/Git/about/us'), '/about/us');
    assert.equal(unmangle('D:\\tools\\Git\\nav'), '/nav');
    assert.equal(unmangle('/about'), '/about');
    assert.equal(unmangle('about/us'), 'about/us');
    assert.equal(unmangle('https://www.acme.example/x'), 'https://www.acme.example/x');
    assert.ok(notes.length <= 1, 'says how to avoid it once at most');
  } finally { console.error = said; }
});

test('docPath follows the import naming rule', () => {
  assert.equal(docPath('/About_Us.html'), '/about-us');
  assert.equal(docPath('/about-us.html'), '/about-us');
  assert.equal(docPath('/News/'), '/news/index');
  assert.equal(docPath('/'), '/index');
  assert.equal(docPath('/news/index.html'), '/news/index');
  assert.equal(docPath('/a/b%20c.html'), '/a/b-c');
  assert.equal(docPath('/a/b c.HTML'), '/a/b-c');
  assert.equal(docPath('/leaders/john-smith-'), '/leaders/john-smith');
  assert.equal(docPath('/Caf%C3%A9/Cr%C3%A8me.html'), '/cafe/creme');
  assert.equal(docPath('/a__b///c'), '/a-b/c');
  assert.equal(docPath('/page.php'), '/page-php'); // only .html goes; the rule turns the dot into a hyphen
  assert.equal(docPath('/x.html?id=2#top'), '/x');
  assert.equal(docPath('/___.html'), null);
});

test('servedPath and edsPath give where a page is served', () => {
  assert.equal(servedPath('/news/index'), '/news/');
  assert.equal(servedPath('/index'), '/');
  assert.equal(servedPath('/about-us'), '/about-us');
  assert.equal(edsPath('/News/'), '/news/');
  assert.equal(edsPath('/About_Us.html'), '/about-us');
  assert.equal(edsPath('/index.html'), '/');
});

test('isPagePath tells page paths from legacy ones', () => {
  ['/', '/a', '/a-b', '/a/', '/a/b-c', '/2024/q1-report'].forEach((p) => assert.ok(isPagePath(p), p));
  ['/A', '/a.html', '/a/index', '/index', '/a//b', '/-a', '/a-', '/a_b', '/a b', 'a'].forEach((p) => assert.ok(!isPagePath(p), p));
});

test('docFile names the DA document', () => {
  assert.equal(docFile('/x'), '/x.html');
  assert.equal(docFile('/x/'), '/x/index.html');
  assert.equal(docFile('/'), '/index.html');
});

test('isPageUrl tells pages from files', () => {
  ['/a', '/a/', '/a.html', '/a.htm', '/a.php', '/a.aspx', '/release-1.2'].forEach((p) => assert.ok(isPageUrl(p), p));
  ['/a.pdf', '/b.JPG', '/c.docx', '/d.zip', '/e.svg'].forEach((p) => assert.ok(!isPageUrl(p), p));
});

test('extractUrls reads any text', () => {
  const sitemap = '<urlset><url><loc>https://www.acme.example/About_Us.html</loc></url><url><loc>https://www.acme.example/a?x=1&amp;y=2</loc></url></urlset>';
  assert.deepEqual(extractUrls(sitemap), ['https://www.acme.example/About_Us.html', 'https://www.acme.example/a?x=1&y=2']);
  const json = JSON.stringify({ urls: [{ url: 'https://www.acme.example/x' }, 'https://www.acme.example/y.'] }).replace(/\//g, '\\/');
  assert.deepEqual(extractUrls(json), ['https://www.acme.example/x', 'https://www.acme.example/y']);
});

test('readRows reads CSV, TSV, semicolons, JSON and Markdown tables', () => {
  const want = [{ Source: '/About_Us.html', Destination: '/about-us' }, { Source: '/a,b', Destination: '/a-b' }];
  assert.deepEqual(readRows('Source,Destination\r\n/About_Us.html,/about-us\r\n"/a,b",/a-b\r\n'), want);
  assert.deepEqual(readRows('Source\tDestination\n/About_Us.html\t/about-us\n/a,b\t/a-b\n'), want);
  assert.deepEqual(readRows('Source;Destination\n/About_Us.html;/about-us\n/a,b;/a-b\n'), want);
  assert.deepEqual(readRows(JSON.stringify(want)), want);
  assert.deepEqual(readRows(JSON.stringify({ total: 2, data: want, ':type': 'sheet' })), want);
  assert.deepEqual(readRows(JSON.stringify({ ':names': ['redirects'], redirects: { data: want } })), want);
  assert.deepEqual(readRows(JSON.stringify([['Source', 'Destination'], ['/About_Us.html', '/about-us'], ['/a,b', '/a-b']])), want);
  const md = 'Here are the rows:\n\n| Source | Destination |\n|---|---|\n| /About_Us.html | /about-us |\n| /a,b | /a-b |\n\nDone.';
  assert.deepEqual(readRows(md), want);
  assert.deepEqual(readRows(`${String.fromCharCode(0xfeff)}Source,Destination\n"say ""hi""",/x\n`), [{ Source: 'say "hi"', Destination: '/x' }]);
});

test('pick finds a column by any of its names, in any case', () => {
  const row = { 'Old URL': 'https://www.acme.example/A.html', ' New Path ': '/a' };
  assert.equal(pick(row, SOURCE_COLUMNS), 'https://www.acme.example/A.html');
  assert.equal(pick(row, DESTINATION_COLUMNS), '/a');
  assert.equal(pick({ Source: '  ' }, SOURCE_COLUMNS), undefined);
});

test('ourPathFor and legacyUrlFor map both ways', () => {
  const sources = sortSources([{ prefix: '', origin: 'https://www.acme.example/' }, { prefix: '/partners', origin: 'https://partners.acme.example' }]);
  assert.equal(sources[0].prefix, '/partners');
  const renamed = renamedIndex([
    { source: '/About_Us.html', destination: '/about-us', legacy: 'https://www.acme.example/About_Us.html', from: 'rule' },
    { source: '/about_us.html', destination: '/about-us', legacy: 'https://www.acme.example/about_us.html', from: 'list' },
  ]);
  const map = { sources, renamed };
  assert.deepEqual(ourPathFor('https://www.acme.example/About_Us.html', map), { path: '/about-us', how: 'renamed', key: '/About_Us.html' });
  assert.deepEqual(ourPathFor('https://www.acme.example/contact', map), { path: '/contact', how: 'same', key: '/contact' });
  assert.deepEqual(ourPathFor('https://www.acme.example/Team/Our%20People.html', map), { path: '/team/our-people', how: 'rule', key: '/Team/Our People.html' });
  assert.deepEqual(ourPathFor('https://partners.acme.example/Claims_Form.html', map), { path: '/partners/claims-form', how: 'rule', key: '/partners/Claims_Form.html' });
  assert.deepEqual(ourPathFor('https://partners.acme.example/', map), { path: '/partners/', how: 'same', key: '/partners/' });
  assert.equal(ourPathFor('https://elsewhere.example/x', map), null);

  // a row from the list wins over one from the rule
  assert.deepEqual(legacyUrlFor('/about-us', map), { url: 'https://www.acme.example/about_us.html', how: 'renamed', others: ['https://www.acme.example/About_Us.html'] });
  assert.deepEqual(legacyUrlFor('/contact us', map), { url: 'https://www.acme.example/contact%20us', how: 'same', others: [] });
  assert.deepEqual(legacyUrlFor('/partners/x', map), { url: 'https://partners.acme.example/x', how: 'same', others: [] });
  assert.deepEqual(legacyUrlFor('/partners', map), { url: 'https://partners.acme.example/', how: 'same', others: [] });
});

test('readRenamed checks the rows', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'urls-'));
  const good = path.join(dir, 'good.json');
  fs.writeFileSync(good, JSON.stringify({ rows: [{ source: '/A.html', destination: '/a', legacy: 'https://x.example/A.html' }] }));
  assert.equal(readRenamed(good).length, 1);
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, JSON.stringify({ rows: [{ source: 'A.html', destination: '/a' }] }));
  assert.throws(() => readRenamed(bad), /need "source" and "destination"/);
  fs.rmSync(dir, { recursive: true, force: true });
});
