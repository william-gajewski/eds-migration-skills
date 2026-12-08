// Jira Cloud for review-rounds: the sign-in (never printed), the project's Jira settings
// (.migration/jira.json), a small REST client (API v3) and Atlassian Document Format, the rich text
// Jira Cloud's descriptions and comments are written in.
//
// The sign-in: JIRA_EMAIL and JIRA_API_TOKEN, else the file JIRA_CREDENTIALS_FILE names, else
// ~/.jira/credentials.json, written as { "email": "...", "token": "..." } ("apiToken" works too).
// A classic API token works against the site (https://<team>.atlassian.net); a token with scopes
// only through Atlassian's API gateway (https://api.atlassian.com/ex/jira/<cloudId>), which setup.mjs
// finds and records as "api".
//
// No packages; Node 18 or later.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// the home folder is read when it's needed, so a test can point it elsewhere
const credentialsFile = () => path.join(os.homedir(), '.jira', 'credentials.json');
export const CONFIG = '.migration/jira.json';

// The fields a ticket gets from review-rounds itself (priority where the fix has one). Anything else
// Jira requires needs a value in the settings' "fields".
export const FILLED_FIELDS = ['summary', 'description', 'labels', 'project', 'issuetype', 'reporter', 'parent', 'components', 'priority'];

// The user agent of every request to Atlassian. Not DESKTOP_UA, which the other skills send: Jira
// Cloud's XSRF check refuses a POST that carries a browser's user agent with 403 "XSRF check
// failed", X-Atlassian-Token or not (checked 2026-12-03). Like DESKTOP_UA it names no person.
export const JIRA_UA = 'review-rounds';

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// ---- the sign-in ----

export function loadCredentials({ optional = false } = {}) {
  const env = process.env;
  if (env.JIRA_EMAIL && env.JIRA_API_TOKEN) return { email: env.JIRA_EMAIL, token: env.JIRA_API_TOKEN, from: 'JIRA_EMAIL and JIRA_API_TOKEN' };
  const CREDENTIALS = credentialsFile();
  const files = [env.JIRA_CREDENTIALS_FILE, CREDENTIALS].filter(Boolean);
  for (const file of files) {
    let j = null;
    try {
      j = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      // missing or unreadable: try the next place
    }
    // "token", or "apiToken" / "api_token" as other Jira tools write it
    const token = j && [j.token, j.apiToken, j.api_token].find((t) => typeof t === 'string' && t);
    if (j && typeof j.email === 'string' && j.email && token) return { email: j.email, token, from: file };
  }
  if (optional) return null;
  throw new Error(`No Jira sign-in. Create an API token (id.atlassian.com, Security, API tokens) and write ${CREDENTIALS} as { "email": "<your Atlassian email>", "token": "<the token>" }, or set JIRA_EMAIL and JIRA_API_TOKEN. Don't paste a token into a chat.`);
}

// ---- the project's settings ----

// The token goes only to Atlassian: a Jira Cloud site (https://<team>.atlassian.net), and for a token
// with scopes Atlassian's gateway. A typo'd or foreign host in the settings never receives it.
export function checkHosts(site, api, where = 'the settings') {
  let s;
  try { s = new URL(String(site || '')); } catch (e) { s = null; }
  if (!s || s.protocol !== 'https:' || !/^[a-z0-9-]+\.atlassian\.net$/i.test(s.host)) {
    throw new Error(`${where}: "site" must be a Jira Cloud site, https://<team>.atlassian.net (got ${site || 'nothing'})`);
  }
  if (api && String(api).replace(/\/+$/, '') !== s.origin && !/^https:\/\/api\.atlassian\.com\/ex\/jira\/[0-9a-z-]+$/i.test(String(api).replace(/\/+$/, ''))) {
    throw new Error(`${where}: "api" must be the site or https://api.atlassian.com/ex/jira/<cloudId> (got ${api})`);
  }
}

