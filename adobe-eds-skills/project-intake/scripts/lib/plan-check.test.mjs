// node --test adobe-eds-skills/project-intake/scripts/lib/plan-check.test.mjs
// The last test renders a PDF, and is skipped where pandoc or typst isn't installed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findTools } from '../../../shared/pdf/render.mjs';
import { planCheck, planReport } from './plan-check.mjs';

const RENDER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'render-pdf.mjs');

const CLEAN = `---
title: "Acme: www.acme.example on Edge Delivery Services"
subtitle: "Work plan (draft): search as decided, question 9, to confirm"
date: "January 4, 2027"
brand: "none"
---

# Purpose and summary

Acme moves www.acme.example. <!-- src: brief p.1; the length is to confirm, see question 4 -->

| Item | Detail |
|:-----|:-------|
| Timeline | Four weeks from a start date to agree at kickoff. Follow-on: Search |

# Team

| Organization | Role | Name | Owns or decides |
|:-----|:-----|:-----|:-----|
| Adobe | Enterprise architect (EA) | To be assigned | Adobe-side questions |

# Scope of work

## Out of scope

- Nothing has been ruled out yet.

## Open scope questions

1. **Provider directory:** move it or link it? It depends on question 5. We assume nothing, and plan on
   linking to it until then.

## Target

- As agreed with Acme's IT team, the shop stays where it is. We ask IT to confirm the address.
- The pages in question fit the new templates.

# Gaps and questions

## What we need from Acme

| Needed | From | Needed for | Status |
|:-----|:-----|:-----|:-----|
| The redirect rules | IT | Page migration | Open: asked in this plan, Jan 4; the date is to be confirmed |

## Questions

5. **Address:** who runs it? See question 1.

### For IT

6. **DNS:** as decided in question 5, or not? To be decided.

# Project plan

The dated phases deliver the shared blocks and the first sections, whether or not the shop follows.

| Phase | Dates | Deliverables | Done when |
|:-----|:-----|:-----|:-----|
| Onboarding | Week 1 | Kickoff; access | Checks pass or have owners |

## Risks

- **Holidays:** if we start at year end, access takes longer.
`;

const lines = (text) => planCheck(text).map((f) => [f.line, f.why.split(':')[0]]);
const OPEN = 'leaves a point open in the body';

test('a clean plan has nothing to fix: comments, front matter and the question lists are left out', () => {
  assert.deepEqual(planCheck(CLEAN), []);
  assert.deepEqual(planCheck(CLEAN.replace(/\n/g, '\r\n')), []);
  assert.equal(planReport([]), 'check: no point left open in the body, and no verdict on the weeks');
});

test('the body leaves a point to a question, or to later', () => {
  [
    'Search, as decided in question 5.',
    '| Target | Document Authoring (question 5) |',
    'The forms and the directory as open scope questions 1 and 2 settle.',
    '- The directory, in a way agreed in the open scope questions.',
    '- The directory as in the open scope questions above; the rest is migrated.',
    'Nothing has been ruled out yet. The open scope questions below settle it.',
    'It delivers what the open scope question decides.',
    'We plan on Document Authoring. Our first question confirms this.',
    'Search follows, because it depends on the scope answers above.',
    '| Provider directory | Follow-on | The directory linked or rebuilt, as decided | It works |',
    '| Provider directory | Follow-on | The directory as decided: linked, or rebuilt | It works |',
    'The workshop is on October 15 (to confirm).',
    'The page count is to be confirmed.',
    'Owner: TBC.',
    'We assume the forms stay.',
    'This works on the assumption that the forms stay.',
  ].forEach((line) => assert.deepEqual(lines(`# Scope of work\n\n${line}\n`), [[3, OPEN]], line));
});

test('a phase whose deliverables wait for an answer leaves it open', () => {
  [
    'The directory on the new site, if it moves; otherwise links to the current one',
    'The directory rebuilt, fed from IT\'s data, or linked',
    'Either a rebuilt directory or links to it',
    'The shop, depending on its APIs',
  ].forEach((cell) => {
    const row = `| Provider directory | Follow-on | ${cell} | It works |`;
    assert.deepEqual(lines(`# Project plan\n\n${row}\n`), [[3, OPEN]], cell);
    // elsewhere those words are ordinary: a risk says what happens if
    assert.deepEqual(lines(`# Project plan\n\n## Risks\n\n- ${cell}\n`), [], cell);
  });
});

test('a sentence wrapped over several lines is read whole, and gets the line it goes wrong on', () => {
  const plan = `${CLEAN}\n- **Kept or linked:** the CRM and the directory stay where they are, and the\n  new site links to them as the <!-- src: email -->\n  open scope questions settle.\n`;
  const [found, ...more] = planCheck(plan);
  assert.equal(more.length, 0);
  assert.equal(plan.split('\n')[found.line - 1], '  new site links to them as the <!-- src: email -->');
  assert.match(found.quote, /^\.\.\..*links to them as the open scope questions settle\.$/);
});

test('one warning for an item, however many ways it says so', () => {
  assert.deepEqual(lines('Search, as decided in question 5, to be confirmed (question 6).\n'), [[1, OPEN]]);
});

test('a row of what we need that is also a numbered question is asked twice', () => {
  const plan = CLEAN.replace('| The redirect rules |', '| Which sections move (question 1) |');
  assert.deepEqual(planCheck(plan).map((f) => f.why), ['is also a question: keep it in one list']);
});

test('a verdict on the weeks is for the reply, wherever it stands', () => {
  [
    '1,449 pages don\'t fit four weeks.',
    'The work fits comfortably in the dated phases.',
    'In four weeks, the whole site doesn\'t fit.',
    'Four weeks aren\'t enough for the shop.',
  ].forEach((line) => {
    ['# Project plan', '## Open scope questions', '## What we need from Acme'].forEach((heading) => {
      assert.deepEqual(lines(`${heading}\n\n1. ${line}\n`), [[3, 'says whether the work fits']], `${heading}: ${line}`);
    });
  });
});

test('the report has a line for each warning, and the count last', () => {
  const report = planReport(planCheck('# Target\n\nSearch (question 5).\n\nForms TBC.\n')).split('\n');
  assert.equal(report.length, 3);
  assert.match(report[0], /^warning: line 3, "Search \(question 5\)\." leaves a point open in the body: say what the plan works with/);
  assert.match(report[1], /^warning: line 5, "Forms TBC\." leaves/);
  assert.equal(report[2], 'check: 2 things to fix in the plan, then render again');
  assert.match(planReport(planCheck('Forms TBC.\n')), /\ncheck: 1 thing to fix in the plan, then render again$/);
});

const { pandoc, typst } = findTools();
test('render-pdf.mjs prints the check after the PDF\'s line', { skip: !(pandoc && typst) && 'pandoc or typst is missing' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-check-'));
  try {
    const md = path.join(dir, 'acme-work-plan.md');
    fs.writeFileSync(md, `${CLEAN}\nSearch is TBC.\n`);
    const r = spawnSync(process.execPath, [RENDER, '--no-contents', md], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout.trim().split(/\r?\n/);
    assert.match(out[0], /^PDF: .*acme-work-plan\.pdf \(\d+ pages; brand: none, from front matter\)/);
    assert.match(out.at(-2), /^warning: line \d+, "Search is TBC\."/);
    assert.equal(out.at(-1), 'check: 1 thing to fix in the plan, then render again');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
