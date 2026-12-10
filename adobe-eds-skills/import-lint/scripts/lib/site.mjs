// The site import-lint checks, and what it knows about it: the org and site, the hosts that are
// this site, legacy-redirects' legacy origins and renamed URLs, the folders to skip, the blocks the
// code has, and a read-only, paced client for Document Authoring's admin API.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DESKTOP_UA } from '../../../shared/script/script.mjs';
import { SIGN_IN } from '../../../shared/script/token.mjs';
import {
  SOURCE_COLUMNS, decodePath, pick, readRenamed, readRows, renamedIndex, sortSources,
} from '../../../shared/urls/urls.mjs';

export const DA = 'https://admin.da.live';
const NAME = /^[a-z0-9][a-z0-9._-]*$/i;

function readJson(file) {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file} isn't valid JSON: ${e.message}`);
  }
}

// org, site and ref: --org/--site/--ref, then EDS_ORG/EDS_SITE/EDS_REF, then .migration/project.json
// (sites.<name>.previewOrg/previewSite) or fstab.yaml's Document Authoring mountpoint, the order
// review-rounds uses; ref main. Also the block library's folder, from the site's libraryUrl
// (docs/library/ when it has none). null when nothing names the site.
export function detectSite(opts = {}, cwd = process.cwd()) {
  let org = opts.org || process.env.EDS_ORG;
  let site = opts.site || process.env.EDS_SITE;
  const pj = readJson(path.join(cwd, '.migration', 'project.json'));
  const entries = Object.values(pj?.sites || {}).filter((s) => s?.previewOrg && s?.previewSite);
  if (!org || !site) {
    const fits = entries.filter((s) => (!org || s.previewOrg === org) && (!site || s.previewSite === site));
    if (fits.length > 1) {
      throw new Error(`.migration/project.json names ${fits.length} sites (${fits.map((s) => s.previewSite).join(', ')}): pass --site`);
    }
    if (fits[0]) {
      org = org || fits[0].previewOrg;
      site = site || fits[0].previewSite;
    }
  }
  if (!org || !site) {
    const fstab = path.join(cwd, 'fstab.yaml');
    const m = fs.existsSync(fstab) && fs.readFileSync(fstab, 'utf8').match(/content\.da\.live\/([^/\s]+)\/([^/\s]+)/);
    if (m) {
      org = org || m[1];
      site = site || m[2];
    }
  }
  if (!org || !site) return null;
  for (const [label, value] of [['org', org], ['site', site]]) {
    if (!NAME.test(value)) throw new Error(`"${value}" isn't a Document Authoring ${label} name`);
  }
  const entry = entries.find((s) => s.previewOrg === org && s.previewSite === site);
  let library = 'docs/library/';
  if (entry?.libraryUrl) {
    try {
      const p = new URL(entry.libraryUrl).pathname.replace(/^\/+/, '');
      library = `${path.posix.dirname(p)}/`;
    } catch (e) {
      // keep the default
    }
  }
  return { org, site, ref: opts.ref || process.env.EDS_REF || 'main', library };
}

// A host that is this site: any branch's preview or live host (aem and the older hlx domains)
export function siteHost(host, { org, site }) {
  const h = String(host).toLowerCase();
  const tail = `--${site}--${org}.`.toLowerCase();
  return /\.(?:aem|hlx)\.(?:page|live)$/.test(h) && h.includes(tail) && /^[a-z0-9-]+--/.test(h);
}

// legacy-redirects' config: the legacy origins (sources), the renamed-URL file, the origins that
// are this site already (ownOrigins), and the redirects sheet's path in DA (sheet, /redirects.json
// by default). Empty, with the default sheet, when the project has no config.
export function legacyMap(cwd = process.cwd()) {
  const file = path.join(cwd, '.migration', 'redirects.config.json');
  const conf = readJson(file);
  const origin = (o) => {
    try {
      return new URL(o).origin;
    } catch (e) {
      return null;
    }
  };
  const sheetOf = (c) => `/${String(c?.sheet || '/redirects.json').replace(/^\/+/, '')}`;
  if (!conf) return { sources: [], renamed: renamedIndex([]), own: new Set(), file: null, sheet: sheetOf(null) };
  const sources = sortSources((Array.isArray(conf.sources) ? conf.sources : []).filter((s) => origin(s?.origin)));
  const renamedFile = typeof conf.renamed === 'string' && path.resolve(cwd, conf.renamed);
  const renamed = renamedIndex(renamedFile && fs.existsSync(renamedFile) ? readRenamed(renamedFile) : []);
  const own = new Set((Array.isArray(conf.ownOrigins) ? conf.ownOrigins : []).map(origin).filter(Boolean));
  return { sources, renamed, own, file: '.migration/redirects.config.json', sheet: sheetOf(conf) };
}

