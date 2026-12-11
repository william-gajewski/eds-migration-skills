// node --test adobe-eds-skills/import-lint/scripts/lib/lint.test.mjs
// The rules without the network: parsing, links, images and the report.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renamedIndex, sortSources } from '../../../shared/urls/urls.mjs';
import {
  classifyImage, classifyLink, editUrl, group, pageOf, parseDocument, reportMarkdown,
} from './lint.mjs';

const ctx = {
  org: 'acme',
  site: 'www',
  docs: new Set(['index.html', 'about.html', 'about/team.html', 'products/index.html', 'products/widget.html']),
  files: new Set(['media/brochure.pdf']),
  sources: sortSources([{ prefix: '', origin: 'https://www.legacy.example' }]),
  renamed: renamedIndex([{ source: '/About_Us.html', destination: '/about', legacy: 'https://www.legacy.example/About_Us.html' }]),
  own: new Set(),
};
const link = (href, file = 'index.html') => classifyLink(href, file, ctx);

test('blocks are the classed divs of a section; the metadata block holds its images', () => {
  const doc = parseDocument(`<body><header></header><main>
    <div><div class="hero dark"><div><div><div class="note">nested</div><picture><source srcset="https://content.da.live/acme/www/.index/a.png 750w, https://content.da.live/acme/www/.index/b.png 1500w"><img src="https://content.da.live/acme/www/.index/a.png"></picture></div></div></div>
    <p><a href="/about">About</a></p></div>
    <div><div class="metadata"><div><div><p>Image</p></div><div><img src="https://content.da.live/acme/www/og.png"></div></div></div></div>
  </main><footer></footer></body>`);
  assert.deepEqual(doc.blocks, ['hero', 'metadata']);
  assert.deepEqual(doc.links, [{ href: '/about', block: null }]);
  assert.deepEqual(doc.images.map((i) => [i.src.split('/').pop(), i.slot, i.alt, i.block]), [
    ['a.png', 'source', true, 'hero'], ['b.png', 'source', true, 'hero'], ['a.png', 'img', false, 'hero'], ['og.png', 'img', false, 'metadata'],
  ]);
  assert.deepEqual(parseDocument('<div><div class="cards"></div></div>').blocks, ['cards'], 'no <main>: top-level divs are sections');
});

test('links to our pages: fine, written as a full URL, or written the legacy way', () => {
  assert.equal(link('/about'), null);
  assert.equal(link('team', 'about/index.html'), null, 'relative to the folder page /about/: /about/team exists');
  assert.equal(link('gone', 'about/index.html').target, '/about/gone');
  assert.equal(link('gone', 'about.html').target, '/gone', 'relative to the leaf page /about');
  assert.deepEqual(link('about.html'), { type: 'link-legacy-style', value: 'about.html', fix: '/about' });
  assert.deepEqual(link('/About'), { type: 'link-legacy-style', value: '/About', fix: '/about' });
  assert.equal(link('/about/').fix, '/about');
  assert.equal(link('/products').fix, '/products/');
  assert.deepEqual(link('https://www.legacy.example/about'), { type: 'link-relative', value: 'https://www.legacy.example/about', fix: '/about' });
  assert.equal(link('https://www.legacy.example/About_Us.html').fix, '/about', 'a renamed URL');
  assert.equal(link('https://main--www--acme.aem.page/products/widget?x=1#top').fix, '/products/widget?x=1#top');
  assert.equal(link('https://feature--www--acme.aem.live/about').type, 'link-relative', 'any branch');
  assert.equal(link('https://content.da.live/acme/www/about').fix, '/about');
});

test('links to pages and files that aren\'t in DA, and links that aren\'t ours', () => {
  assert.deepEqual(link('https://www.legacy.example/missing.html'), {
    type: 'not-in-da', value: 'https://www.legacy.example/missing.html', target: '/missing', legacy: true,
  });
  assert.deepEqual(link('/nothing-here'), { type: 'not-in-da', value: '/nothing-here', target: '/nothing-here' });
  assert.equal(link('/media/brochure.pdf'), null);
  assert.deepEqual(link('/media/missing.pdf'), { type: 'file-missing', value: '/media/missing.pdf', target: '/media/missing.pdf' });
  assert.equal(link('/search-index.json'), null, 'an index the site builds on publishing');
  assert.equal(link('https://www.legacy.example/files/a.pdf').type, 'legacy-asset');
  ['https://www.youtube.com/watch?v=1', 'https://content.da.live/other/site/x', 'mailto:a@b.example', 'tel:5550100', '#top', '']
    .forEach((h) => assert.equal(link(h), null, h));
});

