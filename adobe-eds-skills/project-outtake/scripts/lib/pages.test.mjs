// node --test adobe-eds-skills/project-outtake/scripts/lib/pages.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { whoFrom } from '../../../shared/eds/log.mjs';
import {
  cssClassesOf, forJson, list, pickPages, scanPage, scanSummary, sitemapNotPages, submitFromSheet, summarize, templatesFact, templatesOf, toClassName,
} from './pages.mjs';

test('pickPages: the home page, then each largest section\'s landing page, else its first live page', () => {
  const docsSite = ['/', '/docs/', '/docs/setup', '/developer/tutorial', '/developer/block-collection', '/blog/one'];
  assert.deepEqual(pickPages(docsSite, [['/docs', 168], ['/developer', 73], ['/blog', 19]], 3), ['/', '/docs/', '/developer/tutorial']);
  assert.deepEqual(pickPages(['/', '/plans', '/plans/a'], [['/plans', 2]], 2), ['/', '/plans'], 'a landing page without the slash');
  assert.deepEqual(pickPages(['/', '/about/us'], [['/', 5], ['/about', 1]], 2), ['/', '/about/us'], 'top-level pages (/) aren\'t a section to measure');
  assert.deepEqual(pickPages(['/'], [['/drafts', 9]], 2), ['/'], 'nothing live in a section: nothing picked');
  assert.deepEqual(pickPages(docsSite, [['/docs', 168]], 1), ['/']);
});

const LIVE = 'https://main--www--acme.aem.live';
const CONTACT = `<html><head><title>Contact</title></head><body><header></header><main>
<div><p>Write to us.</p><div class="form-minimal-light"><div><div><a href="/contact-form-fields.json">fields</a></div></div>
<div><div><a href="https://www.legacy.example/bin/mailer">https://www.legacy.example/bin/mailer</a></div></div></div>
<div class="section-metadata"><div><div>Style</div><div>light</div></div></div></div>
<div><div class="cards"><div><div><a href="https://www.legacy.example/content/dam/plan.pdf">Plan</a> <a href="/files/terms.PDF?v=2">Terms</a></div></div></div>
<div class="callout"><div><div><a href="#top">Top</a> <a href="mailto:x@acme.example">Mail</a></div></div></div></div>
</main><footer></footer></body></html>`;

const OURS = { t: Date.UTC(2026, 9, 1), user: 'me@delivery.example' };
const THEIRS = { t: Date.UTC(2026, 10, 20), user: 'author@client.example' };
const CANDIDATES = [
  {
    path: '/', kind: 'page', inLog: true, inIndex: true, first: OURS, found: 'live',
  },
  {
    path: '/about/us', kind: 'page', inLog: true, inIndex: true, first: OURS, found: 'live',
  },
  {
    path: '/about/news-alert', kind: 'page', inLog: true, inIndex: false, first: OURS, found: 'live',
  },
  {
    path: '/docs/guides/', kind: 'page', inLog: true, inIndex: true, first: THEIRS, found: 'live',
  },
  {
    path: '/old/page', kind: 'page', inLog: false, inIndex: true, first: null, found: 'live',
  },
  {
    path: '/moved', kind: 'page', inLog: true, inIndex: true, first: OURS, found: 'redirected', to: '/about/us',
  },
  {
    path: '/nav', kind: 'fragment', inLog: true, inIndex: true, first: OURS, found: 'live',
  },
  {
    path: '/modals/zip', kind: 'fragment', inLog: true, inIndex: true, first: OURS, found: 'live',
  },
];
const who = whoFrom(['@delivery.example']);

test('summarize: live pages by section; fragments and pages the live host doesn\'t serve left out', () => {
  const s = summarize(CANDIDATES, { logRead: true, who });
  assert.equal(s.live, 5);
  assert.deepEqual(s.sections, [['/about', 2], ['/', 1], ['/docs', 1], ['/old', 1]]);
  assert.deepEqual(s.notServed, ['/moved (redirected to /about/us)']);
  assert.deepEqual(s.indexNotPages, ['/nav', '/modals/zip']);
});

test('summarize: with the log, live pages missing from the index, those published before its history, and those others published first', () => {
  const s = summarize(CANDIDATES, { logRead: true, who });
  assert.deepEqual(s.unindexed, ['/about/news-alert']);
  assert.equal(s.beforeLog, 1);
  assert.deepEqual(s.byOthers, ['/docs/guides/']);
});

test('summarize: without the log those are unknown, and without a team list so is who', () => {
  const s = summarize(CANDIDATES.map((x) => ({ ...x, inLog: false, first: null })), { logRead: false });
  assert.equal(s.unindexed, null);
  assert.equal(s.beforeLog, null);
  assert.equal(s.byOthers, null);
  assert.equal(summarize(CANDIDATES, { logRead: true, who: null }).byOthers, null);
});

test('sitemapNotPages: the fragments and modal pages a sitemap lists', () => {
  const xml = '<urlset><url><loc>https://main--www--acme.aem.live/</loc></url><url><loc>https://main--www--acme.aem.live/nav</loc></url>'
    + '<url><loc>https://main--www--acme.aem.live/providers/fragments/sidenav/claims</loc></url><url><loc>https://main--www--acme.aem.live/modals/zip</loc></url>'
    + '<url><loc>https://main--www--acme.aem.live/about/us</loc></url></urlset>';
  assert.deepEqual(sitemapNotPages(xml), ['/nav', '/providers/fragments/sidenav/claims', '/modals/zip']);
});

