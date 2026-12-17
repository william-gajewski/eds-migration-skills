// Gather the facts a client handover needs, each with its evidence and a status: in place, not set
// up, unknown (couldn't be checked), or info. Sources: the project repository, the live site, the
// site configuration (Config Service and Document Authoring, with a sign-in) and Lighthouse scores
// (PageSpeed Insights with a key, else Lighthouse run locally). Read-only, with every request
// paced under the platform's rate limits (shared/script/fetch.mjs); never prints a token, and
// records access roles as counts, not emails.
//
// On GitHub (shared/eds/github.mjs; anonymous for a public repository, else a token from
// GITHUB_TOKEN, GH_TOKEN or gh, sent to api.github.com only): the repository's visibility, the
// protection on the branch, AEM Code Sync's Lighthouse check on the last merged pull requests, and
// the CI runs by workflow. What GitHub's hourly quota or a private repository leaves unread is
// Unknown.
//
// The site comes from --org/--site, .migration/project.json, fstab.yaml or the git remote
// (shared/eds/site.mjs). It warns, and never switches, when the live index's newest page is over
// 60 days older than the last commit, or the repository's notes name another site's host.
//
// Pages live: what the audit log (since day 1 in AGENTS.md, else the first commit; with a sign-in
// that can read it) or the query index says is published, checked one by one on the live host;
// modal pages and other fragments aren't pages (kindOf in shared/urls). Without the log, the index
// alone. It also lists live pages missing from the index, index and sitemap entries that aren't
// pages, published pages the live host doesn't serve, and, with .migration/team.json, the pages
// others published first (as ours or others, with the domain: no sign-in addresses). Each page,
// read in full in the same request: its <head> gives the templates in use (matched to where the
// code styles them) and the pages with no title or no description; its blocks and links
// (parseDocument in shared/eds/document.mjs) give the blocks in use and any with no code, the files
// linked by host, and each form's submit address (its block's link, else its fields sheet's submit
// row), checked with one CORS preflight from the live host (OPTIONS; nothing is submitted).
//
// usage: node facts.mjs [--repo .] [--org o --site s --ref main] [--pages /,/about] [--psi 3]
//          [--runs 3] [--no-psi] [--prod https://www.example.com] [--psi-host live|prod|both]
//          [--out <dir>]
//   writes <out>/facts.json and <out>/facts.md (default out: ./handover)
//   --psi n: lab scores for n pages (default 2: the home page, then the largest sections' landing
//   pages, else their first live page; drafts, the library and fragments are never picked),
//   mobile and desktop, with PageSpeed Insights when PSI_API_KEY is set (keyless calls share a
//   quota that is usually spent), else Lighthouse run locally with Chrome. --pages picks the pages.
//   --runs n: runs per page and device (default 3); the run with the median performance score is
//   reported, because single runs vary by several points.
//   --prod: the production domain; without it, the site configuration's production host, else
//   AGENTS.md's "Production domain:". The lab scores come from it when it serves this site, else
//   from the aem.live host; --psi-host live, prod or both chooses (both doubles the time).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { githubReader, repoFacts } from '../../shared/eds/github.mjs';
import { acceptsOrigin, checkPath } from '../../shared/eds/live.mjs';
import {
  pathActions, published, readLog, whoFrom,
} from '../../shared/eds/log.mjs';
import {
  NOTES, prodHostOf, siteCheck, siteOf,
} from '../../shared/eds/site.mjs';
import { pacedFetch } from '../../shared/script/fetch.mjs';
import { DESKTOP_UA, parseArgs, pool } from '../../shared/script/script.mjs';
import { loadToken } from '../../shared/script/token.mjs';
import { unmangle } from '../../shared/urls/urls.mjs';
import {
  cssClassesOf, forJson, list, pickPages, scanPage, scanSummary, sitemapNotPages, submitFromSheet, summarize,
  templatesFact,
} from './lib/pages.mjs';

const UA = { 'User-Agent': DESKTOP_UA };

const { opts } = parseArgs();
const repo = path.resolve(opts.repo || '.');
const out = path.resolve(opts.out || 'handover');
const checks = [];
const add = (area, id, label, status, value, evidence) => checks.push({
  area, id, label, status, value, evidence,
});

const exists = (p) => fs.existsSync(path.join(repo, p));
const read = (p) => { try { return fs.readFileSync(path.join(repo, p), 'utf8'); } catch (e) { return ''; } };
const ls = (p) => { try { return fs.readdirSync(path.join(repo, p), { withFileTypes: true }); } catch (e) { return []; } };
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.trim() : '';
};

async function get(url, init = {}, timeout = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await pacedFetch(url, { ...init, headers: { ...UA, ...(init.headers || {}) }, signal: ctrl.signal });
    const body = await r.text();
    return { status: r.status, ok: r.ok, headers: r.headers, body };
  } catch (e) {
    return { status: 0, ok: false, error: e.name === 'AbortError' ? 'timeout' : (e.cause?.code || e.message), body: '' };
  } finally {
    clearTimeout(timer);
  }
}
const json = (r) => { try { return JSON.parse(r.body); } catch (e) { return null; } };

// blocks that come from the AEM boilerplate and the AEM Block Collection
const BOILERPLATE = ['accordion', 'breadcrumbs', 'cards', 'carousel', 'columns', 'embed', 'footer', 'form', 'fragment', 'header', 'hero', 'modal', 'quote', 'search', 'table', 'tabs', 'video'];

