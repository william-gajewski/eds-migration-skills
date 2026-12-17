// The project's repository on GitHub, read-only: its visibility, the protection on a branch, the
// checks apps report on recent pull requests (AEM Code Sync's PageSpeed Insights check among them),
// and the recent CI runs. progress-report (visibility) and project-outtake's facts.mjs.
//
// Requests go to api.github.com only, through shared/script/fetch.mjs. A token comes from
// GITHUB_TOKEN, GH_TOKEN or `gh auth token`, goes to api.github.com only, and is never printed.
// Without one, calls are anonymous: GitHub allows 60 an hour per IP, shared by everything on the
// machine, and a private repository answers 404 (checked 2026-12-16). Each answer says how many
// calls are left (x-ratelimit-remaining): below MIN_LEFT the reader stops, and what it didn't read
// is reported as not checked.
//
// No packages; Node 18 or later.
import { spawnSync } from 'node:child_process';
import { pacedFetch } from '../script/fetch.mjs';
import { DESKTOP_UA } from '../script/script.mjs';

const API = 'https://api.github.com';
export const MIN_LEFT = 10;
export const PSI_CHECK = 'aem-psi-check';
const PRIVATE = 'private repository, or not found: reading its settings needs a token with read access (GITHUB_TOKEN)';

// GITHUB_TOKEN, GH_TOKEN, or the GitHub CLI's own (`gh auth token`), else null
export function githubToken(env = process.env, run = spawnSync) {
  if (env.GITHUB_TOKEN && env.GITHUB_TOKEN.trim()) return env.GITHUB_TOKEN.trim();
  if (env.GH_TOKEN && env.GH_TOKEN.trim()) return env.GH_TOKEN.trim();
  try {
    const r = run('gh', ['auth', 'token'], { encoding: 'utf8', timeout: 5000 });
    const t = r && r.status === 0 ? String(r.stdout || '').trim() : '';
    return t || null;
  } catch (e) {
    return null;
  }
}

// get(path under /repos/<repo>) => { status, json } or { skipped: why }; it stops once fewer than
// MIN_LEFT calls are left this hour
export function githubReader(repo, { token = githubToken() } = {}) {
  let left = Infinity;
  let stopped = null;
  const get = async (p = '') => {
    if (stopped) return { skipped: stopped };
    if (left < MIN_LEFT) {
      stopped = `GitHub's hourly quota for this machine is nearly spent (${left} calls left)`;
      return { skipped: stopped };
    }
    const headers = { 'User-Agent': DESKTOP_UA, Accept: 'application/vnd.github+json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    let r;
    try {
      r = await pacedFetch(`${API}/repos/${repo}${p}`, { headers, timeoutMs: 15000 });
    } catch (e) {
      return { skipped: `GitHub didn't answer (${e.name === 'TimeoutError' ? 'timeout' : (e.cause?.code || e.message)})` };
    }
    const rem = Number(r.headers.get('x-ratelimit-remaining'));
    if (r.headers.get('x-ratelimit-remaining') !== null && Number.isFinite(rem)) left = rem;
    if ((r.status === 403 || r.status === 429) && left === 0) {
      stopped = 'GitHub\'s hourly quota for this machine is spent';
      return { skipped: stopped };
    }
    let json = null;
    try { json = await r.json(); } catch (e) { /* no body */ }
    return { status: r.status, json };
  };
  return { get, token: Boolean(token), left: () => left };
}

const day = (iso) => String(iso || '').slice(0, 10);

const FAILED = ['failure', 'timed_out', 'startup_failure'];
const groupBy = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) || []), x]), new Map());

// the finished CI runs, newest first, in two views. onBranch: each workflow's runs on the branch
// itself (pushes, schedules): [{ workflow, last, at, failing, since }], failing counting its failed
// runs in a row up to the latest. pullRequests: each workflow's latest run on each pull request's
// branch: [{ workflow, branches, failed }], counts only (branch names can be people's names).
export function summarizeRuns(runs = [], branch = 'main') {
  const newestFirst = (a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0);
  const done = runs.filter((r) => r && r.conclusion).sort(newestFirst);
  const onBranch = [...groupBy(done.filter((r) => r.head_branch === branch), (r) => r.name).entries()].map(([workflow, list]) => {
    let failing = 0;
    while (failing < list.length && FAILED.includes(list[failing].conclusion)) failing += 1;
    return {
      workflow, last: list[0].conclusion, at: day(list[0].created_at), failing, since: failing ? day(list[failing - 1].created_at) : null,
    };
  });
  const prRuns = done.filter((r) => r.head_branch !== branch && /^pull_request/.test(r.event || ''));
  const pullRequests = [...groupBy(prRuns, (r) => r.name).entries()].map(([workflow, list]) => {
    const latest = [...groupBy(list, (r) => r.head_branch).values()].map((l) => l[0]);
    return { workflow, branches: latest.length, failed: latest.filter((r) => FAILED.includes(r.conclusion)).length };
  });
  return { onBranch, pullRequests };
}

