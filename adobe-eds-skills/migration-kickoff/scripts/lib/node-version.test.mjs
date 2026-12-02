// node --test adobe-eds-skills/migration-kickoff/scripts/lib/node-version.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkNode, lintSupports } from './node-version.mjs';

test('lintSupports: ^22.22.2 || ^24.15.0 || >=26.0.0, as stylelint 18 asks', () => {
  const yes = ['22.22.2', '22.23.5', 'v22.22.2', '24.15.0', '24.23.0', '26.0.0', '26.14.0', '27.1.0'];
  const no = ['18.20.8', '20.19.0', '20.20.2', '22.0.0', '22.21.1', '22.22.1', '23.11.1', '24.0.0', '24.14.9', '25.9.0'];
  yes.forEach((v) => assert.equal(lintSupports(v), true, v));
  no.forEach((v) => assert.equal(lintSupports(v), false, v));
});

test("checkNode: a FAIL below Node 20, a warning outside the CSS lint's range", () => {
  for (const v of ['18.20.8', '19.9.0']) {
    assert.equal(checkNode(v).status, 'fail', v);
    assert.match(checkNode(v).detail, /^too old: Playwright needs Node 20/, v);
  }
  assert.deepEqual(checkNode('20.20.2'), {
    status: 'warn',
    label: 'Node 20.20.2',
    detail: "npm run lint needs 22.22.2 or later on Node 22, 24.15 or later on 24, or 26 and later (the boilerplate's CSS lint, stylelint 18); everything else the skills and the kit use runs on this version; Node 20 reached end of life on 2026-04-30",
  });
  for (const v of ['22.21.1', '23.11.1', '24.14.1', '25.9.0']) {
    assert.equal(checkNode(v).status, 'warn', v);
    assert.doesNotMatch(checkNode(v).detail, /end of life/, v);
  }
  assert.deepEqual(checkNode('24.23.0'), { status: 'ok', label: 'Node 24.23.0' });
  assert.deepEqual(checkNode('27.0.0'), { status: 'ok', label: 'Node 27.0.0 (not an LTS line, which is fine for these tools)' });
});