// The paths the redirects sheet sends somewhere: its Source column, as delivery matches it (decoded,
// case, ".html" and a trailing slash kept). The sheet in any form a DA sheet or workbook comes in.
export function redirectSources(text) {
  return new Set(readRows(text).map((row) => pick(row, SOURCE_COLUMNS)).filter(Boolean)
    .map((s) => {
      const v = String(s).trim();
      try {
        return decodePath(/^https?:\/\//i.test(v) ? new URL(v).pathname : v);
      } catch (e) {
        return v;
      }
    }));
}

// The folders a site's blocks live in: on the ref (origin/main) when this is a git repository that
// has it, else in the working tree, which can lag what's deployed; null when neither has blocks/
export function codeBlocks(cwd = process.cwd(), ref = 'origin/main') {
  const git = (args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  const sha = git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (sha.status === 0) {
    const ls = git(['ls-tree', '--name-only', ref, 'blocks/']);
    if (ls.status === 0 && ls.stdout.trim()) {
      const names = ls.stdout.split('\n').map((l) => l.trim().replace(/^blocks\//, '')).filter(Boolean);
      return { names: new Set(names), from: `${ref} (${sha.stdout.trim().slice(0, 7)})` };
    }
  }
  const dir = path.join(cwd, 'blocks');
  if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
    const names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    return { names: new Set(names), from: `the working tree's blocks/ (no ${ref} here)` };
  }
  return null;
}

const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

// Document Authoring's admin API, read-only: at most 8 requests a second (it allows about 10), and
// the token goes to admin.da.live and nowhere else
export function daClient(token, { waitMs = 125, timeoutMs = 15000 } = {}) {
  let next = 0;
  async function get(url, headers = {}) {
    if (new URL(url).origin !== DA) throw new Error(`${url} isn't Document Authoring's admin API`);
    const wait = Math.max(0, next - Date.now());
    next = Math.max(Date.now(), next) + waitMs;
    if (wait) await new Promise((r) => { setTimeout(r, wait); });
    let r;
    try {
      r = await fetch(url, {
        headers: { 'User-Agent': DESKTOP_UA, ...headers, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new Error(`Document Authoring didn't answer for ${new URL(url).pathname} (${e.name === 'TimeoutError' ? `no answer in ${timeoutMs / 1000} s` : e.message}). Nothing was written; try again, or check a smaller part with --path.`);
    }
    if (r.status === 401) throw new Error(`Document Authoring refused the sign-in (HTTP 401): it has expired. Sign in again: ${SIGN_IN}`);
    if (r.status === 403) throw new Error(`Document Authoring refused ${new URL(url).pathname} (HTTP 403): this account can't read that site`);
    return r;
  }
  // a long folder comes in pages: the response's da-continuation-token goes back as a request header
  // (not seen on folders of up to 58 entries, checked 2026-12-09)
  async function list(org, site, dir = '') {
    const url = `${DA}/list/${org}/${site}${dir ? `/${enc(dir)}` : ''}`;
    const entries = [];
    let continuation;
    do {
      // eslint-disable-next-line no-await-in-loop
      const r = await get(url, continuation ? { 'da-continuation-token': continuation } : {});
      if (!r.ok) throw new Error(`Document Authoring couldn't list /${dir} (HTTP ${r.status})`);
      // eslint-disable-next-line no-await-in-loop
      const page = await r.json();
      if (!Array.isArray(page)) throw new Error(`Document Authoring's list of /${dir} isn't a list`);
      entries.push(...page);
      continuation = r.headers.get('da-continuation-token');
    } while (continuation && entries.length < 100000);
    return entries;
  }
  async function source(org, site, file) {
    const r = await get(`${DA}/source/${org}/${site}/${enc(file)}`);
    if (!r.ok) throw new Error(`Document Authoring couldn't read ${file} (HTTP ${r.status})`);
    return r.text();
  }
  return { get, list, source };
}

// Every document and file of the site, folder by folder, skipping folders that start with "." (the
// images each document keeps beside it, the configuration) and the skipped prefixes. Documents are
// "a/b.html"; files are everything else with an extension.
export async function readTree(da, org, site, { skip = [] } = {}) {
  const docs = [];
  const files = [];
  const queue = [''];
  while (queue.length) {
    const dir = queue.shift();
    // eslint-disable-next-line no-await-in-loop
    const entries = await da.list(org, site, dir);
    for (const e of entries) {
      const name = typeof e?.name === 'string' ? e.name : '';
      if (!name || name.startsWith('.') || name.includes('/')) continue;
      const rel = dir ? `${dir}/${name}` : name;
      if (!e.ext) {
        if (!skip.some((s) => `${rel}/`.startsWith(s))) queue.push(rel);
      } else if (String(e.ext).toLowerCase() === 'html') {
        docs.push(`${rel}.html`);
      } else {
        files.push(`${rel}.${e.ext}`);
      }
    }
  }
  return { docs: docs.sort(), files: files.sort() };
}
