// List the DA organizations and sites available to the signed-in user.
// usage: node projects.mjs
//   writes the accessible org/site list to stdout; reads DA only and never prints the token.
import { DESKTOP_UA, isMain, run } from '../../shared/script/script.mjs';
import { loadToken } from '../../shared/script/token.mjs';

const API = 'https://admin.da.live';
const WAIT_MS = 125;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function list(url, token) {
  const entries = [];
  let continuation;
  do {
    const headers = { Authorization: `Bearer ${token}` };
    if (continuation) headers['da-continuation-token'] = continuation;
    const response = await fetch(url, { headers: { 'User-Agent': DESKTOP_UA, ...headers } });
    if (response.status === 401 || response.status === 403) {
      throw new Error(`DA rejected access to ${new URL(url).pathname} (HTTP ${response.status}). Sign in again or confirm access to this organization.`);
    }
    if (!response.ok) throw new Error(`DA list request failed for ${new URL(url).pathname} (HTTP ${response.status}).`);
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error(`DA returned an unexpected list for ${new URL(url).pathname}.`);
    entries.push(...page);
    continuation = response.headers.get('da-continuation-token');
    if (continuation) await sleep(WAIT_MS);
  } while (continuation);
  return entries;
}

export async function listProjects({ token = loadToken(), log = console.log } = {}) {
  const orgs = await list(`${API}/list`, token);
  const projects = [];
  for (const org of orgs) {
    if (typeof org?.name !== 'string' || !org.name || org.name.includes('/')) continue;
    await sleep(WAIT_MS);
    const entries = await list(`${API}/list/${encodeURIComponent(org.name)}`, token);
    for (const entry of entries) {
      if (entry?.ext || typeof entry?.name !== 'string' || !entry.name || entry.name.includes('/')) continue;
      projects.push({ org: org.name, site: entry.name });
    }
  }
  projects.sort((a, b) => `${a.org}/${a.site}`.localeCompare(`${b.org}/${b.site}`));
  if (!projects.length) {
    log('No DA sites were found for this account.');
  } else {
    log(`Accessible DA projects (${projects.length}):`);
    projects.forEach(({ org, site }, i) => log(`${i + 1}. ${org}/${site}`));
  }
  return projects;
}

if (isMain(import.meta.url)) run(() => listProjects());