test('a redirect row covers a missing page only at the exact path delivery would request', () => {
  const r = { ...ctx, redirects: new Set(['/gone', '/old/Page.html', '/files/a.pdf', '/legacy-only']) };
  const at = (href, file = 'index.html') => classifyLink(href, file, r);
  assert.deepEqual(at('/gone'), { type: 'redirected', value: '/gone', target: '/gone' });
  assert.deepEqual(at('/gone/')?.type, 'not-in-da', 'a row for /gone doesn\'t catch /gone/');
  assert.equal(at('/gone.html').type, 'not-in-da', 'nor /gone.html');
  assert.equal(at('/old/Page.html').type, 'redirected', 'written the legacy way, with its own row');
  assert.equal(at('/files/a.pdf').type, 'redirected');
  assert.equal(at('https://www.legacy.example/legacy-only').type, 'redirected', 'a legacy URL counts by its path here');
  assert.equal(at('/products/Widget').type, 'link-legacy-style', 'a page that exists is still a link to fix');
});

test('images: what preview can\'t fetch, what\'s on the legacy site, and what to try', () => {
  const img = (src) => classifyImage(src, ctx);
  assert.equal(img('').verdict, 'breaks');
  assert.match(img('./x.png').why, /no host/);
  assert.match(img('/media-da/x.png').why, /no host/);
  assert.equal(img('data:image/png;base64,AAAA'), null);
  assert.deepEqual(img('https://content.da.live/acme/www/.index/a%20b.png'), {
    verdict: 'fetch', url: 'https://content.da.live/acme/www/.index/a%20b.png', da: '.index/a b.png',
  });
  assert.match(img('https://content.da.live/other/site/a.png').why, /another Document Authoring site/);
  assert.equal(img('https://main--www--acme.aem.page/products/media_1a2b3c4d5e.png?width=750'), null);
  assert.equal(img('https://main--www--acme.aem.page/img/x.png').verdict, 'fetch');
  assert.equal(img('https://www.legacy.example/img/x.png').verdict, 'legacy');
  assert.equal(img('//cdn.example/x.png').verdict, 'fetch');
});

test('the report groups findings by fix, caps each line at five pages, and links to the DA editor', () => {
  assert.equal(editUrl('acme', 'www', 'products/index.html'), 'https://da.live/edit#/acme/www/products/index');
  assert.equal(pageOf('products/index.html'), '/products/');
  assert.equal(pageOf('index.html'), '/');
  const pages = ['a.html', 'b.html', 'c.html', 'd.html', 'e.html', 'f.html', 'g.html'];
  const findings = [
    ...pages.map((page) => ({ type: 'not-in-da', page, value: '/gone', target: '/gone' })),
    { type: 'not-in-da', page: 'a.html', value: '/gone', target: '/gone' },
    { type: 'not-in-da', page: 'a.html', value: 'https://www.legacy.example/x.shtml', target: '/x-shtml', legacy: true },
    { type: 'not-in-da', page: 'b.html', value: '/docs/brochure-pdf', target: '/docs/brochure-pdf' },
    { type: 'alt-missing', page: 'a.html', value: 'a.html', count: 3 },
    { type: 'image-breaks', page: 'b.html', value: '/x.png', why: 'a path with no host, which preview can\'t fetch' },
  ];
  const g = group(findings);
  assert.equal(g.get('not-in-da')[0].pages.length, 7);
  assert.equal(g.get('not-in-da')[0].count, 8);
  const md = reportMarkdown({
    org: 'acme', site: 'www', scope: 'the whole site', checked: 9, withFindings: 7, generated: '2026-12-09T00:00:00Z', notes: ['A note.'], findings, blocksUsed: new Map([['hero', 2]]),
  });
  assert.match(md, /^---\ntitle: "Import check: acme\/www"[\s\S]*brand: none\n---/);
  assert.match(md, /`\/gone`, linked 8 times from 7 pages: \[\/a\]\(https:\/\/da\.live\/edit#\/acme\/www\/a\), .* and 2 more\./);
  assert.match(md, /`https:\/\/www\.legacy\.example\/x\.shtml`, on the legacy site, linked 1 time/);
  assert.match(md, /brochure-pdf`.*It looks like a file link the import renamed as a page/);
  assert.match(md, /\| Linked pages that aren't in DA \| 3 \| 7 \|/);
  assert.match(md, /- \[\/a\]\(https:\/\/da\.live\/edit#\/acme\/www\/a\): links to pages not in DA \(3\), images without alt text \(3\)/);
  assert.doesNotMatch(md, /\.html\)/, 'no editor link ends in .html');
  const local = reportMarkdown({
    from: 'C:\\work\\"import"', scope: 'the whole site', checked: 1, withFindings: 0, generated: '2026-12-10', notes: [], findings: [],
  });
  const title = local.split('\n').find((l) => l.startsWith('title: '));
  assert.equal(JSON.parse(title.slice('title: '.length)), 'Import check: C:\\work\\"import"', 'a folder\'s backslashes and quotes stay inside the front matter\'s string');
});