// .migration/jira.json: { site, api?, project, namespace, issueTypes: { default, <class> }, labels,
// summaryPrefix, epic, components: { <class>: name }, fields: { <fieldId>: value }, reopen,
// clientSeesJira }
export function loadConfig({ file = CONFIG, optional = false } = {}) {
  if (!fs.existsSync(file)) {
    if (optional) return null;
    throw new Error(`No Jira settings at ${file}: run setup.mjs --site https://<team>.atlassian.net --project <KEY> first.`);
  }
  let c;
  try {
    c = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file} isn't valid JSON: ${e.message}`);
  }
  checkHosts(c.site, c.api, file);
  if (!/^[A-Z][A-Z0-9_]+$/.test(String(c.project || ''))) throw new Error(`${file}: "project" must be a project key, e.g. WEB`);
  if (c.namespace && !/^[a-z0-9][a-z0-9-]{0,39}$/.test(String(c.namespace))) throw new Error(`${file}: "namespace" must be lowercase letters, digits and dashes, e.g. www`);
  return {
    namespace: '',
    issueTypes: { default: 'Task' },
    labels: [],
    summaryPrefix: '',
    components: {},
    fields: {},
    reopen: null,
    clientSeesJira: false,
    ...c,
    site: new URL(c.site).origin,
    api: c.api ? String(c.api).replace(/\/+$/, '') : new URL(c.site).origin,
    file,
  };
}

// ---- Atlassian Document Format ----

const inline = (x) => (typeof x === 'string' ? { type: 'text', text: x } : x);
const nonEmpty = (n) => n && !(n.type === 'text' && !n.text);

export const adf = {
  doc: (...content) => ({ type: 'doc', version: 1, content: content.flat().filter(Boolean) }),
  p: (...parts) => {
    const content = parts.flat().filter((x) => x !== null && x !== undefined && x !== '').map(inline).filter(nonEmpty);
    return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
  },
  h: (level, text) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: String(text) }] }),
  ul: (items) => ({ type: 'bulletList', content: items.map((i) => ({ type: 'listItem', content: [adf.p(...[].concat(i))] })) }),
  quote: (...paras) => ({ type: 'blockquote', content: paras.flat().map((x) => (typeof x === 'string' ? adf.p(x) : x)) }),
  text: (text, marks) => ({ type: 'text', text: String(text), ...(marks ? { marks } : {}) }),
  link: (text, href) => ({ type: 'text', text: String(text), marks: [{ type: 'link', attrs: { href } }] }),
  code: (text) => ({ type: 'text', text: String(text), marks: [{ type: 'code' }] }),
};

// The plain text of an ADF document, for dry runs and tests: a line per paragraph or heading
export function adfText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text;
  return (node.content || []).map(adfText).join(['paragraph', 'heading'].includes(node.type) ? '' : '\n');
}

// ---- the REST client ----

class JiraError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

// What Jira said was wrong, without anything from the request
function explain(status, body) {
  const j = typeof body === 'object' && body ? body : {};
  // a short answer that isn't JSON, as "XSRF check failed"; never a page of HTML
  const said = typeof body === 'string' && !body.includes('<') ? body.trim().slice(0, 200) : '';
  const msgs = [...(j.errorMessages || []), ...Object.entries(j.errors || {}).map(([k, v]) => `${k}: ${v}`), said].filter(Boolean);
  const hint = /XSRF/i.test(said) ? 'Jira refuses a write sent with a browser\'s user agent: send JIRA_UA' : {
    401: 'the sign-in was refused: the token may have expired, or it has scopes and the API base needs to be the gateway (run setup.mjs again)',
    403: 'the account may not do this in the project (Browse, Create, Edit, Transition, Attach, Comment permissions)',
    404: 'not found, or not visible to the account',
  }[status];
  return [msgs.join('; '), hint].filter(Boolean).join(' / ') || `HTTP ${status}`;
}

