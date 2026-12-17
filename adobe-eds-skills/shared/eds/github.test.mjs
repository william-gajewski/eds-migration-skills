// node --test adobe-eds-skills/shared/eds/github.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  githubReader, githubToken, MIN_LEFT, psiOf, repoFacts, summarizeRuns,
} from './github.mjs';

test('githubToken: GITHUB_TOKEN, then GH_TOKEN, then gh auth token, else none', () => {
  const never = () => { throw new Error('gh should not run'); };
  assert.equal(githubToken({ GITHUB_TOKEN: ' ghp_a ', GH_TOKEN: 'ghp_b' }, never), 'ghp_a');
  assert.equal(githubToken({ GH_TOKEN: 'ghp_b' }, never), 'ghp_b');
  assert.equal(githubToken({}, () => ({ status: 0, stdout: 'gho_c\n' })), 'gho_c');
  assert.equal(githubToken({}, () => ({ status: 1, stdout: '' })), null, 'gh not signed in');
  assert.equal(githubToken({}, () => ({ status: null, error: new Error('ENOENT') })), null, 'no gh');
  assert.equal(githubToken({}, () => { throw new Error('spawn failed'); }), null);
});

// fetch stood in by `answer(url, init, n)`
function standIn(answer) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: init?.headers || {} });
    return answer(String(url), init, calls.length);
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
const json = (body, status = 200, left = 50) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-ratelimit-remaining': String(left) } });

test('githubReader: api.github.com only, the token only when there is one', async () => {
  const f = standIn(() => json({ private: false }));
  try {
    const anon = githubReader('acme/www', { token: null });
    assert.equal((await anon.get('')).status, 200);
    assert.equal(f.calls[0].url, 'https://api.github.com/repos/acme/www');
    assert.equal(f.calls[0].headers.Authorization, undefined);
    await githubReader('acme/www', { token: 't0ken' }).get('/branches/main');
    assert.equal(f.calls[1].url, 'https://api.github.com/repos/acme/www/branches/main');
    assert.equal(f.calls[1].headers.Authorization, 'Bearer t0ken');
  } finally { f.restore(); }
});

test(`githubReader: stops below ${MIN_LEFT} calls left this hour, and when the quota is spent`, async () => {
  const f = standIn((url, init, n) => json({}, 200, n === 1 ? MIN_LEFT - 1 : 50));
  try {
    const r = githubReader('acme/www', { token: null });
    assert.equal((await r.get('')).status, 200);
    assert.match((await r.get('/branches/main')).skipped, /quota for this machine is nearly spent \(9 calls left\)/);
    assert.equal(f.calls.length, 1, 'no call once it stopped');
  } finally { f.restore(); }
  const g = standIn(() => json({ message: 'API rate limit exceeded' }, 403, 0));
  try {
    assert.match((await githubReader('acme/www', { token: null }).get('')).skipped, /quota for this machine is spent/);
  } finally { g.restore(); }
});

test('summarizeRuns: on the branch, each workflow\'s latest result and its failures in a row; on pull requests, the latest run per branch', () => {
  const run = (name, conclusion, at, branch = 'main', event = 'push') => ({
    name, conclusion, created_at: `${at}T10:00:00Z`, head_branch: branch, event,
  });
  const runs = [
    run('Build', 'failure', '2026-12-15'),
    run('Build', 'failure', '2026-12-12'),
    run('Build', 'failure', '2026-12-09'),
    run('Build', 'success', '2026-12-08'),
    run('Track Publishes', 'success', '2026-12-15', 'main', 'schedule'),
    run('Track Publishes', null, '2026-12-16', 'main', 'schedule'),
    run('Run tests and linting', 'failure', '2026-12-16', 'renovate/stylelint', 'pull_request'),
    run('Run tests and linting', 'success', '2026-12-16', 'renovate/test-runner', 'pull_request'),
    run('Run tests and linting', 'success', '2026-12-14', 'renovate/stylelint', 'pull_request'),
    run('Run tests and linting', 'failure', '2026-12-10', 'feature-x', 'pull_request'),
  ];
  assert.deepEqual(summarizeRuns(runs), {
    onBranch: [
      {
        workflow: 'Build', last: 'failure', at: '2026-12-15', failing: 3, since: '2026-12-09',
      },
      {
        workflow: 'Track Publishes', last: 'success', at: '2026-12-15', failing: 0, since: null,
      },
    ],
    pullRequests: [{ workflow: 'Run tests and linting', branches: 3, failed: 2 }],
  });
});

