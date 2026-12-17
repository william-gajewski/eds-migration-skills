// Check a list of URLs or site paths without tripping a rate limit: each one's status, where it
// redirects, and its content type. Every request goes through shared/script/fetch.mjs (a schedule
// per host, a 429 waited out), at most 4 at a time. Read-only: a GET that doesn't follow
// redirects, its body dropped once the headers are in.
//
// usage: node check-urls.mjs [<url-or-path>...] [--file <list>] [--base <https://host>] [--out <file.json>]
//   A path is checked on --base, such as https://main--www--acme.aem.live. Git Bash rewrites an
//   argument that starts with "/" into a Windows path: that's undone, but writing paths without the
//   leading slash, or setting MSYS_NO_PATHCONV=1, avoids it. --file reads every http(s) URL in a
//   file of any kind (a list, CSV, JSON, a sitemap, Markdown), on any line, and every line that is
//   a path starting with "/". Each URL is checked once.
//   prints a line per URL (status, URL, where it redirects, content type) and the counts; with
//   --out, writes the results as JSON.
import fs from 'node:fs';
import path from 'node:path';
import { pacedFetch } from '../../shared/script/fetch.mjs';
import {
  DESKTOP_UA, isMain, parseArgs, pool, run,
} from '../../shared/script/script.mjs';
import { extractUrls, unmangle } from '../../shared/urls/urls.mjs';

export const CONCURRENCY = 4;

// the URLs to check, from the arguments and a list file's text; paths are resolved on `base`
export function targets(args = [], fileText = '', base = '') {
  const urls = new Set();
  const problems = [];
  const add = (raw) => {
    const x = unmangle(String(raw).trim());
    if (!x) return;
    if (/^https?:\/\//i.test(x)) {
      try { urls.add(new URL(x).href); } catch (e) { problems.push(`${x}: not a URL`); }
      return;
    }
    if (!base) {
      problems.push(`${x}: a path needs --base, the host to check it on`);
      return;
    }
    try { urls.add(new URL(x.startsWith('/') ? x : `/${x}`, base).href); } catch (e) { problems.push(`${x}: not a path`); }
  };
  args.forEach(add);
  if (fileText) {
    extractUrls(fileText).forEach(add);
    fileText.split(/\r?\n/).map((l) => l.trim())
      .filter((l) => l.startsWith('/') && !l.startsWith('//') && /^\/[^\s,;|"'<>]*$/.test(l))
      .forEach(add);
  }
  return { urls: [...urls], problems };
}

// one URL: { url, status, location?, type? } or { url, status: 0, error }
export async function checkUrl(url, { timeoutMs = 30000 } = {}) {
  try {
    const res = await pacedFetch(url, { redirect: 'manual', headers: { 'User-Agent': DESKTOP_UA }, timeoutMs });
    if (res.body?.cancel) await res.body.cancel().catch(() => {});
    const loc = res.headers.get('location');
    return {
      url,
      status: res.status,
      location: loc ? new URL(loc, url).href : null,
      type: (res.headers.get('content-type') || '').split(';')[0].trim() || null,
    };
  } catch (e) {
    return { url, status: 0, error: e.name === 'TimeoutError' ? `no answer in ${timeoutMs / 1000} s` : (e.cause?.code || e.message) };
  }
}

const statusClass = (s) => (s ? `${String(s)[0]}xx` : 'no answer');

export function report(results) {
  const lines = results.map((r) => [r.status || '---', r.url, r.location && `-> ${r.location}`, r.type || r.error].filter(Boolean).join('  '));
  const counts = {};
  results.forEach((r) => { counts[statusClass(r.status)] = (counts[statusClass(r.status)] || 0) + 1; });
  const order = ['2xx', '3xx', '4xx', '5xx', 'no answer'];
  lines.push('', `${results.length} checked: ${order.filter((k) => counts[k]).map((k) => `${k} ${counts[k]}`).join(', ')}`);
  const limited = results.filter((r) => r.status === 429).length;
  if (limited) lines.push(`${limited} still rate limited after 5 tries: check them again later, not faster`);
  return lines.join('\n');
}

async function main() {
  const { opts, pos } = parseArgs();
  const base = opts.base ? String(opts.base) : '';
  if (base && !/^https?:\/\/[^/\s]+/i.test(base)) throw new Error(`--base ${base}: give the host to check paths on, such as https://main--www--acme.aem.live`);
  const fileText = opts.file ? fs.readFileSync(path.resolve(String(opts.file)), 'utf8') : '';
  const { urls, problems } = targets(pos, fileText, base);
  problems.forEach((p) => console.error(`skipped: ${p}`));
  if (!urls.length) throw new Error('nothing to check: give URLs, paths with --base, or --file');
  const results = await pool(urls, CONCURRENCY, (u) => checkUrl(u));
  console.log(report(results));
  if (opts.out) {
    fs.writeFileSync(path.resolve(String(opts.out)), JSON.stringify({ checked: new Date().toISOString(), results }, null, 1));
    console.log(`written: ${opts.out}`);
  }
}

if (isMain(import.meta.url)) run(main);