export function jiraClient(conf, creds, { retries = 3 } = {}) {
  const auth = `Basic ${Buffer.from(`${creds.email}:${creds.token}`).toString('base64')}`;
  const base = conf.api || conf.site;

  checkHosts(conf.site, base);
  async function req(method, apiPath, { json, form, headers = {}, ok = [200, 201, 204] } = {}) {
    if (!String(apiPath).startsWith('/rest/')) throw new Error(`not a Jira REST path: ${apiPath}`);
    const url = `${base}${apiPath}`;
    for (let attempt = 1; ; attempt += 1) {
      const init = {
        method,
        headers: {
          Authorization: auth, Accept: 'application/json', 'User-Agent': JIRA_UA, ...headers,
        },
      };
      if (json !== undefined) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(json);
      } else if (form) init.body = form;
      // no answer at all (DNS, network, proxy): say where, without the request's headers
      const res = await fetch(url, init).catch((e) => { throw new JiraError(0, `Jira ${method} ${apiPath}: no answer from ${new URL(base).host} (${e.cause?.code || e.message})`); });
      if (res.status === 429 && attempt <= retries) {
        if (res.body?.cancel) res.body.cancel();
        const wait = Number(res.headers.get('retry-after')) || 2 ** attempt;
        await sleep(Math.min(wait, 60) * 1000);
        continue; // eslint-disable-line no-continue
      }
      const text = res.status === 204 ? '' : await res.text();
      let body = text;
      try { body = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
      if (!ok.includes(res.status)) throw new JiraError(res.status, `Jira ${method} ${apiPath}: ${res.status}, ${explain(res.status, body)}`, body);
      return body;
    }
  }

  const project = encodeURIComponent(conf.project);
  return {
    req,
    myself: () => req('GET', '/rest/api/3/myself'),
    project: () => req('GET', `/rest/api/3/project/${project}`),
    // the issue types one can create in the project, then the fields of one of them
    async issueTypes() {
      const out = [];
      for (let startAt = 0; ;) {
        const j = await req('GET', `/rest/api/3/issue/createmeta/${project}/issuetypes?startAt=${startAt}&maxResults=50`);
        const list = j?.issueTypes || j?.values || [];
        out.push(...list);
        startAt += list.length;
        if (!list.length || startAt >= (j?.total ?? 0)) return out;
      }
    },
    async fields(issueTypeId) {
      const out = [];
      for (let startAt = 0; ;) {
        const j = await req('GET', `/rest/api/3/issue/createmeta/${project}/issuetypes/${encodeURIComponent(issueTypeId)}?startAt=${startAt}&maxResults=50`);
        const list = j?.fields || j?.values || [];
        out.push(...list);
        startAt += list.length;
        if (!list.length || startAt >= (j?.total ?? 0)) return out;
      }
    },
    // the enhanced search; its pages come by nextPageToken, which has been seen to repeat
    async search(jql, fields = ['summary', 'status', 'labels']) {
      const out = [];
      const seen = new Set();
      let nextPageToken = null;
      for (;;) {
        const j = await req('POST', '/rest/api/3/search/jql', { json: { jql, fields, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) } });
        out.push(...(j?.issues || []));
        nextPageToken = j?.nextPageToken || null;
        if (j?.isLast || !nextPageToken || seen.has(nextPageToken) || !(j?.issues || []).length) return out;
        seen.add(nextPageToken);
      }
    },
    issue: (key, fields = []) => req('GET', `/rest/api/3/issue/${encodeURIComponent(key)}${fields.length ? `?fields=${fields.join(',')}` : ''}`),
    // every comment on an issue, oldest first
    async comments(key) {
      const out = [];
      for (let startAt = 0; ;) {
        const j = await req('GET', `/rest/api/3/issue/${encodeURIComponent(key)}/comment?startAt=${startAt}&maxResults=100`);
        const list = j?.comments || [];
        out.push(...list);
        startAt += list.length;
        if (!list.length || startAt >= (j?.total ?? 0)) return out;
      }
    },
    create: (fields) => req('POST', '/rest/api/3/issue', { json: { fields } }),
    edit: (key, body) => req('PUT', `/rest/api/3/issue/${encodeURIComponent(key)}`, { json: body }),
    comment: (key, doc) => req('POST', `/rest/api/3/issue/${encodeURIComponent(key)}/comment`, { json: { body: doc } }),
    // a local file, as multipart field "file", under its own name or `name`; Jira wants the no-check
    // header against CSRF
    async attach(key, file, name = path.basename(file)) {
      const form = new FormData();
      form.append('file', new Blob([fs.readFileSync(file)]), name);
      return req('POST', `/rest/api/3/issue/${encodeURIComponent(key)}/attachments`, { form, headers: { 'X-Atlassian-Token': 'no-check' } });
    },
    transitions: (key) => req('GET', `/rest/api/3/issue/${encodeURIComponent(key)}/transitions`).then((j) => j?.transitions || []),
    transition: (key, id) => req('POST', `/rest/api/3/issue/${encodeURIComponent(key)}/transitions`, { json: { transition: { id: String(id) } } }),
  };
}

// The issue's browse URL on the site
export const browseUrl = (conf, key) => `${conf.site}/browse/${key}`;

// The transition that reopens a ticket: the settings' "reopen", by name, else the first one to a To
// Do status. null when there's none, and noReopen says so.
export const reopenTransition = (transitions, name) => (name
  ? transitions.find((t) => t.name.toLowerCase() === String(name).toLowerCase())
  : transitions.find((t) => t.to?.statusCategory?.key === 'new')) || null;
export const noReopen = (key, transitions, name) => `${key}: no ${name ? `"${name}"` : 'To Do'} transition (it has ${transitions.map((t) => t.name).join(', ') || 'none'}); set "reopen" in ${CONFIG}`;
