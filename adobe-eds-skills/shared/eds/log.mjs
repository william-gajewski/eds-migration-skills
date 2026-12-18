// The site's audit log in the admin API, and what it says about each path: progress-report reads it
// for what happened in a span, project-outtake's facts.mjs for what's published now.
//
// GET admin.hlx.page/log/{org}/{site}/{ref} needs the author role or higher on the site
// (basic_author lacks log:read). Entries come oldest first, 1,000 a page, with links.next until
// the end; the ref in the URL doesn't filter them. A bulk preview or publish logs one entry with
// paths[] and then one entry per path: the bulk entry counts only for paths without an entry of
// their own within 15 minutes. A folder's index document (/x/index) is its folder (/x/), as
// delivery and the query index write it.
//
// No packages; Node 18 or later. Requests go through shared/script/fetch.mjs; the token goes to
// admin.hlx.page and nowhere else, and is never printed.
import { pacedFetch } from '../script/fetch.mjs';
import { DESKTOP_UA } from '../script/script.mjs';
import { kindOf } from '../urls/urls.mjs';

const ADMIN = 'https://admin.hlx.page';

export const folderPath = (p) => String(p).replace(/(^|\/)index$/, '$1') || '/';

// the log from `from` to `to` (Dates): { entries, source } or { error }. The token goes as a bearer
// token, else (on a 401) as x-auth-token, the admin API's own login.
export async function readLog({
  org, site, ref = 'main', from, to, token, onPage,
}) {
  if (!token) return { error: 'no sign-in' };
  let url = `${ADMIN}/log/${org}/${site}/${ref}?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`;
  let auth = { Authorization: `Bearer ${token}` };
  const entries = [];
  while (url) {
    if (new URL(url).origin !== ADMIN) return { error: `the audit log pointed to ${new URL(url).origin}: not followed` };
    let r;
    try {
      r = await pacedFetch(url, { headers: { 'User-Agent': DESKTOP_UA, ...auth }, timeoutMs: 60000 });
    } catch (e) {
      return { error: `the audit log didn't answer (${e.name === 'TimeoutError' ? 'timeout' : (e.cause?.code || e.message)})` };
    }
    if (r.status === 401 && auth.Authorization) { auth = { 'x-auth-token': token }; continue; }
    if (r.status === 401) return { error: 'the sign-in was refused (expired?): sign in again' };
    if (r.status === 403) return { error: 'this sign-in can\'t read the site\'s audit log: it needs the author role or higher on the site (basic_author lacks log:read)' };
    if (r.status === 404) return { error: `the admin API doesn't know ${org}/${site}` };
    if (!r.ok) return { error: `the audit log answered ${r.status}` };
    let j;
    try { j = await r.json(); } catch (e) { return { error: 'the audit log answered with something other than JSON' }; }
    entries.push(...(j?.entries || []));
    if (onPage) onPage(entries.length);
    url = j?.links?.next || null;
  }
  return { entries, source: 'the admin API' };
}

// each path's preview and publish actions, oldest first: Map(path => [{ t, route ('preview' or
// 'live'), method (POST, or DELETE to unpublish or delete), user, bulk? }]). Failed requests
// don't count.
export function pathActions(entries = []) {
  const ok = (e) => !e.status || (e.status >= 200 && e.status < 300);
  const byPath = new Map();
  const bulk = [];
  const add = (x) => {
    if (!byPath.has(x.path)) byPath.set(x.path, []);
    byPath.get(x.path).push(x);
  };
  entries.forEach((e) => {
    if (!e || !ok(e) || (e.route !== 'preview' && e.route !== 'live')) return;
    const t = Number(e.timestamp);
    const method = e.method === 'DELETE' ? 'DELETE' : 'POST';
    if (Array.isArray(e.paths) && e.paths.length) {
      bulk.push({
        t, route: e.route, method, user: e.user, paths: e.paths.filter((p) => typeof p === 'string').map(folderPath),
      });
    } else if (e.path) {
      add({
        t, route: e.route, method, user: e.user, path: folderPath(e.path),
      });
    }
  });
  bulk.forEach((b) => b.paths.forEach((p) => {
    const own = (byPath.get(p) || []).some((x) => x.route === b.route && x.method === b.method && Math.abs(x.t - b.t) < 15 * 60000);
    if (!own) {
      add({
        t: b.t, route: b.route, method: b.method, user: b.user, path: p, bulk: true,
      });
    }
  }));
  byPath.forEach((list) => list.sort((a, b) => a.t - b.t));
  return byPath;
}

