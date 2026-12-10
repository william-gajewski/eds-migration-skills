// Review rounds in a project: where their files are, the items and fixes Claude writes, the record
// that ties items to fixes and fixes to tickets (.migration/review-log.json), and the site: our
// path for a page the client names, the blocks on a page, and the pages that use a block.
//
// A round lives in review-rounds/round-NN/: inputs/ (the client's email, PDFs and screenshots, kept
// out of git), items.json (one entry per point the client made), fixes.json (the changes that
// answer them), and what the scripts write: items.md, plan.md and plan.json, reply.md and
// summary.json. verify.mjs's reports, verify-<date>.md, sit beside the rounds.
//
// No packages; Node 18 or later.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DESKTOP_UA, pool } from '../../../shared/script/script.mjs';
import {
  decodePath, ourPathFor, readRenamed, renamedIndex, sortSources,
} from '../../../shared/urls/urls.mjs';

export {
  isMain, parseArgs, pool, run,
} from '../../../shared/script/script.mjs';

export const ROOT = 'review-rounds';
// paths with forward slashes: Node takes them on Windows too, and messages and reports read the same
export const LOG = '.migration/review-log.json';

// Who fixes it, and where: these become tickets
export const TICKET_CLASSES = ['content', 'block', 'styles', 'fragment'];
// Why not: these get a line in the client's reply, and no ticket
const OTHER_CLASSES = ['as-is', 'out-of-scope', 'platform', 'question', 'not-reproduced'];
export const CLASSES = [...TICKET_CLASSES, ...OTHER_CLASSES];

export const pad = (n) => String(n).padStart(2, '0');
export const roundDir = (n) => `${ROOT}/round-${pad(n)}`;
export const today = () => new Date().toISOString().slice(0, 10);

// ---- files ----

export function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file} isn't valid JSON: ${e.message}`);
  }
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