test('psiOf: AEM Code Sync\'s PageSpeed Insights check: its score, or why it rejected the pull request', () => {
  assert.deepEqual(psiOf([{ name: 'build', conclusion: 'success' }, { name: 'aem-psi-check', app: { slug: 'aem-code-sync' }, conclusion: 'success', output: { title: 'Lighthouse Score: 94' } }]), { conclusion: 'success', score: 94, rejected: null });
  assert.deepEqual(psiOf([{ name: 'aem-psi-check', conclusion: 'failure', output: { title: 'Rejected: provide test url' } }]), { conclusion: 'failure', score: null, rejected: 'provide test url' });
  assert.equal(psiOf([{ name: 'build', conclusion: 'success' }]), null);
});

// a stand-in reader: path => answer
const reader = (answers, token = false) => ({
  token,
  get: async (p = '') => answers[p] || { status: 404, json: { message: 'Not Found' } },
});

test('repoFacts: visibility, protection, Code Sync\'s check on recent pull requests, CI by workflow', async () => {
  const pr = (number, sha, mergedAt) => ({ number, merged_at: mergedAt, head: { sha } });
  const facts = await repoFacts(reader({
    '': { status: 200, json: { private: false } },
    '/branches/main': { status: 200, json: { protected: false, protection: { enabled: false, required_status_checks: { enforcement_level: 'off', contexts: [], checks: [] } } } },
    '/rules/branches/main': { status: 200, json: [] },
    '/pulls?state=closed&sort=updated&direction=desc&per_page=30': {
      status: 200, json: [pr(3, 'c3', '2026-11-13T21:00:00Z'), pr(2, 'c2', '2026-10-28T13:00:00Z'), { number: 1, merged_at: null, head: { sha: 'c1' } }, pr(4, 'c4', '2026-10-27T09:00:00Z')],
    },
    '/commits/c3/check-runs?per_page=100': { status: 200, json: { check_runs: [{ name: 'aem-psi-check', conclusion: 'success', output: { title: 'Lighthouse Score: 94' } }] } },
    '/commits/c2/check-runs?per_page=100': { status: 200, json: { check_runs: [{ name: 'aem-psi-check', conclusion: 'success', output: { title: 'Lighthouse Score: 99' } }] } },
    '/commits/c4/check-runs?per_page=100': { status: 200, json: { check_runs: [{ name: 'aem-psi-check', conclusion: 'failure', output: { title: 'Rejected: provide test url' } }] } },
    '/actions/runs?per_page=100': {
      status: 200,
      json: {
        workflow_runs: [{
          name: 'Build', conclusion: 'success', created_at: '2026-11-16T17:00:00Z', head_branch: 'main', event: 'push',
        }],
      },
    },
  }));
  assert.deepEqual(facts.visibility, { value: 'public' });
  assert.deepEqual(facts.protection, { protected: false, required: [], rules: [] });
  assert.deepEqual(facts.pullRequests, {
    checked: 3, withPsi: 3, measured: 2, failed: 0, rejected: 1, rejectedWhy: 'provide test url', scores: [94, 99], required: false,
  });
  assert.deepEqual(facts.ci.onBranch.map((w) => `${w.workflow} ${w.last}`), ['Build success']);
  assert.deepEqual(facts.ci.pullRequests, []);
});

test('repoFacts: a private repository without a token, and a reader that stopped', async () => {
  const priv = await repoFacts(reader({}));
  assert.deepEqual(priv.visibility, { value: 'private', anonymous: true });
  assert.match(priv.protection.notChecked, /private repository, or not found: .*GITHUB_TOKEN/);
  const spent = await repoFacts({ token: false, get: async () => ({ skipped: 'GitHub\'s hourly quota for this machine is spent' }) });
  assert.deepEqual(Object.values(spent).map((x) => x.notChecked), Array(4).fill('GitHub\'s hourly quota for this machine is spent'));
});