// whether a path's last live action before `t` was a publish
export const liveAt = (actions, t = Infinity) => actions.filter((x) => x.route === 'live' && x.t < t).pop()?.method === 'POST';

// its first publication, or null
export const firstPublished = (actions) => actions.find((x) => x.route === 'live' && x.method === 'POST') || null;

// the preview still waiting for a publish at `end`: the last preview before `end`, when the path
// was previewed from `start` on and not published in that time, and no publish and no delete came
// after that preview. Else null. Actions oldest first, as pathActions gives them.
export function waitingOnPreview(actions, start = -Infinity, end = Infinity) {
  const upTo = actions.filter((x) => x.t < end);
  const isPreview = (x) => x.route === 'preview' && x.method !== 'DELETE';
  const isPublish = (x) => x.route === 'live' && x.method === 'POST';
  const isDelete = (x) => x.route === 'preview' && x.method === 'DELETE';
  const during = upTo.filter((x) => x.t >= start);
  if (!during.some(isPreview) || during.some(isPublish)) return null;
  const last = upTo.filter(isPreview).pop();
  return upTo.some((x) => x.t > last.t && (isPublish(x) || isDelete(x))) ? null : last;
}

// what the log and the query index say is published, each path once, with its kind:
// [{ path, kind, inLog, inIndex, first }]. inLog: the log's last live action is a publish. A path
// the log saw unpublished that the index still lists stays in, with inLog false: a check on live
// settles it.
export function published({ byPath = new Map(), indexPaths = [], at = Infinity } = {}) {
  const out = new Map();
  byPath.forEach((actions, p) => {
    if (liveAt(actions, at)) {
      out.set(p, {
        path: p, inLog: true, inIndex: false, first: firstPublished(actions),
      });
    }
  });
  indexPaths.forEach((raw) => {
    const p = folderPath(raw);
    const x = out.get(p) || {
      path: p, inLog: false, inIndex: false, first: byPath.has(p) ? firstPublished(byPath.get(p)) : null,
    };
    x.inIndex = true;
    out.set(p, x);
  });
  return [...out.values()].map((x) => ({ ...x, kind: kindOf(x.path) }));
}

// the query index's paths the log has no action for: pages published before the log's history
// (or a log that doesn't reach back); folders written as folders, each once
export const notInLog = (indexPaths = [], byPath = new Map()) => [...new Set(indexPaths.map(folderPath))]
  .filter((p) => !byPath.has(p));

// who made a log entry or a commit, from a team list ("@ours.example", "someone@client.example",
// "+login@users.noreply.github.com"): { who, domain }. who is ours or others; unassigned without a
// team list, system for a sign-in that isn't an address, unknown for none. "@domain" and
// "+login@..." match the end of an address, anything else the whole address. A GitHub noreply
// address keeps its login: it's public, and it's what a team list needs to match commits made with
// it.
export function whoFrom(team = []) {
  const list = team.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  const isOurs = (e) => list.some((t) => (t.startsWith('@') || t.startsWith('+') ? e.endsWith(t) : e === t));
  return (email) => {
    const e = String(email || '').trim().toLowerCase().replace(/^<|>$/g, '');
    if (!e) return { who: 'unknown', domain: '-' };
    if (!e.includes('@')) return { who: 'system', domain: e.slice(0, 40) };
    const noreply = e.match(/^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/);
    const domain = noreply ? `+${noreply[1]}@users.noreply.github.com` : e.split('@').pop();
    if (!list.length) return { who: 'unassigned', domain };
    return { who: isOurs(e) ? 'ours' : 'others', domain };
  };
}
