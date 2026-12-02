// node --test adobe-eds-skills/shared/pdf/render.test.mjs
// The last test runs pandoc, and is skipped where it isn't installed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { escapeMarkers, findTools } from './render.mjs';

const BS = String.fromCharCode(92);
const str = (c) => ({ t: 'Str', c });
const words = (...w) => w.flatMap((x, i) => (i ? [{ t: 'Space' }, str(x)] : [str(x)]));
const raw = (c) => ({ t: 'RawInline', c: ['typst', c] });
const attr = ['', [], []];
// a table cell as pandoc's JSON has it: attributes, alignment, row span, column span, blocks
const cell = (blocks) => [attr, { t: 'AlignDefault' }, 1, 1, blocks];
const row = (...cells) => [attr, cells];
const table = (...rows) => ({
  t: 'Table',
  c: [attr, [null, []], [[{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }]], [attr, []], [[attr, 0, [], rows]], [attr, []]],
});
const link = (inlines) => ({ t: 'Link', c: [attr, inlines, ['https://www.acme.example/', '']] });

test('escapeMarkers: a list marker that starts a cell, a list item, a paragraph or a link text is escaped', () => {
  const doc = {
    blocks: [
      table(
        row(cell([{ t: 'Plain', c: words('1.', 'Mobilize') }])),
        row(cell([{ t: 'Plain', c: words('12.', 'Twelve') }])),
        row(cell([{ t: 'Plain', c: words('-', 'dash') }])),
        row(cell([{ t: 'Plain', c: words('+', 'plus') }])),
        row(cell([{ t: 'Plain', c: words('==', 'equals') }])),
        row(cell([{ t: 'Plain', c: words('/', 'term:', 'slash') }])),
        row(cell([{ t: 'Plain', c: [str('1.')] }])),
      ),
      { t: 'BulletList', c: [[{ t: 'Plain', c: words('1.', 'item') }]] },
      { t: 'Para', c: words('1.', 'A', 'paragraph') },
      { t: 'Para', c: [str('See'), { t: 'Space' }, link(words('1.', 'link'))] },
    ],
  };
  escapeMarkers(doc);
  const rows = doc.blocks[0].c[4][0][3];
  const firsts = rows.map((r) => r[1][0][4][0].c[0]);
  assert.deepEqual(firsts, [raw(`${BS}1.`), raw(`${BS}12.`), raw(`${BS}-`), raw(`${BS}+`), raw(`${BS}==`), raw(`${BS}/`), raw(`${BS}1.`)]);
  assert.deepEqual(rows[0][1][0][4][0].c.slice(1), [{ t: 'Space' }, str('Mobilize')]);
  assert.deepEqual(doc.blocks[1].c[0][0].c[0], raw(`${BS}1.`));
  assert.deepEqual(doc.blocks[2].c[0], raw(`${BS}1.`));
  assert.deepEqual(doc.blocks[3].c[2].c[1][0], raw(`${BS}1.`));
});

test('escapeMarkers: leaves what typst reads as text alone', () => {
  const doc = {
    blocks: [
      { t: 'Plain', c: words('1.5', 'GB') },
      { t: 'Plain', c: [str('1.Mobilize')] },
      { t: 'Plain', c: words('1)', 'paren') },
      { t: 'Plain', c: [str('1.'), str('x')] },
      { t: 'Plain', c: words('--', 'dash') },
      { t: 'Para', c: words('Step', '1.', 'is', 'done') },
      { t: 'Plain', c: [{ t: 'Code', c: [attr, '1. code'] }] },
      { t: 'Header', c: [1, attr, words('1.', 'Heading')] },
      { t: 'Para', c: [{ t: 'Image', c: [attr, words('1.', 'alt'), ['logo.png', '']] }] },
    ],
  };
  const before = JSON.stringify(doc);
  escapeMarkers(doc);
  assert.equal(JSON.stringify(doc), before);
});

const { pandoc } = findTools();
test('with pandoc: a table cell that starts "1. " comes out escaped, and nothing else changes', { skip: !pandoc && 'pandoc not found' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-test-'));
  try {
    const md = path.join(dir, 'doc.md');
    const opts = { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
    const typst = (text) => {
      fs.writeFileSync(md, text);
      const direct = spawnSync(pandoc, ['doc.md', '-f', 'markdown-smart', '-t', 'typst', '--columns=30'], opts);
      const json = spawnSync(pandoc, ['doc.md', '-f', 'markdown-smart', '-t', 'json', '--columns=30'], opts);
      const fixed = spawnSync(pandoc, ['-f', 'json', '-t', 'typst', '--columns=30'], { ...opts, input: JSON.stringify(escapeMarkers(JSON.parse(json.stdout))) });
      [direct, json, fixed].forEach((r) => assert.equal(r.status, 0, r.stderr));
      return { direct: direct.stdout, fixed: fixed.stdout };
    };
    const table = typst('| Workstream | Done |\n|:---|---:|\n| 1. Mobilize | 3 |\n\n1\\. A paragraph.\n');
    assert.match(table.fixed, new RegExp(`\\[\\${BS}1\\. Mobilize\\]`));
    assert.match(table.fixed, new RegExp(`^\\${BS}1\\. A paragraph\\.$`, 'm'));
    // a document with no marker at a start: the round trip through the JSON gives the same typst
    const plain = typst('# Heading\n\n| Area | Status |\n|:---|:---|\n| Pages | In place |\n\nText with [a link](https://www.acme.example/) and a list:\n\n- one\n- two\n');
    assert.equal(plain.fixed, plain.direct);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
