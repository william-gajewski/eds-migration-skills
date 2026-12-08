// Set up review-rounds in a project, once: check the Jira sign-in, find the API base the token works
// with (the site for a classic token, Atlassian's gateway for one with scopes), check the project and
// the issue types to file under, list the fields Jira requires that the tickets don't fill, and write
// .migration/jira.json. Also adds review-rounds/ to .hlxignore (Edge Delivery Services would serve it)
// and review-rounds/*/inputs/ to .gitignore (the client's emails and files stay out of git).
//
// usage: node setup.mjs --site https://<team>.atlassian.net --project <KEY> [--namespace <name>]
//          [--type Task] [--content-type <type>] [--code-type <type>] [--label <label>]...
//          [--epic <KEY-1>] [--prefix "[Review] "] [--reopen "<transition name>"]
//          [--client-sees-jira] [--force] [--check]
//   --namespace: in each fix's label (rr-<namespace>-f1-01), so repositories filing into one Jira
//   project don't find each other's tickets (default: the site's name, from .migration/project.json
//   or fstab.yaml, else this folder's)
//   --type: the issue type for every fix (default Task); --content-type for content fixes, and
//   --code-type for block, styles and fragment fixes, when they differ
//   --label: added to every ticket (repeat it); --epic: the parent for every ticket
//   --reopen: the transition that reopens a ticket whose fix failed its check (default: the first
//   one back to a To Do status)
//   --client-sees-jira: the client can open the tickets, so the reply may name them
//   --check: test the settings there are, writing nothing
//   writes .migration/jira.json (no secrets); changes nothing in Jira
import fs from 'node:fs';
import path from 'node:path';
import {
  CONFIG, JIRA_UA, checkHosts, jiraClient, loadCredentials, loadConfig,
} from './lib/jira.mjs';
import {
  detectSite, isMain, parseArgs, run,
} from './lib/rounds.mjs';

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '');