export function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`);
}

export function rounds() {
  if (!fs.existsSync(ROOT)) return [];
  return fs.readdirSync(ROOT).map((d) => d.match(/^round-(\d+)$/)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => a - b);
}

// --round N, else the latest round
export function pickRound(opts = {}) {
  if (opts.round !== undefined && opts.round !== true) {
    const n = Number(opts.round);
    if (!Number.isInteger(n) || n < 1) throw new Error(`--round ${opts.round}: expected a round number`);
    return n;
  }
  const all = rounds();
  if (!all.length) throw new Error(`No rounds in ${ROOT}/: start one with round.mjs --new`);
  return all[all.length - 1];
}

export function loadRound(n) {
  const dir = roundDir(n);
  const items = readJson(`${dir}/items.json`, null);
  if (!items) throw new Error(`${dir}/items.json is missing: start the round with round.mjs --new, then write the items`);
  if (!Array.isArray(items.items)) throw new Error(`${dir}/items.json: expected { "items": [...] }`);
  const fixes = readJson(`${dir}/fixes.json`, { fixes: [] });
  if (!Array.isArray(fixes.fixes)) throw new Error(`${dir}/fixes.json: expected { "fixes": [...] }`);
  return {
    n, dir, items, fixes,
  };
}

// The record of every round's items and fixes, and each fix's ticket
export function loadLog() {
  const log = readJson(LOG, { items: {}, fixes: {} });
  log.items = log.items || {};
  log.fixes = log.fixes || {};
  return log;
}

// Whether a fix's last check passed for an item, or for every item it has now. verify.mjs records
// the items a check covered: a point the client raised again after it isn't fixed by it.
export const passedFor = (fix, itemId) => fix?.verified?.result === 'pass' && (fix.verified.items || []).includes(itemId);
export const passedAll = (fix) => (fix?.items || []).every((id) => passedFor(fix, id)) && fix?.verified?.result === 'pass';

// ---- items ----

// A point's identity: the page and the words. The same point from another reviewer, or again in a
// later round, gets the same key.
export const normText = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const itemKey = (pathName, quote) => crypto.createHash('sha1').update(`${pathName || ''}\n${normText(quote)}`).digest('hex').slice(0, 10);

// What's wrong with the triage of a round, before tickets can be planned
export function checkTriage(round, log) {
  const problems = [];
  const fixIds = new Set();
  round.fixes.fixes.forEach((f, i) => {
    const where = `fixes.json #${i + 1}${f.id ? ` (${f.id})` : ''}`;
    if (!/^F\d+-\d+$/.test(String(f.id || ''))) problems.push(`${where}: "id" must look like F${round.n}-01`);
    else if (fixIds.has(f.id)) problems.push(`${where}: the id is used twice`);
    else if (log.fixes[f.id] && log.fixes[f.id].round !== round.n) problems.push(`${where}: ${f.id} is a fix from round ${log.fixes[f.id].round}; to add items to it, give the items "fix": "${f.id}" and leave it out of this round's fixes.json`);
    fixIds.add(f.id);
    if (!TICKET_CLASSES.includes(f.class)) problems.push(`${where}: "class" must be one of ${TICKET_CLASSES.join(', ')}`);
    if (!f.title) problems.push(`${where}: "title" is missing (the ticket's summary)`);
    if (!f.change) problems.push(`${where}: "change" is missing (what to do)`);
    if (f.class === 'block' && !f.block) problems.push(`${where}: a block fix needs "block" (the block's name)`);
    if (f.check && !['text', 'look'].includes(f.check.type)) problems.push(`${where}: "check.type" is "text" or "look"`);
  });
  const used = new Set();
  round.items.items.forEach((it, i) => {
    const where = `items.json #${i + 1}${it.id ? ` (${it.id})` : ''}`;
    if (!it.quote) problems.push(`${where}: "quote" (the client's words) is missing`);
    if (!CLASSES.includes(it.class)) {
      problems.push(`${where}: "class" must be one of ${CLASSES.join(', ')}`);
      return;
    }
    if (TICKET_CLASSES.includes(it.class)) {
      if (!it.fix) problems.push(`${where}: a ${it.class} item needs "fix" (the id of the fix in fixes.json, or an earlier round's)`);
      else if (!fixIds.has(it.fix) && !log.fixes[it.fix]) problems.push(`${where}: fix ${it.fix} is neither in this round's fixes.json nor filed from an earlier round (file that round's tickets first)`);
      else used.add(it.fix);
      const f = round.fixes.fixes.find((x) => x.id === it.fix) || log.fixes[it.fix];
      if (f && f.class && f.class !== it.class) problems.push(`${where}: the item is "${it.class}" but fix ${it.fix} is "${f.class}"`);
    } else {
      if (it.fix) problems.push(`${where}: a ${it.class} item gets no ticket, so no "fix"`);
      if (!it.answer) problems.push(`${where}: a ${it.class} item needs "answer", the line the client reads`);
      if (it.class === 'out-of-scope' && !it.decided) problems.push(`${where}: out of scope needs "decided": the PROJECT-LOG "Decided" line it rests on`);
      if (it.class === 'as-is' && !it.evidence) problems.push(`${where}: as-is needs "evidence": how the current site was checked (a source-parity report, or what was compared)`);
    }
  });
  round.fixes.fixes.forEach((f) => { if (f.id && !used.has(f.id)) problems.push(`fixes.json ${f.id}: no item points at it`); });
  return problems;
}

// ---- the site ----

// org, site and ref: --org/--site/--ref, then EDS_ORG/EDS_SITE/EDS_REF, then
// .migration/project.json (sites.<name>.previewOrg/previewSite) or fstab.yaml's DA mountpoint; ref
// main
export function detectSite(opts = {}) {
  let org = opts.org || process.env.EDS_ORG;
  let site = opts.site || process.env.EDS_SITE;
  if (!org || !site) {
    const pj = readJson('.migration/project.json', null);
    const s = Object.values(pj?.sites || {}).find((x) => x.previewOrg && x.previewSite);
    if (s) { org = org || s.previewOrg; site = site || s.previewSite; }
  }
  if (!org || !site) {
    const fstab = fs.existsSync('fstab.yaml') && fs.readFileSync('fstab.yaml', 'utf8').match(/content\.da\.live\/([^/\s]+)\/([^/\s]+)/);
    if (fstab) { org = org || fstab[1]; site = site || fstab[2]; }
  }
  if (!org || !site) return null;
  const ref = opts.ref || process.env.EDS_REF || 'main';
  return {
    org, site, ref, preview: `https://${ref}--${site}--${org}.aem.page`, live: `https://${ref}--${site}--${org}.aem.live`,
  };
}

// legacy-redirects' sources and renamed URLs, to turn a legacy URL the client names into our path
export function loadLegacyMap(file = '.migration/redirects.config.json') {
  const conf = readJson(file, null);
  if (!conf?.sources) return null;
  const renamedFile = conf.renamed && path.resolve(process.cwd(), conf.renamed);
  return { sources: sortSources(conf.sources), renamed: renamedIndex(renamedFile && fs.existsSync(renamedFile) ? readRenamed(renamedFile) : []) };
}