const VENDORS = [
  ['Adobe Tags (Launch)', /assets\.adobedtm\.com|launch-[a-z0-9]+\.min\.js/i],
  ['Adobe Web SDK', /alloy|@adobe\/alloy|edge\.adobedc\.net/i],
  ['Adobe Analytics', /AppMeasurement|omtrdc/i],
  ['Adobe Target', /\bat\.js\b|adobe\.target/i],
  ['Google Tag Manager', /googletagmanager\.com\/gtm/i],
  ['Google Analytics', /google-analytics\.com|gtag\(/i],
  ['OneTrust', /cookielaw\.org|otSDKStub|optanon/i],
  ['Cookiebot', /cookiebot/i],
  ['Dynatrace', /dynatrace|ruxitagent/i],
  ['Hotjar', /hotjar/i],
];

async function main() {
  // the site: flags, .migration/project.json, fstab.yaml or the git remote (shared/eds/site.mjs)
  const site = siteOf({ opts, read, remote: git('remote', 'get-url', 'origin') });
  site.problems.forEach((p) => process.stderr.write(`warning: ${p}\n`));
  // for the configuration reads only, never printed: the DA sign-in, or the admin API login (tried
  // as x-auth-token on admin.hlx.page)
  const tok = loadToken({ optional: true, admin: true, dir: repo });
  const facts = {
    generated: new Date().toISOString(), repo, site, checks, blocks: [], ci: [], psi: [],
  };

  // ---- Code ----
  const eds = exists('scripts/aem.js');
  add('Code', 'eds-project', 'Edge Delivery Services project (scripts/aem.js)', eds ? 'in-place' : 'unknown', eds, 'scripts/aem.js');
  if (site.repo) add('Code', 'repository', 'Code repository', 'info', `github.com/${site.repo}`, 'git remote origin');
  const branches = git('branch', '-r').split('\n').map((b) => b.trim()).filter((b) => b && !b.includes('->')).map((b) => b.replace(/^origin\//, ''));
  if (branches.length) {
    add('Code', 'branches', 'Remote branches', 'info', `${branches.length}: ${branches.slice(0, 12).join(', ')}${branches.length > 12 ? ', ...' : ''}`, 'git branch -r');
    const stage = branches.find((b) => /^(stage|staging|uat|release)$/i.test(b));
    add('Code', 'stage-branch', 'A long-lived stage or UAT branch', stage ? 'in-place' : 'not-set-up', stage || null, 'git branch -r');
  }
  // the counts below come from the checked-out branch; what's live comes from main
  const current = git('rev-parse', '--abbrev-ref', 'HEAD');
  const main = git('rev-parse', '--verify', '--quiet', `origin/${site.ref}`);
  if (current) {
    const same = main && git('rev-parse', 'HEAD') === main;
    const behind = main && !same ? git('rev-list', '--count', `HEAD..origin/${site.ref}`) : '';
    const ahead = main && !same ? git('rev-list', '--count', `origin/${site.ref}..HEAD`) : '';
    add('Code', 'branch-read', `Branch these code facts come from (live runs origin/${site.ref})`, 'info', `${current}${main ? (same ? `, same as origin/${site.ref}` : `: ${ahead} commits not on origin/${site.ref}, ${behind} on it not here`) : ''}`, 'git');
  }
  const commits = git('rev-list', '--count', 'HEAD');
  const last = git('log', '-1', '--format=%cI');
  if (commits) add('Code', 'activity', 'Commits on the current branch; last commit', 'info', `${commits}; ${last.slice(0, 10)}`, 'git log');

  // blocks: a block named like a boilerplate or Block Collection block and never changed after it
  // arrived is untouched boilerplate; anything else was built or changed for the project (commit
  // counts alone mislead: a squash-merged block has one commit)
  const blockDirs = ls('blocks').filter((d) => d.isDirectory()).map((d) => d.name).sort();
  facts.blocks = blockDirs.map((name) => {
    const log = git('log', '--format=%an', '--', `blocks/${name}`).split('\n').filter(Boolean);
    const known = BOILERPLATE.includes(name);
    return {
      name, commits: log.length, boilerplateName: known, project: !known || log.length > 1,
    };
  });
  const projectBlocks = facts.blocks.filter((b) => b.project);
  add('Code', 'blocks', 'Blocks: project-built / untouched boilerplate', 'info', `${projectBlocks.length} / ${facts.blocks.length - projectBlocks.length}`, 'blocks/ and git history per block');
  // templates: what the live pages' Template metadata uses (after the pages are checked, below), and
  // where the code styles each: styles/templates/<name>.css, templates/<name>/, or a CSS class
  const tmplFiles = ls('styles/templates').filter((d) => d.isFile() && d.name.endsWith('.css')).map((d) => d.name.replace(/\.css$/, ''));
  const tmplDirs = ls('templates').filter((d) => d.isDirectory()).map((d) => d.name);
  const templates = [...new Set([...tmplFiles, ...tmplDirs])];
  const cssOf = (dir) => ls(dir).filter((d) => d.isFile() && d.name.endsWith('.css')).map((d) => read(`${dir}/${d.name}`));
  const cssClasses = cssClassesOf([...cssOf('styles'), ...cssOf('styles/templates'), ...blockDirs.flatMap((b) => cssOf(`blocks/${b}`))].join('\n'));
  const addTemplates = (inUse) => {
    if (!inUse) {
      add('Code', 'templates', 'Page templates (in the code)', templates.length ? 'in-place' : 'not-set-up', templates.length ? `${templates.length}: ${list(templates, 12)}` : 'none', 'styles/templates/ or templates/');
      return;
    }
    const t = templatesFact({
      inUse, files: tmplFiles, dirs: tmplDirs, cssClasses,
    });
    const used = t.inUse.map((x) => `${x.name} (${x.pages} page${x.pages === 1 ? '' : 's'}${x.styled ? `, ${x.styled}` : ', no style found in styles/ or blocks/'})`);
    const value = `${t.inUse.length ? `${t.inUse.length} in use: ${list(used, 12)}` : 'none in use: no live page sets a Template'}${t.unused.length ? `; in the code, used by no page: ${list(t.unused)}` : ''}`;
    add('Code', 'templates', 'Page templates (each live page\'s Template metadata, and where the code styles it)', t.inUse.length || templates.length ? 'in-place' : 'not-set-up', value, 'each live page\'s <head>; styles/, blocks/, templates/');
  };
  const icons = ls('icons').filter((d) => /\.svg$/i.test(d.name)).length;
  if (icons) add('Code', 'icons', 'SVG icons', 'info', icons, 'icons/');

  const head = read('head.html');
  const csp = /content-security-policy/i.test(head);
  add('Code', 'csp', 'Content Security Policy in head.html', csp ? 'in-place' : 'not-set-up', csp ? (head.match(/nonce/i) ? 'with nonce-based scripts' : 'set') : null, 'head.html');
  const delayed = read('scripts/delayed.js');
  const allCode = `${head}\n${delayed}\n${read('scripts/scripts.js')}`;
  const vendors = VENDORS.filter(([, re]) => re.test(allCode)).map(([l]) => l);
  add('Integrations', 'tags', 'Analytics, tag manager or consent scripts in the code', vendors.length ? 'in-place' : 'not-set-up', vendors.join(', ') || 'none found in head.html, scripts.js or delayed.js', 'head.html, scripts/scripts.js, scripts/delayed.js');
  const typekit = /typekit\.net/i.test(head + read('styles/fonts.css') + read('styles/styles.css'));
  const fontFiles = ls('fonts').filter((d) => /\.(woff2?|ttf|otf)$/i.test(d.name)).length;
  add('Code', 'fonts', 'Web fonts', 'info', [typekit && 'Adobe Fonts kit', fontFiles && `${fontFiles} font files in fonts/`].filter(Boolean).join('; ') || 'system fonts', 'head.html, styles/, fonts/');
  const rum = /sampleRUM|rum-js|helix-rum/i.test(read('scripts/aem.js'));
  add('Operations', 'telemetry', 'Operational Telemetry (sampled real-user data, formerly RUM, in aem.js)', rum ? 'in-place' : 'unknown', rum ? 'collects a sample of page views, Core Web Vitals and clicks; no cookies' : null, 'scripts/aem.js');

  // Universal Editor
  const ue = ['component-models.json', 'component-definition.json', 'component-filters.json'].filter(exists);
  const ueDir = exists('ue') || exists('models');
  add('Code', 'universal-editor', 'Universal Editor models', ue.length || ueDir ? 'in-place' : 'not-set-up', ue.join(', ') || (ueDir ? 'ue/ or models/' : 'none'), 'component-*.json, ue/, models/');
  if (/ue\/scripts\/ue\.js/.test(read('scripts/scripts.js')) && !exists('ue')) add('Code', 'ue-broken', 'scripts.js loads ue/scripts/ue.js, which is missing', 'not-set-up', 'pages fail to load in Universal Editor', 'scripts/scripts.js');

  // forms and search blocks. Where a form posts is in the page (the block's links, or its fields
  // sheet), not in the code: the scan of the live pages below says; without it, only the code's
  // form blocks, whose URLs are defaults
  const formBlocks = blockDirs.filter((b) => /form/i.test(b));
  const codeHosts = [...new Set(formBlocks.flatMap((b) => [...read(`blocks/${b}/${b}.js`).matchAll(/https?:\/\/[^'"`\s)]+/g)].map((m) => { try { return new URL(m[0]).host; } catch (e) { return m[0]; } })))];
  const addCodeForms = () => {
    if (formBlocks.length) add('Integrations', 'forms', 'Form blocks in the code (where the pages\' forms post wasn\'t read)', 'unknown', `${formBlocks.join(', ')}${codeHosts.length ? `; their code names ${codeHosts.join(', ')}, as defaults` : ''}`, 'blocks/*form*');
  };
  // the scan of the live pages: blocks in use and those with no code, where each form posts (its
  // block's links, else its fields sheet's submit row) and whether that address accepts this site
  // (one preflight each, nothing submitted), and the files the pages link, by host. Forms in
  // fragments (a footer's sign-up) load in the browser and aren't seen.
  const addScan = async (scans) => {
    if (!scans.length) {
      addCodeForms();
      return;
    }
    const sc = scanSummary(scans, { blocksInCode: new Set(blockDirs), liveOrigin: site.live });
    add('Code', 'blocks-used', 'Blocks used on the live pages (pages using each)', 'info', sc.blocks.length ? `${sc.blocks.length}: ${list(sc.blocks.map(([n, c]) => `${n} (${c})`), 12)}` : 'none', 'each live page');
    add('Code', 'blocks-no-code', 'Blocks used on live pages with no code in blocks/ (they show as unstyled text)', 'info', sc.noCode.length ? `${sc.noCode.length}: ${list(sc.noCode.map((b) => `${b.name} (${list(b.paths, 3)})`))}` : 'none', 'each live page against blocks/');
    for (const f of sc.forms) {
      if (!f.endpoints.length) {
        const from = submitFromSheet(json(await get(f.sheet)), f.sheet);
        if (from) f.endpoints = [from];
      }
    }
    const origin = new URL(site.live).origin;
    const verdicts = new Map();
    for (const e of [...new Set(sc.forms.flatMap((f) => f.endpoints))]) {
      verdicts.set(e, new URL(e).origin === origin ? { same: true } : await acceptsOrigin(e, origin));
    }
    if (!sc.forms.length) {
      add('Integrations', 'forms', 'Forms on the live pages', 'info', `none${formBlocks.length ? ` (the code has ${formBlocks.join(', ')})` : ''}`, 'each live page');
    } else {
      const verdict = (e) => {
        const v = verdicts.get(e);
        if (v.same) return `${e}, on this site`;
        if (v.error) return `${e}, not checked (${v.error})`;
        return v.accepts ? `${e}, which accepts this site` : `${e}, which doesn't accept this site (no CORS for ${origin})`;
      };
      const say = (f) => `${list(f.pages, 3)} (${f.block}): ${f.endpoints.length ? `posts to ${f.endpoints.map(verdict).join(' and ')}` : 'no submit address in the block or its fields sheet'}`;
      const all = [...verdicts.values()];
      let status = 'in-place';
      if (all.some((v) => !v.same && !v.error && !v.accepts) || sc.forms.some((f) => !f.endpoints.length)) status = 'not-set-up';
      else if (all.some((v) => v.error)) status = 'unknown';
      add('Integrations', 'forms', 'Forms on the live pages: where each posts, and whether that address accepts this site (one preflight, nothing submitted)', status, `${sc.forms.length}: ${sc.forms.map(say).join('; ')}`, 'each live page, its fields sheet, an OPTIONS preflight');
    }
    const total = (l) => l.reduce((n, x) => n + x.files, 0);
    const elsewhere = sc.files.filter((x) => !x.ours);
    add('Content', 'files-linked', 'Files the live pages link (PDFs, office documents), by host', 'info', sc.files.length
      ? `${total(sc.files)}: ${list(sc.files.map((x) => `${x.host}${x.ours ? ' (this site)' : ''} ${x.files}`))}${elsewhere.length ? `; ${total(elsewhere)} on other hosts, which go when those hosts do` : ''}`
      : 'none', 'each live page');
  };
  const searchBlocks = blockDirs.filter((b) => /search/i.test(b));
  if (searchBlocks.length) add('Integrations', 'search', 'Search', 'in-place', `${searchBlocks.join(', ')} block`, 'blocks/*search*');

  // CI: what each workflow runs
  const wfDir = '.github/workflows';
  const workflows = ls(wfDir).filter((d) => /\.ya?ml$/i.test(d.name)).map((d) => ({ name: d.name, text: read(`${wfDir}/${d.name}`) }));
  facts.ci = workflows.map((w) => ({ file: w.name, runs: [...w.text.matchAll(/^\s*(?:-\s*)?run:\s*\|?\s*(.*)$/gim)].map((m) => m[1].trim()).filter(Boolean), uses: [...w.text.matchAll(/uses:\s*([^\s#]+)/g)].map((m) => m[1]) }));
  const ciText = workflows.map((w) => w.text).join('\n');
  add('Quality', 'ci', 'CI workflows', workflows.length ? 'in-place' : 'not-set-up', workflows.map((w) => w.name).join(', ') || 'none', '.github/workflows/');
  add('Quality', 'ci-lint', 'Linting in CI', /lint|eslint|stylelint/i.test(ciText) ? 'in-place' : 'not-set-up', null, '.github/workflows/');
  add('Quality', 'ci-tests', 'Automated tests in CI', /\b(npm (run )?test|playwright|jest|vitest|mocha|wtr)\b/i.test(ciText) ? 'in-place' : 'not-set-up', null, '.github/workflows/');
  add('Quality', 'ci-performance', 'Performance budget (Lighthouse or PageSpeed) in the CI workflows', /lighthouse|pagespeed|\bpsi\b/i.test(ciText) ? 'in-place' : 'not-set-up', 'the workflow files; for the check AEM Code Sync reports on pull requests, see "Lighthouse report on pull requests"', '.github/workflows/');
  add('Quality', 'ci-a11y', 'Accessibility checks in CI', /axe|pa11y|accessibility/i.test(ciText) ? 'in-place' : 'not-set-up', null, '.github/workflows/');

  // GitHub: visibility, protection, the checks on recent pull requests, the CI runs
  // (shared/eds/github.mjs; anonymous for a public repository, with a token otherwise)
  if (site.repo) {
    const gh = await repoFacts(githubReader(site.repo), { branch: site.ref });
    const ghFact = (area, id, label, x, ok) => {
      if (x.notChecked) add(area, id, label, 'unknown', x.notChecked, 'GitHub');
      else add(area, id, ...ok(x));
    };
    ghFact('Code', 'visibility', 'Code repository on GitHub: visibility', gh.visibility, (v) => ['Code repository on GitHub: visibility', 'info', `${v.value}${v.anonymous ? ' (or not found: anonymous reads answer 404)' : ''}`, `api.github.com/repos/${site.repo}`]);
    ghFact('Quality', 'protection', `Protection on ${site.ref}`, gh.protection, (p) => {
      const on = p.protected || (p.rules && p.rules.length > 0);
      const what = [p.protected && `protected${p.required.length ? `; required checks: ${p.required.join(', ')}` : '; no required checks'}`, p.rules && p.rules.length && `rulesets: ${p.rules.join(', ')}`].filter(Boolean).join('; ');
      return [`Protection on ${site.ref}`, on ? 'in-place' : 'not-set-up', on ? what : `not protected, no rulesets: a push to ${site.ref} goes live at once`, `GitHub: branches/${site.ref} and its rules`];
    });
    ghFact('Quality', 'pr-lighthouse', 'Lighthouse report on pull requests (AEM Code Sync\'s PageSpeed Insights check)', gh.pullRequests, (q) => {
      const measured = q.measured ? `measured on ${q.measured} (performance ${q.scores[0]}${q.scores[1] !== q.scores[0] ? ` to ${q.scores[1]}` : ''}${q.failed ? `, ${q.failed} failed` : ''})` : 'measured on none';
      const rejected = q.rejected ? `; rejected on ${q.rejected} ("${q.rejectedWhy}": the description gave no test URL)` : '';
      const gate = q.required === null ? '; whether a merge requires it: not checked' : `; ${q.required ? 'required' : 'not required'} before a merge`;
      const value = !q.checked ? 'no merged pull requests'
        : q.withPsi ? `on ${q.withPsi} of the last ${q.checked} merged pull requests: ${measured}${rejected}${gate}`
          : `none of the last ${q.checked} merged pull requests had it`;
      return ['Lighthouse report on pull requests (AEM Code Sync\'s PageSpeed Insights check)', q.withPsi ? 'in-place' : 'not-set-up', value, 'GitHub: the check runs on each pull request\'s last commit'];
    });
    const runsOn = (w) => (w.failing ? `${w.workflow}: failed ${w.failing === 1 ? 'its last run' : `its last ${w.failing} runs`}, since ${w.since}` : `${w.workflow}: ${w.last} (${w.at})`);
    const runsPr = (w) => `${w.workflow}: ${w.failed ? `the latest run failed on ${w.failed} of ${w.branches} branch${w.branches === 1 ? '' : 'es'}` : `the latest run didn't fail on ${w.branches === 1 ? 'its branch' : `any of ${w.branches} branches`}`}`;
    ghFact('Quality', 'ci-runs', 'CI runs (the last 100)', gh.ci, (c) => ['CI runs (the last 100)', 'info', [
      `on ${site.ref}: ${c.onBranch.length ? c.onBranch.map(runsOn).join('; ') : 'none'}`,
      `on pull requests: ${c.pullRequests.length ? c.pullRequests.map(runsPr).join('; ') : 'none'}`,
    ].join('. '), 'GitHub Actions']);
  }
  const pkg = (() => { try { return JSON.parse(read('package.json')); } catch (e) { return {}; } })();
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const testDirs = ['test', 'tests', 'tools/tests', '__tests__', 'e2e'].filter(exists);
  const testFiles = testDirs.flatMap((d) => git('ls-files', d).split('\n').filter((f) => /\.(m?js|cjs|ts)$/.test(f)));
  const axe = /axe-core|@axe-core/.test(JSON.stringify(deps)) || testFiles.some((f) => /axe|a11y|accessib/i.test(f) || /axe-core/.test(read(f)));
  add('Quality', 'tests', 'Test scripts in the repository', testFiles.length ? 'in-place' : 'not-set-up', testFiles.length ? `${testFiles.length} files in ${testDirs.join(', ')}${axe ? ' (including axe accessibility checks)' : ''}` : 'none', testDirs.join(', ') || 'test folders');
  if (pkg.scripts) add('Code', 'npm-scripts', 'npm scripts', 'info', Object.keys(pkg.scripts).join(', '), 'package.json');
  const node = (read('.nvmrc').trim() || pkg.engines?.node || '').toString();
  if (node) add('Code', 'node', 'Node.js version', 'info', node, '.nvmrc or package.json engines');
  const tools = ls('tools').filter((d) => d.isDirectory()).map((d) => d.name);
  if (tools.length) add('Code', 'tools', 'Tooling folders under tools/', 'info', tools.join(', '), 'tools/');
  const docs = ['AGENTS.md', 'README.md', 'CLAUDE.md', 'PROJECT-LOG.md', 'BACKLOG.md', 'MIGRATION-CHECKLIST.md'].filter(exists)
    .concat(ls('project-guides').filter((d) => /\.(md|pdf)$/i.test(d.name)).map((d) => `project-guides/${d.name}`));
  if (docs.length) add('Code', 'docs', 'Project documents in the repository', 'info', docs.join(', '), 'repository root');

  // ---- the live site ----
  if (site.live) {
    const idx = await get(`${site.live}/query-index.json?limit=10000`);
    const index = json(idx);
    if (index?.data) facts.indexPaths = index.data.map((r) => r.path);
    // is it the right site? warn, never switch (shared/eds/site.mjs)
    const lastCommit = git('log', '-1', '--format=%cI', `origin/${site.ref}`) || git('log', '-1', '--format=%cI');
    const sc = siteCheck(site, { indexRows: index?.data || [], lastCommit, notes: NOTES.map(read) });
    add('Site', 'site', `The site, found from ${site.from}`, 'info', `${site.org}/${site.site}`, site.live);
    if (sc.warning) {
      process.stderr.write(`warning: ${sc.warning}\n`);
      add('Site', 'site-check', 'Is this the right site?', 'unknown', sc.warning, 'the live query index, git log and the repository\'s notes');
    }
    const sm = await get(`${site.live}/sitemap.xml`);
    add('Operations', 'sitemap', 'Sitemap', sm.ok && /<(urlset|sitemapindex)/.test(sm.body) ? 'in-place' : 'not-set-up', sm.ok ? `${(sm.body.match(/<loc>/g) || []).length} entries` : `${sm.status}`, `${site.live}/sitemap.xml`);
    if (sm.ok) {
      const notPages = sitemapNotPages(sm.body);
      add('Operations', 'sitemap-not-pages', 'Sitemap entries that aren\'t pages (fragments, modal pages, files)', 'info', notPages.length ? `${notPages.length}: ${list(notPages)}` : 'none', `${site.live}/sitemap.xml`);
    }

    // pages live: what the audit log or the query index says is published, each checked on the live
    // host; modal pages and other fragments aren't pages (shared/eds, kindOf in shared/urls)
    let byPath = new Map();
    let logRead = false;
    let logNote = 'no sign-in';
    if (tok && site.org && site.site) {
      const day1 = read('AGENTS.md').match(/\*\*Day 1:\*\*\s*(\d{4}-\d{2}-\d{2})/);
      const firstCommit = git('log', '--reverse', '--format=%cI').split('\n')[0];
      const from = day1 ? new Date(`${day1[1]}T00:00:00Z`) : new Date(firstCommit || Date.now() - 365 * 86400000);
      process.stderr.write('pages: reading the audit log\n');
      const r = await readLog({
        org: site.org, site: site.site, ref: site.ref, from, to: new Date(), token: tok,
      });
      if (r.error) {
        logNote = r.error;
        process.stderr.write(`pages: the audit log wasn't read (${r.error}): the query index alone\n`);
      } else {
        byPath = pathActions(r.entries);
        logRead = true;
        logNote = `the audit log since ${from.toISOString().slice(0, 10)}`;
      }
    }
    if (facts.indexPaths || logRead) {
      const teamList = (() => { try { return [].concat(JSON.parse(read('.migration/team.json')).team || []); } catch (e) { return []; } })();
      const who = teamList.length ? whoFrom(teamList) : null;
      const candidates = published({ byPath, indexPaths: facts.indexPaths || [] });
      const pages = candidates.filter((x) => x.kind === 'page');
      process.stderr.write(`pages: checking ${pages.length} on the live host\n`);
      const found = await pool(pages, 8, (x) => checkPath(site.live, x.path, 'page', 'live', { body: true }));
      pages.forEach((x, i) => Object.assign(x, found[i]));
      // the scan of each page read: its blocks, forms and the files it links (the html isn't kept)
      const scans = pages.filter((x) => x.html).map((x) => {
        const scan = { path: x.path, ...scanPage(x.html, `${site.live}${x.path}`) };
        delete x.html;
        return scan;
      });
      await addScan(scans);
      const s = summarize(candidates, { logRead, who });
      facts.livePaths = pages.filter((x) => x.found === 'live' || x.found === 'protected').map((x) => x.path);
      addTemplates(s.headsRead ? s.templates : null);
      if (s.headsRead) {
        add('Content', 'pages-no-title', 'Pages live with no title (a blank browser tab and share title)', 'info', s.noTitle.length ? `${s.noTitle.length}: ${list(s.noTitle)}` : 'none', 'each live page\'s <head>');
        add('Content', 'pages-no-description', 'Pages live with no description', 'info', s.noDescription.length ? `${s.noDescription.length}: ${list(s.noDescription)}` : 'none', 'each live page\'s <head>');
      }
      facts.sections = s.sections;
      facts.pages = candidates.map((x) => forJson(x, who));
      add('Content', 'pages', 'Pages live: published and served (fragments, modal pages included, aren\'t pages)', 'info', `${s.live}${s.beforeLog ? `, ${s.beforeLog} of them published before the log's history` : ''}`, logRead
        ? `${logNote} and the search index, each page checked on ${site.live}`
        : `the search index only (audit log not read: ${logNote}); pages missing from the index aren't counted`);
      add('Content', 'sections', 'Largest sections (pages live)', 'info', s.sections.slice(0, 8).map(([sec, n]) => `${sec} (${n})`).join(', '), 'pages live');
      if (s.unindexed) add('Content', 'pages-unindexed', 'Pages live but missing from the search index (re-index them)', 'info', s.unindexed.length ? `${s.unindexed.length}: ${list(s.unindexed)}` : 'none', 'audit log against the query index');
      add('Content', 'index-not-pages', 'Search index entries that aren\'t pages (fragments, modal pages, drafts)', 'info', s.indexNotPages.length ? `${s.indexNotPages.length}: ${list(s.indexNotPages)}` : 'none', `${site.live}/query-index.json`);
      if (s.notServed.length) add('Content', 'pages-not-served', 'Pages the log or the index says are published that the live host doesn\'t serve', 'info', `${s.notServed.length}: ${list(s.notServed)}`, `checked on ${site.live}`);
      if (logRead) add('Content', 'pages-others', 'Pages first published by others, not our team', who ? 'info' : 'unknown', who ? (s.byOthers.length ? `${s.byOthers.length}: ${list(s.byOthers)}` : 'none') : 'no .migration/team.json: who published what is not known', 'audit log and .migration/team.json');
    } else {
      add('Content', 'pages', 'Pages live', 'unknown', null, `${site.live}/query-index.json returned ${idx.status || idx.error}, and the audit log wasn't read (${logNote})`);
      addTemplates(null);
      addCodeForms();
    }
    const robots = await get(`${site.live}/robots.txt`);
    if (robots.ok) add('Operations', 'robots', 'robots.txt on the live host', 'info', /Disallow:\s*\/\s*$/m.test(robots.body) ? 'disallows all crawling' : 'allows crawling', `${site.live}/robots.txt`);
    const redirects = json(await get(`${site.live}/redirects.json?limit=100000`));
    add('Operations', 'redirects', 'Redirects sheet', redirects?.data ? 'in-place' : 'not-set-up', redirects?.data ? `${redirects.total ?? redirects.data.length} rows` : null, `${site.live}/redirects.json`);
    const meta = json(await get(`${site.live}/metadata.json?limit=10000`));
    add('Content', 'bulk-metadata', 'Bulk metadata sheet', meta?.data ? 'in-place' : 'not-set-up', meta?.data ? `${meta.data.length} rows` : null, `${site.live}/metadata.json`);
    const ph = await get(`${site.live}/placeholders.json`);
    add('Content', 'placeholders', 'Placeholders sheet', ph.ok ? 'in-place' : 'not-set-up', null, `${site.live}/placeholders.json`);
    const homePage = await get(`${site.live}/`, { redirect: 'manual' });
    const hdr = (k) => homePage.headers?.get(k);
    if (homePage.status) add('Operations', 'live-headers', 'Live home page response', 'info', `${homePage.status}; cache-control: ${hdr('cache-control') || '-'}; x-robots-tag: ${hdr('x-robots-tag') || '-'}`, `${site.live}/`);
  } else {
    addTemplates(null);
    addCodeForms();
  }

  // ---- configuration (needs a sign-in) ----
  let configProdHost = null;
  if (site.org && site.site) {
    if (tok) {
      const tryConf = async (url) => {
        let r = await get(url, { headers: { Authorization: `Bearer ${tok}` } });
        if (r.status === 401) r = await get(url, { headers: { 'x-auth-token': tok } });
        return r;
      };
      const conf = await tryConf(`https://admin.hlx.page/config/${site.org}/sites/${site.site}.json`);
      const c = json(conf);
      if (conf.ok && c) {
        add('Site', 'content-source', 'Content source', 'info', `${c.content?.source?.type || '?'}: ${c.content?.source?.url || '?'}`, 'Config Service site config');
        add('Site', 'code-source', 'Code source', 'info', `${c.code?.owner}/${c.code?.repo}`, 'Config Service site config');
        const prodHost = c.cdn?.prod?.host || c.cdn?.host;
        configProdHost = prodHost || null;
        add('Operations', 'cdn', 'Production CDN and domain', prodHost ? 'in-place' : 'not-set-up', prodHost ? `${c.cdn?.prod?.type || 'CDN'}: ${prodHost}` : 'none configured: the aem.live host is the production site', 'Config Service site config (cdn)');
        const roles = c.access?.admin?.role || c.access?.site?.role || c.access?.role || null;
        if (roles) add('Site', 'roles', 'Access roles (people per role)', 'info', Object.entries(roles).map(([r, list]) => `${r}: ${Array.isArray(list) ? list.length : 1}`).join(', '), 'Config Service site config (access)');
        else add('Site', 'roles', 'Access roles', 'unknown', 'not in the site config', 'Config Service site config');
        if (c.access?.site?.allow || c.access?.preview?.allow) add('Site', 'protected', 'Preview or live protected by sign-in', 'in-place', null, 'Config Service site config (access)');
      } else add('Site', 'config', 'Site configuration (Config Service)', 'unknown', `couldn't read it (${conf.status || conf.error})`, `admin.hlx.page/config/${site.org}/sites/${site.site}.json`);
      const da = await get(`https://admin.da.live/config/${site.org}/${site.site}/`, { headers: { Authorization: `Bearer ${tok}` } });
      const dj = json(da);
      if (da.ok && dj) {
        const rows = JSON.stringify(dj);
        const assets = /aem\.repositoryId|aem\.assets|"aem\.[a-z.]*"/i.test(rows);
        // Settings name a repository; they don't show that authors can pick from it, which needs a
        // sign-in to that AEM environment. So: configured, never connected.
        add('Integrations', 'dam', 'AEM Assets configured for Document Authoring', assets ? 'in-place' : 'not-set-up', assets ? 'AEM Assets settings in the DA site config; whether authors can pick from it isn\'t checked' : 'no AEM Assets settings in the DA site config', 'DA site config');
        const library = /library/i.test(rows);
        add('Content', 'library', 'Block library for authors (DA Library panel)', library ? 'in-place' : 'not-set-up', null, 'DA site config');
      } else add('Integrations', 'dam', 'AEM Assets configured for Document Authoring', 'unknown', `couldn't read the DA config (${da.status || da.error})`, `admin.da.live/config/${site.org}/${site.site}/`);
    } else add('Site', 'config', 'Site configuration', 'unknown', 'no sign-in token found: content source, CDN, roles and DAM not checked', 'Config Service, DA config');
  }

  // ---- the production domain: --prod, the site configuration, or AGENTS.md (shared/eds/site.mjs),
  // and whether it serves this site (its home page loads aem.js) ----
  const prod = prodHostOf({ flag: opts.prod, configHost: configProdHost, agents: read('AGENTS.md') });
  let prodServes = false;
  if (prod) {
    const home = await get(`${prod.url}/`);
    prodServes = home.status === 200 && /aem\.js/.test(home.body);
    add('Operations', 'prod-domain', 'Production domain', prodServes ? 'in-place' : 'unknown', `${prod.url}, from ${prod.from}${prodServes ? ', serving this site' : `: it didn't answer as this site (${home.status || home.error})`}`, prod.from);
  }

  // ---- PageSpeed Insights: the production domain when one serves this site, else the aem.live
  // host; --psi-host live, prod or both chooses ----
  if (site.live && !opts['no-psi']) {
    const asked = String(opts['psi-host'] || '').toLowerCase();
    const want = ['live', 'prod', 'both'].includes(asked) ? asked : (prodServes ? 'prod' : 'live');
    const hosts = [];
    if (want === 'live' || want === 'both' || !prodServes) hosts.push(['the aem.live host', site.live]);
    if ((want === 'prod' || want === 'both') && prodServes) hosts.push(['the production domain', prod.url]);
    if ((want === 'prod' || want === 'both') && !prodServes) process.stderr.write('warning: no production domain serving this site: the lab scores are from the aem.live host\n');
    // --pages, else the home page and the largest sections' landing pages (pickPages); a /path
    // Git Bash rewrote is undone
    let pages = opts.pages ? String(opts.pages).split(',').map((p) => unmangle(p.trim())).filter(Boolean) : ['/'];
    if (!opts.pages && facts.livePaths) pages = pickPages(facts.livePaths, facts.sections || [], Number(opts.psi || 2));
    let picked = 'the pages given with --pages';
    if (!opts.pages) picked = pages.length > 1 ? 'the home page and one page from each of the largest sections' : 'the home page';
    // PageSpeed Insights with an API key (keyless calls share one daily quota that is usually
    // spent), else Lighthouse run locally with Chrome: the same engine and simulated throttling
    const key = process.env.PSI_API_KEY;
    const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Google', 'Chrome', 'Application', 'chrome.exe'),
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'facts-lh-'));
    const measure = async (url, strategy) => {
      if (key) {
        const r = await get(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=${strategy}&category=performance&category=accessibility&category=best-practices&category=seo&key=${key}`, {}, 120000);
        const j = json(r);
        return j?.lighthouseResult ? { lh: j.lighthouseResult, source: 'PageSpeed Insights', field: Boolean(j.loadingExperience?.metrics) } : { error: j?.error?.message || r.error || r.status };
      }
      if (!chrome) return { error: 'no PSI_API_KEY and no Chrome found (set CHROME_PATH)' };
      const file = path.join(tmp, `${strategy}-${Date.now()}.json`);
      const args = ['-y', 'lighthouse@12', url, '--quiet', '--output=json', `--output-path=${file}`, '--chrome-flags=--headless=new', '--only-categories=performance,accessibility,best-practices,seo', ...(strategy === 'desktop' ? ['--preset=desktop'] : [])];
      // Windows runs npx through cmd.exe: pass one quoted command line rather than an argument list
      const win = process.platform === 'win32';
      const run = { env: { ...process.env, CHROME_PATH: chrome }, encoding: 'utf8', timeout: 240000 };
      if (win) spawnSync(['npx', ...args].map((a) => (/[\s&|<>^"]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a)).join(' '), { ...run, shell: true });
      else spawnSync('npx', args, run);
      try { return { lh: JSON.parse(fs.readFileSync(file, 'utf8')), source: 'Lighthouse (local)', field: null }; } catch (e) { return { error: 'Lighthouse produced no report' }; }
    };
    const runs = Math.max(1, Number(opts.runs || 3));
    for (const [hostName, base] of hosts) for (const p of pages) {
      for (const strategy of ['mobile', 'desktop']) {
        const all = [];
        for (let i = 0; i < runs; i += 1) all.push(await measure(`${base}${p}`, strategy));
        const good = all.filter((x) => x.lh).sort((a, b) => (a.lh.categories.performance?.score ?? 0) - (b.lh.categories.performance?.score ?? 0));
        const m = good.length ? good[Math.floor((good.length - 1) / 2)] : all[0];
        if (!m.lh) { facts.psi.push({ host: hostName, page: p, strategy, error: m.error }); continue; }
        m.range = good.map((x) => Math.round((x.lh.categories.performance?.score ?? 0) * 100));
        const { lh } = m;
        const score = (k) => Math.round((lh.categories?.[k]?.score ?? 0) * 100);
        const audit = (k) => lh.audits?.[k]?.displayValue || '';
        // what pulled each category down: its weighted audits that didn't pass
        const failing = Object.fromEntries(Object.entries(lh.categories || {}).map(([k, c]) => [k, (c.auditRefs || [])
          .filter((a) => a.weight > 0 && lh.audits[a.id]?.score !== null && lh.audits[a.id]?.score < 0.9)
          .sort((a, b) => b.weight - a.weight).slice(0, 4).map((a) => `${lh.audits[a.id].title}${lh.audits[a.id].displayValue ? ` (${lh.audits[a.id].displayValue})` : ''}`)]));
        facts.psi.push({
          host: hostName, page: p, strategy, source: m.source, version: lh.lighthouseVersion, runs: m.range, performance: score('performance'), accessibility: score('accessibility'), bestPractices: score('best-practices'), seo: score('seo'), lcp: audit('largest-contentful-paint'), cls: audit('cumulative-layout-shift'), tbt: audit('total-blocking-time'), field: m.field, failing,
        });
      }
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    const okPsi = facts.psi.filter((x) => x.performance !== undefined);
    const onLive = hosts.some(([name]) => name === 'the aem.live host');
    const both = hosts.length > 1;
    add('Quality', 'psi', `Lab scores on ${hosts.map(([name]) => name).join(' and ')} (${okPsi[0]?.source || 'not measured'}${okPsi[0]?.version ? ` ${okPsi[0].version}` : ''}): performance/accessibility/best practices/SEO`, okPsi.length ? 'info' : 'unknown', okPsi.length
      ? `${okPsi.map((x) => `${both ? `${x.host === 'the production domain' ? 'production' : 'aem.live'} ` : ''}${x.page} ${x.strategy}: ${x.performance}/${x.accessibility}/${x.bestPractices}/${x.seo}`).join('; ')}${onLive ? '. The aem.live host sends noindex, on purpose, so its SEO score is low by design' : ''}`
      : [...new Set(facts.psi.map((x) => x.error))].join('; '), `${picked}; see the table below`);
    const field = okPsi.filter((x) => x.field !== null);
    add('Quality', 'field-data', 'Field data from real Chrome users (CrUX) for these URLs', field.some((x) => x.field) ? 'in-place' : 'unknown', field.length ? (field.some((x) => x.field) ? 'available' : 'none: not enough real traffic on this host') : 'only PageSpeed Insights reports it (set PSI_API_KEY)', 'PageSpeed Insights loadingExperience');
  }

  // ---- write ----
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'facts.json'), JSON.stringify(facts, null, 1));
  const label = { 'in-place': 'In place', 'not-set-up': 'Not set up', unknown: 'Unknown', info: '' };
  const areas = [...new Set(checks.map((c) => c.area))];
  const md = [`# Handover facts: ${site.org || '?'}/${site.site || '?'}, ${facts.generated.slice(0, 16).replace('T', ' ')} UTC`, '',
    `Repository ${repo}${site.live ? `; live ${site.live}` : ''}. Statuses: In place (seen), Not set up (looked for, not there), Unknown (couldn't check).`, ''];
  areas.forEach((a) => {
    md.push(`## ${a}`, '', '| Check | Status | Value | Evidence |', '|:------------------------|:-----------|:------------------------------|:------------------|');
    checks.filter((c) => c.area === a).forEach((c) => md.push(`| ${c.label} | ${label[c.status]} | ${String(c.value ?? '').replace(/\|/g, '/')} | ${c.evidence} |`));
    md.push('');
  });
  if (facts.psi.length) {
    md.push('## Lab scores', '', 'The median run of each page and device; "Runs" lists the performance score of every run.', '', '| Host | Page | Device | Performance | Runs | Accessibility | Best practices | SEO | LCP | CLS | TBT |', '|:------|:------|:------|----:|:------|----:|----:|----:|:----|:----|:----|');
    facts.psi.forEach((x) => md.push(x.error ? `| ${x.host} | ${x.page} | ${x.strategy} | ${x.error} | | | | | | | |` : `| ${x.host} | ${x.page} | ${x.strategy} | ${x.performance} | ${(x.runs || []).join(', ')} | ${x.accessibility} | ${x.bestPractices} | ${x.seo} | ${x.lcp} | ${x.cls} | ${x.tbt} |`));
    md.push('', 'Audits that held the scores down:', '');
    facts.psi.filter((x) => x.failing).forEach((x) => Object.entries(x.failing).filter(([, a]) => a.length).forEach(([k, a]) => md.push(`- ${x.host}, ${x.page} ${x.strategy}, ${k}: ${a.join('; ')}`)));
    md.push('');
  }
  if (facts.ci.length) {
    md.push('## CI steps', '');
    facts.ci.forEach((w) => md.push(`- ${w.file}: runs ${w.runs.join('; ') || '-'}${w.uses.length ? `; uses ${w.uses.join(', ')}` : ''}`));
    md.push('');
  }
  md.push('## Blocks', '', `Project-built: ${projectBlocks.map((b) => b.name).join(', ') || 'none'}.`, '', `Untouched boilerplate: ${facts.blocks.filter((b) => !b.project).map((b) => b.name).join(', ') || 'none'}.`, '');
  fs.writeFileSync(path.join(out, 'facts.md'), md.join('\n'));
  console.log(md.join('\n'));
  console.log(`\nwritten: ${path.join(out, 'facts.md')} and facts.json`);
}

main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