test('forJson: who and the domain, never the sign-in address', () => {
  const x = forJson(CANDIDATES[3], who);
  assert.deepEqual(x.first, { at: '2026-11-20T00:00:00.000Z', who: 'others', domain: 'client.example' });
  assert.equal(JSON.stringify(x).includes('author@'), false);
  assert.deepEqual(forJson(CANDIDATES[5], who).to, '/about/us');
});

test('summarize: templates in use from each live page\'s head, and pages with no title or description', () => {
  const head = (title, description, template) => ({ title, description, template });
  const s = summarize([
    { path: '/', kind: 'page', found: 'live', head: head('Home', 'Welcome', 'Home') },
    { path: '/docs/a', kind: 'page', found: 'live', head: head('A', '', 'Guides, wide') },
    { path: '/docs/b', kind: 'page', found: 'live', head: head('', 'B', 'guides') },
    { path: '/about/leader', kind: 'page', found: 'live', head: head(null, null, null) },
    { path: '/gone', kind: 'page', found: 'not found' },
    { path: '/nav', kind: 'fragment', found: 'live', head: head(null, null, 'nav') },
  ]);
  assert.equal(s.headsRead, 4);
  assert.deepEqual(s.templates, [['guides', 2], ['home', 1], ['wide', 1]]);
  assert.deepEqual(s.noTitle, ['/docs/b', '/about/leader']);
  assert.deepEqual(s.noDescription, ['/docs/a', '/about/leader']);
});

test('templatesOf and toClassName: the classes aem.js makes from the Template metadata', () => {
  assert.deepEqual(templatesOf('Guides, Wide Layout'), ['guides', 'wide-layout']);
  assert.deepEqual(templatesOf(''), []);
  assert.equal(toClassName('  No Header!  '), 'no-header');
});

test('templatesFact: where each template in use is styled, those with no style, those no page uses', () => {
  const f = templatesFact({
    inUse: [['guides', 168], ['home', 1], ['provider', 40], ['campaign', 2]],
    files: ['provider', 'old-landing'],
    dirs: ['home'],
    cssClasses: cssClassesOf('body.guides-template main { x: 1 } /* .campaign isn\'t styled */ .appear{}'),
  });
  assert.deepEqual(f.inUse, [
    { name: 'guides', pages: 168, styled: 'CSS classes' },
    { name: 'home', pages: 1, styled: 'templates/' },
    { name: 'provider', pages: 40, styled: 'styles/templates' },
    { name: 'campaign', pages: 2, styled: null },
  ]);
  assert.deepEqual(f.unstyled, ['campaign']);
  assert.deepEqual(f.unused, ['old-landing']);
});

test('scanPage: a live page\'s blocks, its form (fields sheet and where it posts), the files it links', () => {
  assert.deepEqual(scanPage(CONTACT, `${LIVE}/contact`), {
    blocks: ['form-minimal-light', 'cards', 'callout'],
    forms: [{ block: 'form-minimal-light', sheet: `${LIVE}/contact-form-fields.json`, endpoints: ['https://www.legacy.example/bin/mailer'] }],
    files: ['https://www.legacy.example/content/dam/plan.pdf', `${LIVE}/files/terms.PDF?v=2`],
  });
  assert.deepEqual(scanPage('<div><div class="forms-library"><div><div><a href="/forms/a.pdf">A</a></div></div></div></div>', `${LIVE}/forms`).forms, [], 'no fields sheet: not a form');
});

test('submitFromSheet: the URL in a form sheet\'s submit row', () => {
  const sheet = (rows) => ({ data: rows });
  assert.equal(submitFromSheet(sheet([{ Name: 'email', Type: 'email' }, { Name: 'send', Type: 'submit', Action: 'https://forms.acme.example/submit' }]), `${LIVE}/form.json`), 'https://forms.acme.example/submit');
  assert.equal(submitFromSheet(sheet([{ Type: 'submit', Action: '/api/contact' }]), `${LIVE}/form.json`), `${LIVE}/api/contact`);
  assert.equal(submitFromSheet(sheet([{ Type: 'submit', Label: 'Send' }]), `${LIVE}/form.json`), null, 'a submit row without an address');
  assert.equal(submitFromSheet({}, `${LIVE}/form.json`), null);
});

test('scanSummary: blocks in use and those with no code, each form once with its pages, files by host', () => {
  const a = { path: '/contact', ...scanPage(CONTACT, `${LIVE}/contact`) };
  const b = { path: '/contact/thanks', ...scanPage(CONTACT, `${LIVE}/contact/thanks`) };
  const s = scanSummary([a, b], { blocksInCode: new Set(['form-minimal-light', 'cards']), liveOrigin: LIVE });
  assert.deepEqual(s.blocks, [['callout', 2], ['cards', 2], ['form-minimal-light', 2]]);
  assert.deepEqual(s.noCode, [{ name: 'callout', pages: 2, paths: ['/contact', '/contact/thanks'] }]);
  assert.equal(s.forms.length, 1);
  assert.deepEqual(s.forms[0].pages, ['/contact', '/contact/thanks']);
  assert.deepEqual(s.files, [{ host: 'main--www--acme.aem.live', files: 1, ours: true }, { host: 'www.legacy.example', files: 1, ours: false }]);
});

test('list: the first ones, and how many more', () => {
  assert.equal(list(['a', 'b', 'c'], 2), 'a, b, and 1 more');
  assert.equal(list(['a']), 'a');
});
