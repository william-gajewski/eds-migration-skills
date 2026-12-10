// Shared helpers for legacy-redirects: the site and its redirects config, rate-limited fetches and
// path handling, plus the plumbing in shared/script/ (arguments, the sign-in token, a pool).
import fs from 'node:fs';
import path from 'node:path';
import { DESKTOP_UA, parseArgs as parse } from '../../../shared/script/script.mjs';
import { readRenamed } from '../../../shared/urls/urls.mjs';

export { isMain, pool, run } from '../../../shared/script/script.mjs';
export { loadToken } from '../../../shared/script/token.mjs';

export const UA = { 'User-Agent': DESKTOP_UA };

// A key given more than once (--prefix, --list, --urls) collects its values in an array
export const parseArgs = (argv) => parse(argv, { repeat: true });

// org/site/ref from --org/--site/--ref, the config file, EDS_ORG/EDS_SITE, .migration/project.json
// or fstab.yaml
export function detectSite(opts = {}, conf = {}) {
  let org = opts.org || conf.org || process.env.EDS_ORG;
  let site = opts.site || conf.site || process.env.EDS_SITE;
  const ref = opts.ref || conf.ref || process.env.EDS_REF || 'main';
  if (!org || !site) {
    const pj = path.join(process.cwd(), '.migration', 'project.json');
    if (fs.existsSync(pj)) {
      const s = Object.values(JSON.parse(fs.readFileSync(pj, 'utf8')).sites || {}).find((x) => x.previewOrg && x.previewSite);
      if (s) { org = org || s.previewOrg; site = site || s.previewSite; }
    }
  }
  if (!org || !site) {
    const fstab = path.join(process.cwd(), 'fstab.yaml');
    const m = fs.existsSync(fstab) && fs.readFileSync(fstab, 'utf8').match(/content\.da\.live\/([^/\s]+)\/([^/\s]+)/);
    if (m) { org = org || m[1]; site = site || m[2]; }
  }
  if (!org || !site) throw new Error('Unknown site: pass --org and --site, or put them in the config.');
  return {
    org, site, ref, live: `https://${ref}--${site}--${org}.aem.live`, preview: `https://${ref}--${site}--${org}.aem.page`,
  };
}

// The project's redirects config: --config, else .migration/redirects.config.json
export function loadConf(opts = {}) {
  const file = opts.config || path.join(process.cwd(), '.migration', 'redirects.config.json');
  if (!fs.existsSync(file)) {
    const e = new Error(`No redirects config at ${file}. Create one with init.mjs --source <legacy origin>, or pass --config <file>.`);
    e.code = 'NO_CONFIG';
    throw e;
  }
  const conf = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(conf.sources) || !conf.sources.length) throw new Error(`${file}: "sources" needs at least one { "prefix": "", "origin": "https://..." }`);
  conf.sources = [...conf.sources].sort((a, b) => (b.prefix || '').length - (a.prefix || '').length);
  conf.fragments = conf.fragments || [];
  conf.sheets = (conf.sheets || []).map((s) => (typeof s === 'string' ? { path: s } : s));
  // a forced row is "path": "destination", or "path": { "to": "destination", "why": "..." }
  const force = Object.entries(conf.force || {});
  const bad = force.filter(([, v]) => typeof (typeof v === 'string' ? v : v?.to) !== 'string');
  if (bad.length) throw new Error(`${file}: "force" needs "path": "destination" or { "to": "destination", "why": "..." } (${bad.map(([k]) => k).join(', ')})`);
  conf.forceWhy = Object.fromEntries(force.filter(([, v]) => v?.why).map(([k, v]) => [k, v.why]));
  conf.force = Object.fromEntries(force.map(([k, v]) => [k, typeof v === 'string' ? v : v.to]));
  conf.ignore = (conf.ignore || ['^/(modals|fragments)/']).map((r) => new RegExp(r));
  conf.sheet = conf.sheet || '/redirects.json';
  // legacy URLs whose path changed in the import (/About_Us.html is /about-us here): a file that
  // renamed.mjs writes, its path relative to the project root
  if (conf.renamed !== undefined && typeof conf.renamed !== 'string') throw new Error(`${file}: "renamed" is the path of the renamed-URL file, e.g. ".migration/renamed.json"`);
  const renamedFile = conf.renamed && path.resolve(process.cwd(), conf.renamed);
  if (renamedFile && !fs.existsSync(renamedFile)) throw new Error(`${file}: "renamed" names ${renamedFile}, which doesn't exist. Run renamed.mjs from the project root, or fix the path.`);
  conf.renamedRows = renamedFile ? readRenamed(renamedFile) : [];
  // origins that serve this site once it goes live, when one of them is a legacy origin now (the
  // production domain): rows that point there loop or 404 after the cutover
  const cut = conf.cutoverOrigins ?? [];
  if (!Array.isArray(cut) || cut.some((o) => !/^https?:\/\/[^/;\\]+/.test(String(o)))) throw new Error(`${file}: "cutoverOrigins" needs origins, e.g. ["https://www.acme.example"]`);
  conf.cutoverOrigins = cut.map((o) => new URL(o).origin);
  conf.file = file;
  return conf;
}

// A sheet's rows, whether DA holds it as one sheet or as a workbook with one tab
export const rowsOf = (j) => {
  const rows = Array.isArray(j?.data) ? j.data : j?.data?.data;
  return Array.isArray(rows) ? rows : [];
};

export const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// The admin API allows 10 requests a second per project, aem.live and aem.page 200 a second from
// one IP per host (https://www.aem.live/docs/limits); beyond that they answer 429 (the admin API
// with x-retry-after, in seconds). Space the calls out, and on a 429 wait and try again.
function limiter(rate, tries = 5) {
  let slot = 0;
  return async (url, init = {}) => {
    for (let attempt = 1; ; attempt += 1) {
      const now = Date.now();
      const at = Math.max(now, slot);
      slot = at + 1000 / rate;
      if (at > now) await sleep(at - now);
      const res = await fetch(url, init);
      if (res.status !== 429 || attempt >= tries) return res;
      if (res.body?.cancel) res.body.cancel();
      const wait = Number(res.headers.get('x-retry-after') || res.headers.get('retry-after')) || 2 ** attempt;
      await sleep(Math.min(wait, 90) * 1000 + 250);
    }
  };
}
export const adminFetch = limiter(8);
export const siteFetch = limiter(100); // half the delivery limit: other tools may be running too

// A path from the config or the query index, tidied: decoded, no .html, no trailing slash ("/"
// stays). Links and rows aren't tidied: delivery matches them exactly, so /x.html and /x/ are
// other paths than /x (decodePath in shared/urls keeps them as written).
export const normPath = (p) => {
  let x = p;
  try { x = decodeURI(p); } catch (e) { /* keep as is */ }
  return x.replace(/\.html$/, '').replace(/\/+$/, '') || '/';
};

export const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
export const iso = (d) => (d ? new Date(d).toISOString().slice(0, 16).replace('T', ' ') : '-');