// Code Sync's PageSpeed Insights check among a commit's check runs: { conclusion, score, rejected }
// or null. It rejects a pull request whose description gives no test URL ("Rejected: provide test
// url", checked 2026-12-16): that's no measurement, not a failed one.
export function psiOf(checkRuns = []) {
  const c = checkRuns.find((x) => x && (x.name === PSI_CHECK || x.app?.slug === 'aem-code-sync'));
  if (!c) return null;
  const title = String(c.output?.title || '');
  const rejected = title.match(/^\s*Rejected:\s*(.+)$/i);
  const m = !rejected && title.match(/(\d{1,3})/);
  return { conclusion: c.conclusion, score: m ? Number(m[1]) : null, rejected: rejected ? rejected[1].trim() : null };
}

// what GitHub says about the repository: { visibility, protection, pullRequests, ci }, each with
// its findings or { notChecked: why }
export async function repoFacts(reader, { branch = 'main', prs = 5 } = {}) {
  const repo = await reader.get('');
  const out = {};
  if (repo.skipped) {
    const why = repo.skipped;
    return Object.fromEntries(['visibility', 'protection', 'pullRequests', 'ci'].map((k) => [k, { notChecked: why }]));
  }
  if (repo.status === 404 && !reader.token) {
    out.visibility = { value: 'private', anonymous: true };
    ['protection', 'pullRequests', 'ci'].forEach((k) => { out[k] = { notChecked: PRIVATE }; });
    return out;
  }
  if (repo.status !== 200 || !repo.json) {
    return Object.fromEntries(['visibility', 'protection', 'pullRequests', 'ci'].map((k) => [k, { notChecked: `GitHub answered ${repo.status}` }]));
  }
  out.visibility = { value: repo.json.private ? 'private' : 'public' };

  const b = await reader.get(`/branches/${encodeURIComponent(branch)}`);
  const rules = await reader.get(`/rules/branches/${encodeURIComponent(branch)}`);
  if (b.skipped || b.status !== 200) out.protection = { notChecked: b.skipped || `GitHub answered ${b.status} for ${branch}` };
  else {
    const req = b.json?.protection?.required_status_checks || {};
    out.protection = {
      protected: Boolean(b.json?.protected),
      required: [...new Set([...(req.contexts || []), ...(req.checks || []).map((c) => c.context)])],
      rules: rules.status === 200 && Array.isArray(rules.json) ? [...new Set(rules.json.map((r) => r.type))] : null,
    };
  }

  const pulls = await reader.get('/pulls?state=closed&sort=updated&direction=desc&per_page=30');
  if (pulls.skipped || pulls.status !== 200) out.pullRequests = { notChecked: pulls.skipped || `GitHub answered ${pulls.status}` };
  else {
    const merged = (pulls.json || []).filter((p) => p.merged_at).sort((x, y) => (x.merged_at < y.merged_at ? 1 : -1)).slice(0, prs);
    const checked = [];
    for (const p of merged) {
      const c = await reader.get(`/commits/${p.head.sha}/check-runs?per_page=100`);
      if (c.skipped) { out.pullRequests = { notChecked: c.skipped }; break; }
      checked.push({ number: p.number, psi: c.status === 200 ? psiOf(c.json?.check_runs) : null });
    }
    if (!out.pullRequests) {
      const withPsi = checked.filter((x) => x.psi);
      const measured = withPsi.filter((x) => x.psi.score !== null);
      const rejected = withPsi.filter((x) => x.psi.rejected);
      const scores = measured.map((x) => x.psi.score);
      out.pullRequests = {
        checked: checked.length,
        withPsi: withPsi.length,
        measured: measured.length,
        failed: measured.filter((x) => FAILED.includes(x.psi.conclusion)).length,
        rejected: rejected.length,
        rejectedWhy: rejected.length ? rejected[0].psi.rejected : null,
        scores: scores.length ? [Math.min(...scores), Math.max(...scores)] : null,
        required: out.protection?.required ? out.protection.required.includes(PSI_CHECK) : null,
      };
    }
  }

  const runs = await reader.get('/actions/runs?per_page=100');
  if (runs.skipped || runs.status !== 200) out.ci = { notChecked: runs.skipped || `GitHub answered ${runs.status}` };
  else out.ci = summarizeRuns(runs.json?.workflow_runs || [], branch);
  return out;
}