// Our path for the page the client names: a path, a URL on our hosts or the production domain, or
// a legacy URL (through legacy-redirects' config). null when there's no page.
export function pathOf(page, { legacy } = {}) {
  const s = String(page || '').trim();
  if (!s) return null;
  if (s.startsWith('/')) return decodePath(s.replace(/[?#].*$/, ''));
  let u;
  try {
    u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
  } catch (e) {
    return null;
  }
  const mapped = legacy && ourPathFor(u.href, legacy);
  if (mapped) return mapped.path;
  return decodePath(u.pathname);
}

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};
export const textOf = (html) => String(html || '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  })
  .replace(/\s+/g, ' ')
  .trim();

// The blocks on a page, in order, from its .plain.html: a section is a top-level div, a block a div
// with a class inside one. Each with its section, its variants and its text. Metadata blocks are left
// out.
export function blocksOf(html) {
  const out = [];
  const sections = [];
  const re = /<div\b([^>]*)>|<\/div\s*>/gi;
  const stack = [];
  let m;
  while ((m = re.exec(String(html || '')))) {
    if (m[0][1] === '/') {
      const open = stack.pop();
      if (open?.block) open.block.text = textOf(html.slice(open.start, m.index));
      if (open && stack.length === 0) sections[sections.length - 1].text = textOf(html.slice(open.start, m.index));
    } else {
      const depth = stack.length + 1;
      const cls = (m[1].match(/\bclass\s*=\s*"([^"]*)"/i) || [])[1] || '';
      const entry = { start: re.lastIndex, block: null };
      if (depth === 1) sections.push({ text: '' });
      if (depth === 2 && cls) {
        const [name, ...variants] = cls.trim().split(/\s+/);
        if (!['metadata', 'section-metadata'].includes(name)) {
          entry.block = {
            name, variants, section: sections.length, text: '',
          };
          out.push(entry.block);
        }
      }
      stack.push(entry);
    }
  }
  return { blocks: out, sections };
}

// Where on the page a text is: the first block whose text has it, else the section's default content
export function locate(html, target) {
  const want = normText(target);
  if (!want) return null;
  const { blocks, sections } = blocksOf(html);
  const b = blocks.find((x) => normText(x.text).includes(want));
  if (b) return { block: b.name, section: b.section };
  const s = sections.findIndex((x) => normText(x.text).includes(want));
  return s > -1 ? { block: null, section: s + 1 } : null;
}

const plainUrl = (host, p) => `${host}${encodeURI(p === '/' || p.endsWith('/') ? `${p}index` : p)}.plain.html`;

export async function fetchPlain(host, p) {
  const res = await fetch(plainUrl(host, p), { headers: { 'User-Agent': DESKTOP_UA } }).catch(() => ({ ok: false, status: 0 }));
  if (!res.ok) {
    if (res.body?.cancel) res.body.cancel();
    return { status: res.status, html: null };
  }
  return { status: res.status, html: await res.text() };
}

// The pages in the live query index whose content uses the block (blast radius of a block fix). At
// most `max` of the index's rows are read (`listed`); `total` says how many it has.
export async function pagesUsing(site, names, { max = 2000, concurrency = 8 } = {}) {
  const res = await fetch(`${site.live}/query-index.json?limit=${max}`, { headers: { 'User-Agent': DESKTOP_UA } }).catch(() => null);
  if (!res?.ok) return { error: `the live query index answered ${res ? res.status : 'nothing'}`, pages: {} };
  const index = await res.json().catch(() => ({}));
  const rows = index.data || [];
  const paths = [...new Set(rows.map((r) => decodePath(r.path)).filter(Boolean))];
  const found = Object.fromEntries(names.map((n) => [n, []]));
  let failed = 0;
  await pool(paths, concurrency, async (p) => {
    const { html } = await fetchPlain(site.live, p);
    if (html === null) { failed += 1; return; }
    const here = new Set(blocksOf(html).blocks.map((b) => b.name));
    names.forEach((n) => { if (here.has(n)) found[n].push(p); });
  });
  Object.values(found).forEach((list) => list.sort());
  return {
    pages: found, read: paths.length - failed, failed, listed: rows.length, total: Math.max(Number(index.total) || 0, rows.length),
  };
}

// ---- Markdown ----

export const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
export const clip = (s, n = 140) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}...` : t;
};