// The line, in a file of lines, or add it
function ensureLine(file, line, why) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (text.split(/\r?\n/).some((l) => l.trim() === line)) return `${file} already has ${line}`;
  fs.writeFileSync(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`);
  return `added ${line} to ${file} (${why})`;
}

export async function setup(opts = {}, log = console.log) {
  const existing = loadConfig({ optional: true });
  if (existing && !opts.force && !opts.check) throw new Error(`${CONFIG} exists: pass --force to write it again, or --check to test it`);
  const conf = opts.check ? existing : {
    site: opts.site, project: String(opts.project || '').toUpperCase(),
  };
  if (!conf?.site) throw new Error('usage: node setup.mjs --site https://<team>.atlassian.net --project <KEY>');
  checkHosts(conf.site, null, '--site');
  if (!/^[A-Z][A-Z0-9_]+$/.test(conf.project || '')) throw new Error(`--project ${opts.project}: expected a project key, e.g. WEB`);
  conf.site = new URL(conf.site).origin;
  const creds = loadCredentials();

  // 1. who the token signs in as, and where: the site, or the gateway for a token with scopes
  let client = jiraClient({ ...conf, api: conf.site }, creds);
  let me = await client.myself().catch((e) => e);
  conf.api = conf.site;
  if (me instanceof Error && [401, 403].includes(me.status)) {
    // the site's cloud ID, which needs no sign-in
    const t = await fetch(`${conf.site}/_edge/tenant_info`, { headers: { 'User-Agent': JIRA_UA } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (t?.cloudId) {
      conf.api = `https://api.atlassian.com/ex/jira/${t.cloudId}`;
      client = jiraClient(conf, creds);
      me = await client.myself().catch((e) => e);
    }
  }
  if (me instanceof Error) throw new Error(`Jira refused the sign-in from ${creds.from}: ${me.message}`);
  log(`signed in as ${me.displayName || 'the token\'s account'}${conf.api === conf.site ? '' : ' (a token with scopes, through the API gateway)'}`);

  // 2. the project and its issue types
  const project = await client.project();
  const types = await client.issueTypes();
  const names = types.filter((t) => !t.subtask).map((t) => t.name);
  log(`project ${project.key}: ${project.name}${project.style ? ` (${project.style === 'next-gen' ? 'team-managed' : 'company-managed'})` : ''}; issue types: ${names.join(', ')}`);
  if (!opts.check) {
    conf.namespace = slug(typeof opts.namespace === 'string' ? opts.namespace : (detectSite({})?.site || path.basename(process.cwd())));
    const base = opts.type || 'Task';
    conf.issueTypes = { default: base };
    if (opts['content-type']) conf.issueTypes.content = opts['content-type'];
    if (opts['code-type']) ['block', 'styles', 'fragment'].forEach((c) => { conf.issueTypes[c] = opts['code-type']; });
    conf.labels = [].concat(opts.label || []).filter((l) => typeof l === 'string' && l);
    if (opts.epic) conf.epic = String(opts.epic);
    if (opts.prefix) conf.summaryPrefix = String(opts.prefix);
    if (opts.reopen) conf.reopen = String(opts.reopen);
    conf.clientSeesJira = Boolean(opts['client-sees-jira']);
  }
  const wanted = [...new Set(Object.values(conf.issueTypes))];
  const missing = wanted.filter((w) => !names.some((n) => n.toLowerCase() === w.toLowerCase()));
  if (missing.length) throw new Error(`project ${project.key} has no issue type ${missing.join(', ')} (it has ${names.join(', ')}): pick one with --type`);

  // 3. fields Jira requires that the tickets don't fill (summary, description, labels, parent and
  // the issue type and project are filled; anything else needs a value in "fields")
  const filled = new Set(['summary', 'description', 'labels', 'project', 'issuetype', 'reporter', 'parent', 'components', ...Object.keys(conf.fields || {})]);
  const needs = [];
  for (const w of wanted) {
    const type = types.find((t) => t.name.toLowerCase() === w.toLowerCase());
    // eslint-disable-next-line no-await-in-loop -- a handful of issue types
    const fields = await client.fields(type.id);
    fields.filter((f) => f.required && !f.hasDefaultValue && !filled.has(f.fieldId || f.key)).forEach((f) => needs.push(`${w}: ${f.name} (${f.fieldId || f.key})`));
  }
  if (needs.length) log(`Jira requires fields the tickets don't fill; give each a value in ${CONFIG} "fields": ${needs.join('; ')}`);
  else log(`every required field of ${wanted.join(', ')} is filled`);

  if (!opts.check) {
    const out = {
      site: conf.site, api: conf.api, project: conf.project, namespace: conf.namespace, issueTypes: conf.issueTypes, labels: conf.labels, summaryPrefix: conf.summaryPrefix || '', epic: conf.epic, components: conf.components || {}, fields: conf.fields || {}, reopen: conf.reopen || null, clientSeesJira: conf.clientSeesJira,
    };
    if (!out.epic) delete out.epic;
    fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
    fs.writeFileSync(CONFIG, `${JSON.stringify(out, null, 2)}\n`);
    log(`wrote ${CONFIG} (no secrets: the token stays in ${creds.from})`);
    log(conf.namespace ? `each fix's ticket is labelled rr-${conf.namespace}-<fix>, as rr-${conf.namespace}-f1-01: another repository filing into ${conf.project} needs a namespace of its own (--namespace)` : `no namespace: each fix's ticket is labelled rr-<fix>, which another repository filing into ${conf.project} would share`);
    log(ensureLine('.hlxignore', 'review-rounds/', 'Edge Delivery Services serves every committed file it doesn\'t list'));
    log(ensureLine('.gitignore', 'review-rounds/*/inputs/', 'the client\'s emails, PDFs and screenshots stay out of git'));
  }
  return { conf, needs, types: names };
}

if (isMain(import.meta.url)) run(async () => { await setup(parseArgs(process.argv.slice(2), { repeat: true, flags: ['force', 'check', 'client-sees-jira'] }).opts); });
