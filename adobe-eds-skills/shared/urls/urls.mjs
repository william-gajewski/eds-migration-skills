// Paths and URL lists for a migration to Edge Delivery Services, shared by the skills:
// - the path a page gets when it's imported, where a document is served, and which paths can be a
//   page at all;
// - lists of URLs, or of rows (Source and Destination, ours and source), in whatever form they
//   arrive: CSV, TSV, JSON, a DA sheet, or a Markdown table copied from a chat;
// - our path for a legacy URL and back, from legacy-redirects' config (`sources`) and the file of
//   renamed URLs it keeps (`renamed`).
//
// Delivery matches paths exactly (checked on an aem.live site, 2026-12-01): /x.html, /X and /x/
// answer 404 where /x is a page, and a redirect row for /x catches none of them. Query strings
// don't count: /x?a=1 is /x, and a redirect keeps the query.
//
// No packages; Node 18 or later.
import fs from 'node:fs';

// ---- paths ----

// Git Bash on Windows rewrites an argument like /nav into C:/Program Files/Git/nav (wherever Git
// is installed). Undo that, and say once how to avoid it.
export function unmangle(p) {
  const m = String(p).match(/^[A-Za-z]:[\\/](?:.*[\\/])?Git[\\/](.*)$/);
  if (!m) return p;
  if (!unmangle.warned) {
    console.error('(Git Bash rewrote a /path argument; set MSYS_NO_PATHCONV=1, or write paths without the leading slash)');
    unmangle.warned = true;
  }
  return `/${m[1].replace(/\\/g, '/')}`;
}

export function decodePath(p) {
  try {
    return decodeURI(p);
  } catch (e) {
    return p;
  }
}

