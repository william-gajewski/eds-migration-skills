// node --test adobe-eds-skills/project-outtake/scripts/lib/length.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countWords, lengthCheck, lengthReport, LIMITS } from './length.mjs';

const HANDOVER = `---
title: "Acme on AEM Edge Delivery Services"
subtitle: "Handover"
date: "December 15, 2026"
---

# At a glance

One two three four five.

| Item | Where |
|:-----|:------|
| Live | https://main--www--acme.aem.live/ |

# References

- [Docs](https://www.aem.live/docs/)

# Appendix: Your questions

Each answer says what the platform can do, then what your site has today.

## Performance

*Will the scores hold in production,
or did the test setup inflate them?*

Five words of prose here.

| Page | Score |
|:-----|------:|
| Home | 97 |

**On your site today:** lab scores: **In place**; field data: **Not checked**.

**To go further:** Next steps 3.

## Authoring

*How do authors work?*

- A list item of six words.
`;

test('countWords: table pipes, rules, heading marks and list markers are not words', () => {
  assert.equal(countWords('| Area | Status |\n|:---|:---|\n- one two\n# Heading\n1. three\n> quoted'), 7);
  assert.equal(countWords('In 2026. Pages live: 365.'), 5);
  assert.equal(countWords('---\n\n***\n'), 0);
});

test('lengthCheck: the main body leaves out the front matter and the appendix', () => {
  const { body, answers, warnings } = lengthCheck(HANDOVER);
  // At a glance (3), the sentence (5), the table (4), References (1), the link (1)
  assert.equal(body, 14);
  assert.deepEqual(answers, [
    { title: 'Performance', words: 5, tables: 1 },
    { title: 'Authoring', words: 6, tables: 0 },
  ]);
  assert.deepEqual(warnings, []);
});

test('lengthCheck: sections after a questions section in the middle still count toward the main body', () => {
  const md = '# At a glance\n\nOne two.\n\n# Your questions\n\n## Q\n\nThree four.\n\n# For authors\n\nFive six seven.\n\n# Appendix: Glossary\n\nEight nine.\n';
  const { body, answers } = lengthCheck(md);
  // At a glance (3), One two (2), For authors (2), Five six seven (3); no questions, no other appendix
  assert.equal(body, 10);
  assert.deepEqual(answers, [{ title: 'Q', words: 2, tables: 0 }]);
});

test("lengthCheck: an answer's prose leaves out its question, tables and status lines", () => {
  const md = `# Appendix: Your questions\n\n## Q\n\n*The question?*\n\nTwo words.\n\n**Note:** bold prose counts.\n\n**On your site today:** CI: **In place**.\n`;
  assert.deepEqual(lengthCheck(md).answers, [{ title: 'Q', words: 6, tables: 0 }]);
});

test('lengthCheck: warns about a long main body, a long answer and a second table', () => {
  const words = (n) => Array(n).fill('word').join(' ');
  const table = '| A | B |\n|:--|:--|\n| 1 | 2 |';
  const md = `# At a glance\n\n${words(LIMITS.body)}\n\n# Appendix: Your questions\n\n## Long\n\n${words(LIMITS.answer + 1)}\n\n## Tables\n\nShort.\n\n${table}\n\n${table}\n`;
  assert.deepEqual(lengthCheck(md).warnings, [
    'the main body has 3,003 words, over the limit of 3,000',
    'the answer "Long" has 201 words of prose, over the limit of 200',
    'the answer "Tables" has 2 tables, over the limit of 1',
  ]);
});

test('lengthCheck: at the limits, no warning', () => {
  const words = (n) => Array(n).fill('word').join(' ');
  const md = `# Summary\n\n${words(LIMITS.body - 1)}\n\n# Appendix: Your questions\n\n## Q\n\n${words(LIMITS.answer)}\n`;
  const { body, warnings } = lengthCheck(md);
  assert.equal(body, LIMITS.body);
  assert.deepEqual(warnings, []);
});

test('lengthCheck: an answers-only document, its answers under "Your questions"', () => {
  const md = `---\ntitle: "Acme: answers to your questions"\n---\n\nThese answer the questions from the working session.\n\n# Your questions\n\n## Search\n\n*Can search scale?*\n\nYes, with a search service.\n`;
  const { body, answers } = lengthCheck(md);
  assert.equal(body, 8);
  assert.deepEqual(answers, [{ title: 'Search', words: 5, tables: 0 }]);
});

test('lengthCheck: a heading in a fenced code block is not a section', () => {
  const md = '# For developers\n\n```bash\n# Appendix: not a heading\n## nor this\nnpm run lint\n```\n';
  const { body, answers } = lengthCheck(md);
  assert.equal(body, 12); // the fence line "```bash" counts as a word
  assert.deepEqual(answers, []);
});

test('lengthReport: the counts, then a line for each warning', () => {
  assert.equal(
    lengthReport(lengthCheck(HANDOVER)),
    'length: main body 14 words (limit 3,000); 2 answers, the longest "Authoring" with 6 words of prose (limit 200)',
  );
  assert.equal(lengthReport(lengthCheck('# Summary\n\nShort.\n')), 'length: main body 2 words (limit 3,000); no answers to client questions');
  assert.equal(
    lengthReport(lengthCheck('# Your questions\n\n## Q\n\nYes.\n')),
    'length: main body 0 words (limit 3,000); 1 answer, the longest "Q" with 1 word of prose (limit 200)',
  );
  assert.equal(
    lengthReport({ body: 3100, answers: [], warnings: ['the main body has 3,100 words, over the limit of 3,000'] }),
    'length: main body 3,100 words (limit 3,000); no answers to client questions\nwarning: the main body has 3,100 words, over the limit of 3,000',
  );
});
