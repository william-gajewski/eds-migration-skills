// node --test adobe-eds-skills/review-rounds/scripts/items.test.mjs
// The site is answered by a stand-in for fetch: nothing leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { annotate } from './items.mjs';
import { listRounds, startRound } from './round.mjs';
import { blocksOf, itemKey, locate } from './lib/rounds.mjs';
import {
  inProject, project, quiet, standIn,
} from './lib/testing.mjs';

const PREVIEW = 'https://main--www--acme.aem.page';

const plain = {
  '/about-us': '<div><div class="hero"><div><div><picture><img src="a.jpg" alt=""></picture><h1>Our story</h1></div></div></div></div>'
    + '<div><h2>Values</h2><p>We care.</p><div class="columns two"><div><div>Left</div><div>Right</div></div></div><div class="section-metadata"><div><div>style</div><div>dark</div></div></div></div>',
  '/contact': '<div><h1>Contact</h1><p>Call 555-0100.</p></div>',
  '/pricing': '<div><div class="tabs"><div><div>Monthly</div></div></div></div>',
};

test('blocksOf and locate read a page\'s blocks and sections', () => {
  const { blocks } = blocksOf(plain['/about-us']);
  assert.deepEqual(blocks.map((b) => [b.name, b.variants, b.section]), [['hero', [], 1], ['columns', ['two'], 2]]);
  assert.deepEqual(locate(plain['/about-us'], 'our STORY'), { block: 'hero', section: 1 });
  assert.deepEqual(locate(plain['/about-us'], 'We care'), { block: null, section: 2 });
  assert.equal(locate(plain['/about-us'], 'nowhere'), null);
});

test('round.mjs starts rounds in order and lists them', async () => {
  const dir = project({});
  await inProject(dir, null, async () => {
    assert.equal(startRound({ from: 'email of Dec 2', received: '2026-12-02' }, quiet).n, 1);
    assert.equal(startRound({}, quiet).n, 2);
    assert.ok(fs.existsSync('review-rounds/round-02/inputs'));
    const listed = listRounds(quiet);
    assert.deepEqual(listed.map((r) => r.n), [1, 2]);
    assert.throws(() => startRound({ received: 'Dec 2' }, quiet), /expected YYYY-MM-DD/);
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('items.mjs: ids, our paths, repeats in and across rounds, and blocks', async () => {
  const dir = project({
    '.migration/project.json': { sites: { www: { previewOrg: 'acme', previewSite: 'www' } } },
    '.migration/redirects.config.json': { sources: [{ prefix: '', origin: 'https://www.legacy.example' }], renamed: '.migration/renamed.json' },
    '.migration/renamed.json': { rows: [{ source: '/About_Us.html', destination: '/about-us', legacy: 'https://www.legacy.example/About_Us.html' }] },
    'review-rounds/round-01/items.json': {
      round: 1,
      items: [{
        id: 'R1-03', quote: 'The phone number is wrong', page: '/contact', path: '/contact', key: itemKey('/contact', 'The phone number is wrong'), class: 'content', fix: 'F1-02',
      }],
    },
    'review-rounds/round-02/inputs/hero.png': 'png',
    'review-rounds/round-02/items.json': {
      round: 2,
      received: '2026-12-02',
      from: 'email of Dec 2',
      items: [
        {
          quote: 'The hero image is cut off on my phone', page: `${PREVIEW}/about-us`, width: 390, target: 'Our story', screenshot: 'inputs/hero.png',
        },
        { quote: 'the hero image is cut off on my phone.', page: 'https://www.legacy.example/About_Us.html' },
        { quote: 'The phone number is wrong', page: '/contact' },
        { quote: 'The cards wrap badly', page: 'www.acme.example/pricing', block: 'cards' },
        { quote: 'Fonts look too light everywhere' },
        { quote: 'See the attached', page: '/contact', screenshot: 'inputs/missing.png' },
      ],
    },
  });
  const fetchFn = standIn((c) => {
    const u = new URL(c.url);
    if (u.origin !== PREVIEW) return { status: 404 };
    const p = decodeURI(u.pathname).replace(/\.plain\.html$/, '');
    return plain[p] ? { body: plain[p] } : { status: 404 };
  });
  await inProject(dir, fetchFn, async () => {
    const r = await annotate({ round: 2 }, quiet);
    const [a, b, c, d, e, f] = r.items;
    assert.deepEqual(r.items.map((i) => i.id), ['R2-01', 'R2-02', 'R2-03', 'R2-04', 'R2-05', 'R2-06']);
    assert.deepEqual([a.path, b.path, c.path, d.path, e.path], ['/about-us', '/about-us', '/contact', '/pricing', null]);
    assert.equal(b.duplicateOf, 'R2-01', 'same page, same words: the same point');
    assert.equal(a.key, b.key);
    assert.deepEqual(c.seenIn, { id: 'R1-03', fix: 'F1-02', class: 'content' });
    assert.deepEqual(a.located, { block: 'hero', section: 1 });
    assert.equal(a.pageStatus, 200);
    assert.equal(e.pageStatus, undefined);
    assert.ok(r.problems.some((p) => /R2-04: block "cards" isn't on \/pricing/.test(p)));
    assert.ok(r.problems.some((p) => /R2-06: screenshot inputs\/missing\.png/.test(p)));
    assert.equal(f.duplicateOf, undefined);
    const saved = JSON.parse(fs.readFileSync('review-rounds/round-02/items.json', 'utf8'));
    assert.equal(saved.items[1].duplicateOf, 'R2-01');
    const md = fs.readFileSync('review-rounds/round-02/items.md', 'utf8');
    assert.match(md, /\| R2-01 \| \/about-us @390 \| The hero image is cut off on my phone \| hero \(section 1\) \|/);
    assert.match(md, /- \/about-us: hero, columns two/);
    assert.match(md, /seen in R1-03 \(fix F1-02\)/);

    // a second run keeps the ids and doesn't fetch differently
    const again = await annotate({ round: 2 }, quiet);
    assert.deepEqual(again.items.map((i) => i.id), r.items.map((i) => i.id));
  });
  fs.rmSync(dir, { recursive: true, force: true });
});