// The document path the import gives a legacy URL's path. The rule Experience Modernization Agent
// documents: lower case, ".html" removed, a trailing "/" becomes "index", other characters (spaces,
// underscores) become hyphens. What it leaves open follows the platform's document names: a-z, 0-9
// and "-" only, a run of other characters as one hyphen, none at either end, accents dropped. So it
// can be wrong for an edge case: check a computed path in DA before relying on it.
// /About_Us.html -> /about-us; /News/ -> /news/index; / -> /index; null when a part has no letters
// or digits left.
export function docPath(legacyPath) {
  let p = String(legacyPath ?? '').replace(/[?#].*$/, '');
  if (!p.startsWith('/')) p = `/${p}`;
  const parts = p.split('/').slice(1);
  if (p.endsWith('/')) parts[parts.length - 1] = 'index';
  const out = [];
  for (let i = 0; i < parts.length; i += 1) {
    let seg = parts[i];
    if (seg !== '') {
      try {
        seg = decodeURIComponent(seg);
      } catch (e) {
        // keep it as written
      }
      seg = seg.toLowerCase();
      if (i === parts.length - 1) seg = seg.replace(/\.html$/, '');
      seg = seg.normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      if (!seg) return null;
      out.push(seg);
    }
  }
  return `/${out.join('/')}`;
}

// Where a document is served: /news/index at /news/, /index at /.
export function servedPath(doc) {
  if (!doc) return doc;
  if (doc === '/index') return '/';
  return doc.endsWith('/index') ? doc.slice(0, -'index'.length) : doc;
}

// The path a legacy URL's page has here when the import named it: /About_Us.html -> /about-us,
// /News/ -> /news/
export const edsPath = (legacyPath) => servedPath(docPath(legacyPath));

// Whether a path can be a page here: the served path of a document (/, /a-b, /a/, /a/b-c), not
// /A, /a.html, /a/index or /a//b
const SEGMENT = '[a-z0-9]+(?:-+[a-z0-9]+)*';
const PAGE_PATH = new RegExp(`^/(?:${SEGMENT}/)*(?:${SEGMENT})?$`);
export const isPagePath = (p) => PAGE_PATH.test(String(p)) && !/(^|\/)index$/.test(String(p));

// The DA document behind a page path: /x -> /x.html, /x/ -> /x/index.html, / -> /index.html
export const docFile = (p) => (p.endsWith('/') ? `${p}index.html` : `${p}.html`);

// What a path on our site is: a page, a fragment (nav and footer documents, and anything under
// /fragments/ or /modals/: documents shown inside other pages; the boilerplate opens links to
// /modals/ in a dialog, checked 2026-12-16), a sheet (.json), a file (an image, a PDF, a video, an
// office document), a draft (/drafts/) or the authoring library (/docs/library, /tools, /.helix).
// progress-report and project-outtake count pages with it.
export function kindOf(p) {
  const x = String(p).toLowerCase();
  if (/^\/drafts(\/|$)/.test(x)) return 'draft';
  if (/^\/(docs\/library|tools|\.helix)(\/|$)/.test(x)) return 'library';
  if (/\.json$/.test(x)) return 'sheet';
  if (/\.(svg|png|jpe?g|gif|webp|avif|ico|pdf|mp4|webm|mov|zip|docx?|xlsx?|pptx?|txt|csv)$/.test(x)) return 'file';
  if (/(^|\/)(nav|footer)$/.test(x) || /(^|\/)(fragments|modals)\//.test(x)) return 'fragment';
  return 'page';
}

// The section a page is counted in: its first folder (/about/us and /about/ are /about); a page
// at the top level (/contact, /about) is in /. progress-report and project-outtake group pages with it.
export const sectionOf = (p) => {
  const parts = String(p).split('/');
  return parts[1] && parts.length > 2 ? `/${parts[1]}` : '/';
};

// Pages, not files: no extension, or one that servers use for pages. A PDF, an image or a ZIP is a
// file; so is anything else with a short extension that starts with a letter.
const PAGE_EXT = /\.(?:html?|xhtml|shtml|php\d?|aspx?|jspx?|cfm|do|action|cgi|pl)$/i;
export function isPageUrl(pathname) {
  const last = String(pathname).split('/').pop();
  return !/\.[a-z][a-z0-9]{0,4}$/i.test(last) || PAGE_EXT.test(last);
}

// ---- lists ----

// Every http(s) URL in a text of any kind: a URL list, a sitemap, a crawl's JSON (urls-all.json),
// a CSV. Escaped slashes (https:\/\/) and &amp; are undone; trailing punctuation is dropped.
export function extractUrls(text) {
  const t = String(text).replace(/\\\//g, '/');
  const out = new Set();
  [...t.matchAll(/https?:\/\/[^\s"'<>`\\|)\]}]+/gi)].forEach(([m]) => {
    const url = m.replace(/&amp;/g, '&').replace(/[.,;:!?]+$/, '');
    try {
      out.add(new URL(url).href);
    } catch (e) {
      // not a URL after all
    }
  });
  return [...out];
}

function parseDelimited(text, delim) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delim) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

const objects = (table) => {
  const [head, ...body] = table;
  if (!head) return [];
  const names = head.map((h) => String(h).trim());
  return body.map((r) => Object.fromEntries(names.map((h, i) => [h, String(r[i] ?? '').trim()])));
};

function rowsOfJson(j) {
  if (Array.isArray(j)) {
    if (j.every((x) => Array.isArray(x))) return objects(j);
    return j.filter((x) => x && typeof x === 'object');
  }
  if (!j || typeof j !== 'object') return [];
  if (Array.isArray(j.data)) return j.data;
  if (Array.isArray(j.data?.data)) return j.data.data;
  const names = Array.isArray(j[':names']) ? j[':names'] : Object.keys(j);
  const sheet = names.map((n) => j[n]).find((v) => Array.isArray(v?.data));
  return sheet ? sheet.data : [];
}

// Rows of a table, as objects keyed by its header: JSON (an array of objects or of arrays, a DA
// sheet or workbook), a Markdown table (the first one in the text), or CSV, TSV or
// semicolon-separated values.
export function readRows(text) {
  let t = String(text);
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  const trimmed = t.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      return rowsOfJson(JSON.parse(trimmed));
    } catch (e) {
      // not JSON: read it as text
    }
  }
  const lines = t.split(/\r?\n/);
  const md = lines.map((l) => l.trim()).filter((l) => l.startsWith('|'));
  if (md.length >= 2) {
    const cells = (l) => l.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    const table = [];
    for (const l of lines.map((x) => x.trim()).slice(lines.findIndex((x) => x.trim().startsWith('|')))) {
      if (!l.startsWith('|')) break;
      if (!cells(l).every((c) => /^:?-{3,}:?$/.test(c) || c === '')) table.push(cells(l));
    }
    return objects(table);
  }
  const first = lines.find((l) => l.trim()) || '';
  let delim = ',';
  if (first.includes('\t')) delim = '\t';
  else if (first.includes(';') && !first.includes(',')) delim = ';';
  return objects(parseDelimited(t, delim));
}

// The first non-empty value among a row's columns with these names (any case)
export function pick(row, names) {
  const keys = Object.keys(row || {});
  for (const n of names) {
    const k = keys.find((x) => x.trim().toLowerCase() === n);
    if (k !== undefined && row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') return String(row[k]).trim();
  }
  return undefined;
}

export const SOURCE_COLUMNS = ['source', 'from', 'old', 'old url', 'old path', 'legacy', 'legacy url', 'source url', 'source path', 'url'];
export const DESTINATION_COLUMNS = ['destination', 'to', 'new', 'new url', 'new path', 'target', 'destination url', 'destination path', 'path'];
export const OURS_COLUMNS = ['ours', 'our url', 'our page', 'new', 'new url', 'eds', 'migrated', 'target', 'destination'];
export const LEGACY_COLUMNS = ['source', 'source url', 'legacy', 'legacy url', 'old', 'old url', 'original', 'from'];

// ---- our paths and legacy URLs ----

// legacy-redirects' `sources`: our /prefix/x was origin/x. Longest prefix first.
export function sortSources(sources = []) {
  return sources.map((s) => ({ ...s, prefix: s.prefix || '', origin: new URL(s.origin).origin }))
    .sort((a, b) => b.prefix.length - a.prefix.length);
}

// The renamed-URL file legacy-redirects keeps: { "rows": [{ source, destination, legacy, from }] }.
// source is the legacy path in our path space (decoded, as delivery matches it), destination our
// page's path, legacy the legacy URL.
export function readRenamed(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = Array.isArray(j) ? j : j.rows;
  if (!Array.isArray(rows)) throw new Error(`${file}: expected { "rows": [...] }`);
  const bad = rows.filter((r) => typeof r?.source !== 'string' || !r.source.startsWith('/')
    || typeof r.destination !== 'string' || !r.destination.startsWith('/'));
  if (bad.length) throw new Error(`${file}: ${bad.length} rows need "source" and "destination" paths that start with "/" (first: ${JSON.stringify(bad[0])})`);
  return rows;
}

// The renamed rows by source, and by destination (several legacy URLs can share a page; a row
// from a list Experience Modernization Agent gave comes first)
export function renamedIndex(rows = []) {
  const bySource = new Map();
  const byDestination = new Map();
  rows.forEach((r) => {
    bySource.set(r.source, r);
    if (!byDestination.has(r.destination)) byDestination.set(r.destination, []);
    byDestination.get(r.destination).push(r);
  });
  byDestination.forEach((list) => list.sort((a, b) => (a.from === 'list' ? 0 : 1) - (b.from === 'list' ? 0 : 1)));
  return { bySource, byDestination, size: rows.length };
}

// Our path for a legacy URL: its renamed row; else the same path when it can be a page; else the
// import's naming rule. null for a URL on no legacy origin.
export function ourPathFor(url, { sources = [], renamed } = {}) {
  let u;
  try {
    u = new URL(url);
  } catch (e) {
    return null;
  }
  const s = sources.find((x) => x.origin === u.origin);
  if (!s) return null;
  const key = decodePath(`${s.prefix}${u.pathname}`);
  const r = renamed?.bySource.get(key);
  if (r) return { path: r.destination, how: 'renamed', key };
  const plain = decodePath(u.pathname);
  if (isPagePath(plain)) return { path: `${s.prefix}${plain}`, how: 'same', key };
  const p = edsPath(u.pathname);
  return p ? { path: `${s.prefix}${p}`, how: 'rule', key } : null;
}

// The legacy URL behind one of our paths: a renamed row's legacy URL (the first, with the others
// in `others`), else the same path on the legacy origin its prefix names
export function legacyUrlFor(ourPath, { sources = [], renamed } = {}) {
  const rows = renamed?.byDestination.get(ourPath);
  if (rows?.length) {
    const url = (r) => r.legacy || legacyUrlFor(r.source, { sources })?.url;
    return { url: url(rows[0]), how: 'renamed', others: rows.slice(1).map(url) };
  }
  const s = sources.find((x) => !x.prefix || ourPath === x.prefix || ourPath.startsWith(`${x.prefix}/`));
  if (!s) return null;
  return { url: `${s.origin}${encodeURI(ourPath.slice(s.prefix.length) || '/')}`, how: 'same', others: [] };
}
