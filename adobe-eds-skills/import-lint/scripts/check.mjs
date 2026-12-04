// Read DA pages and report broken document links, missing blocks, absolute URLs and image issues.
// usage: node check.mjs --org <org> --site <site> [--out <report.md>]
//   writes Markdown, CSV and PDF reports (default: ~/.import-lint/<org>-<site>/<time>/report.{md,csv,pdf});
//   reads DA and optional local blocks/ only. Never writes to DA or prints the token.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pathPosix from 'node:path/posix';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DESKTOP_UA, isMain, parseArgs, run } from '../../shared/script/script.mjs';
import { loadToken } from '../../shared/script/token.mjs';
import { docFile, edsPath } from '../../shared/urls/urls.mjs';

const API = 'https://admin.da.live';
const WAIT_MS = 125;
const REQUEST_TIMEOUT_MS = 15000;
const SKIP_BLOCKS = new Set(['default-content-wrapper', 'metadata', 'section-metadata']);
const RENDER_PDF = fileURLToPath(new URL('./render-pdf.mjs', import.meta.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let nextRequestAt = 0;
const decode = (value) => value.replace(/&amp;/gi, '&').replace(/&#x27;|&#39;/gi, "'").replace(/&quot;/gi, '"');
const attr = (tag, name) => {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return decode(match?.[1] ?? match?.[2] ?? match?.[3] ?? '');
};
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const markdown = (value) => String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

function assertProject(org, site) {
  for (const [label, value] of [['org', org], ['site', site]]) {
    if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/i.test(value)) {
      throw new Error(`Invalid ${label}: pass a DA ${label} name from projects.mjs.`);
    }
  }
}

async function request(url, token, { method = 'GET', headers = {} } = {}) {
  const now = Date.now();
  const wait = Math.max(0, nextRequestAt - now);
  nextRequestAt = Math.max(now, nextRequestAt) + WAIT_MS;
  if (wait) await sleep(wait);
  const requestHeaders = { 'User-Agent': DESKTOP_UA, ...headers };
  const isDaRequest = new URL(url).origin === API;
  if (isDaRequest) requestHeaders.Authorization = `Bearer ${token}`;
  const response = await fetch(url, {
    method,
    headers: requestHeaders,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (isDaRequest && (response.status === 401 || response.status === 403)) {
    throw new Error(`DA rejected access to ${new URL(url).pathname} (HTTP ${response.status}). Sign in again or confirm access.`);
  }
  return response;
}

async function listPath(org, site, directory, token) {
  const url = `${API}/list/${encodeURIComponent(org)}/${encodeURIComponent(site)}${directory ? `/${directory.split('/').map(encodeURIComponent).join('/')}` : ''}`;
  const entries = [];
  let continuation;
  do {
    const headers = continuation ? { 'da-continuation-token': continuation } : {};
    const response = await request(url, token, { headers });
    if (!response.ok) throw new Error(`DA list request failed for ${url.slice(API.length)} (HTTP ${response.status}).`);
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error(`DA returned an unexpected list for ${url.slice(API.length)}.`);
    entries.push(...page);
    continuation = response.headers.get('da-continuation-token');
    if (continuation) await sleep(WAIT_MS);
  } while (continuation);
  return entries;
}

function entryName(entry, site) {
  if (typeof entry?.name === 'string' && entry.name) return entry.name.replace(/^\/+|\/+$/g, '');
  if (typeof entry?.path !== 'string') return '';
  let name = entry.path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (name.startsWith(`${site}/`)) name = name.slice(site.length + 1);
  return pathPosix.basename(name);
}

async function readTree(org, site, token, log = console.log) {
  const files = [];
  const folders = [''];
  const visited = new Set();
  let totalProcessed = 0;
  while (folders.length) {
    const folder = folders.shift();
    if (visited.has(folder)) continue;
    visited.add(folder);
    log(`  Reading folder: ${folder || '(root)'}`);
    const entries = await listPath(org, site, folder, token);
    log(`    Found ${entries.length} entries`);
    for (const entry of entries) {
      const name = entryName(entry, site);
      if (!name || name === '.' || name === '..' || name.includes('/')) continue;
      const ext = String(entry.ext || '').toLowerCase();
      const isHtml = ext === 'html' || name.toLowerCase().endsWith('.html');
      const fileName = isHtml && !name.toLowerCase().endsWith('.html') ? `${name}.html` : name;
      const relative = pathPosix.join(folder, entry.ext ? fileName : name);
      if (!entry.ext) {
        folders.push(relative);
      } else if (isHtml) {
        files.push(relative);
        totalProcessed++;
      }
    }
    if (folders.length) await sleep(WAIT_MS);
  }
  log(`  Total HTML files found: ${files.length}`);
  return files.sort();
}

async function readSource(org, site, file, token) {
  const url = `${API}/source/${encodeURIComponent(org)}/${encodeURIComponent(site)}/${file.split('/').map(encodeURIComponent).join('/')}`;
  const response = await request(url, token);
  if (!response.ok) throw new Error(`DA source request failed for ${file} (HTTP ${response.status}).`);
  return response.text();
}

function legacySources(cwd) {
  const file = path.join(cwd, '.migration', 'redirects.config.json');
  if (!fs.existsSync(file)) return [];
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  return (Array.isArray(config.sources) ? config.sources : []).flatMap((source) => {
    if (typeof source?.origin !== 'string') return [];
    try {
      const prefix = String(source.prefix || '').replace(/^\/+|\/+$/g, '');
      return [{ origin: new URL(source.origin).origin, prefix: prefix ? `/${prefix}` : '' }];
    } catch {
      return [];
    }
  });
}

async function loadRedirects(org, site, token, log = console.log) {
  try {
    const url = `${API}/source/${encodeURIComponent(org)}/${encodeURIComponent(site)}/redirects.json`;
    const response = await request(url, token);
    if (response.ok) {
      const content = await response.text();
      try {
        const redirectsJson = JSON.parse(content);
        log('  Loaded redirects.json from DA');
        // Handle both formats: array wrapper { data: [...] } and flat object
        if (Array.isArray(redirectsJson?.data)) {
          // Convert AEM Live format { data: [{Source, Destination}, ...] } to flat object
          const flatMap = {};
          for (const entry of redirectsJson.data) {
            if (entry.Source) {
              flatMap[entry.Source] = entry.Destination;
            }
          }
          return flatMap;
        }
        return redirectsJson;
      } catch (e) {
        log('  Warning: redirects.json is not valid JSON');
        return {};
      }
    }
  } catch (e) {
    log('  Info: No redirects.json found in DA');
  }
  return {};
}

function hasRedirect(target, redirects) {
  if (!redirects || typeof redirects !== 'object') return false;
  
  // Check the target as-is (with leading slash)
  let normalized = `/${target.replace(/^\/+/, '')}`;
  if (normalized in redirects) return true;
  
  // Also check without .html extension (redirects.json uses paths without extensions)
  normalized = normalized.replace(/\.html?$/i, '');
  if (normalized in redirects) return true;
  
  // Also check with .html added (in case redirect uses .html)
  if (!normalized.endsWith('.html')) {
    normalized = `${normalized}.html`;
    if (normalized in redirects) return true;
  }
  
  return false;
}


function documentPath(reference, currentFile, org, site, sources) {
  let target;
  if (/^https?:\/\//i.test(reference)) {
    const url = new URL(reference);
    if (url.hostname === 'content.da.live') {
      const prefix = `/${org}/${site}/`;
      if (!url.pathname.startsWith(prefix)) return null;
      target = url.pathname.slice(prefix.length);
    } else {
      const source = sources.find((candidate) => candidate.origin === url.origin);
      if (!source) return null;
      const page = edsPath(`${source.prefix}${url.pathname}`);
      if (!page) return null;
      target = docFile(page).replace(/^\/+/, '');
    }
  } else {
    if (/^(?:#|mailto:|tel:|data:|javascript:)/i.test(reference) || reference.startsWith('//')) return null;
    try {
      target = new URL(reference, `https://da.invalid/${currentFile}`).pathname.replace(/^\/+/, '');
    } catch {
      return null;
    }
  }
  try { target = decodeURIComponent(target); } catch { /* retain literal path */ }
  if (/\.(?:html?)$/i.test(target)) return target.replace(/\.htm$/i, '.html');
  if (pathPosix.extname(target)) return null;
  return `${target.replace(/\/+$/, '')}${target.endsWith('/') || !target ? '/index.html' : '.html'}`.replace(/^\/index\.html$/, 'index.html');
}

function sourceReferences(html) {
  const attributes = [];
  for (const match of html.matchAll(/<(?:a|area|img|source)\b[^>]*>/gi)) {
    const tag = match[0];
    const element = tag.match(/^<([a-z]+)/i)?.[1]?.toLowerCase();
    if (element === 'a' || element === 'area') {
      const href = attr(tag, 'href');
      if (href) attributes.push({ kind: 'link', value: href });
    }
    if (element === 'img' || element === 'source') {
      const src = attr(tag, 'src');
      const srcset = attr(tag, 'srcset');
      if (src) attributes.push({ kind: 'image', value: src });
      if (srcset) {
        for (const candidate of srcset.split(',')) {
          const value = candidate.trim().split(/\s+/, 1)[0];
          if (value) attributes.push({ kind: 'image', value });
        }
      }
    }
  }
  return attributes;
}

function blockNames(html) {
  const names = new Set();
  for (const match of html.matchAll(/<div\b[^>]*\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi)) {
    const classes = (match[1] ?? match[2] ?? '').trim().split(/\s+/);
    const name = classes[0];
    if (name && /^[a-z][a-z0-9-]*$/i.test(name) && !SKIP_BLOCKS.has(name)) names.add(name);
  }
  return [...names].sort();
}

function imageAltIssues(html, file) {
  return [...html.matchAll(/<img\b[^>]*>/gi)]
    .filter(([tag]) => !/\balt\s*=/i.test(tag))
    .map(([tag]) => ({ file, value: attr(tag, 'src') || '(source is in srcset)' }));
}

function urlIsAbsolute(value) {
  return /^https?:\/\//i.test(value) || value.startsWith('//');
}

async function checkImage(value, file, org, site, token) {
  let url;
  try {
    if (/^(?:data:|blob:)/i.test(value)) return null;
    if (/^https?:\/\//i.test(value) || value.startsWith('//')) {
      url = new URL(value.startsWith('//') ? `https:${value}` : value);
      if (url.hostname === 'content.da.live' && url.pathname.startsWith(`/${org}/${site}/`)) {
        url = new URL(`${API}/source/${org}/${site}/${url.pathname.slice(org.length + site.length + 3).split('/').map(encodeURIComponent).join('/')}`);
      }
    } else {
      const target = value.startsWith('/')
        ? value.slice(1)
        : pathPosix.join(pathPosix.dirname(file), value.split(/[?#]/, 1)[0]);
      url = new URL(`${API}/source/${encodeURIComponent(org)}/${encodeURIComponent(site)}/${target.split('/').map(encodeURIComponent).join('/')}`);
    }
  } catch {
    return { file, value, detail: `Invalid image URL: ${value}` };
  }
  try {
    const response = await request(url.href, token, { method: 'GET' });
    if (response.body) await response.body.cancel();
    if (!response.ok) return { file, value, detail: `${response.status} ${value}` };
    return null;
  } catch (error) {
    return { file, value, detail: `${error.message} (${value})` };
  }
}

function pageUrl(org, site, file) {
  const document = file.split('/').map(encodeURIComponent).join('/');
  return `https://da.live/edit#/${encodeURIComponent(org)}/${encodeURIComponent(site)}/${document}`;
}

function pageTitle(html, file) {
  const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  return heading ? decode(heading.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()) : file;
}

function csvEscape(value) {
  const str = String(value ?? '');
  if (str.includes('"') || str.includes(',') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function reportText({
  org, site, files, pageTitles, missingLinks, brokenImages, missingBlocks, absoluteUrls, missingAlt,
  blockCounts, checkBlockImplementations, generated,
}) {
  const pages = new Map(files.map((file) => [file, []]));
  const add = (file, type, evidence, action) => pages.get(file).push({ type, evidence, action });
  missingLinks.forEach(({ file, value, target }) => add(
    file,
    'Broken page link',
    `Content URL: \`${markdown(value)}\`. No DA document was found at \`${markdown(target)}\`.`,
    `Correct this link or add/import the matching page \`${markdown(target)}\` in DA.`,
  ));
  brokenImages.forEach(({ file, value, detail }) => add(
    file,
    'Image does not load',
    `Image URL: \`${markdown(value)}\`. Check result: ${markdown(detail)}.`,
    'Replace the image URL with a working asset or upload the missing image to this DA site.',
  ));
  missingBlocks.forEach(({ file, name }) => add(
    file,
    'Block implementation missing',
    `The page uses the \`${markdown(name)}\` block, but no matching local block folder was found.`,
    `Ask a developer to add \`blocks/${markdown(name)}/\` or change the page to use a supported block.`,
  ));
  absoluteUrls.forEach(({ file, value, kind }) => add(
    file,
    'Absolute URL to review',
    `Absolute ${kind} URL: \`${markdown(value)}\`.`,
    'If this points to another page on the same site, replace it with a relative link. Keep intentional external URLs.',
  ));
  missingAlt.forEach(({ file, value }) => add(
    file,
    'Image alternative text missing',
    `Image URL: \`${markdown(value)}\`.`,
    'Add concise, meaningful alt text in the image properties; use empty alt text only for decorative images.',
  ));

  const findings = [...pages.values()].reduce((total, items) => total + items.length, 0);
  const pagesWithFindings = [...pages.values()].filter((items) => items.length).length;
  const lines = [
    '---',
    `title: "Import health report: ${org}/${site}"`,
    'subtitle: "Overview of findings by issue type"',
    `date: "${generated.slice(0, 10)}"`,
    '---',
    '',
    `# Import health report: ${org}/${site}`,
    '',
    `Generated ${generated}. This report checks DA content only; it does not change or publish pages.`,
    '',
    '## Summary',
    '',
    `- Pages checked: ${files.length}.`,
    `- Pages with findings: ${pagesWithFindings}.`,
    `- Total findings: ${findings}.`,
    `- Block implementation check: ${checkBlockImplementations ? 'checked local blocks/' : 'not checked (no local blocks/ directory)'}.`,
    '',
    '## Findings by type',
    '',
    `- Broken page links: ${missingLinks.length}`,
    `- Unloadable images: ${brokenImages.length}`,
    `- Missing block implementations: ${missingBlocks.length}`,
    `- Absolute URLs to review: ${absoluteUrls.length}`,
    `- Images missing alt text: ${missingAlt.length}`,
    '',
  ];

  if (!findings) lines.push('No issues found. All checked pages are in a healthy state.', '');
  if (Object.keys(blockCounts).length) {
    lines.push('## Blocks found', '');
    Object.entries(blockCounts).sort(([a], [b]) => a.localeCompare(b))
      .forEach(([name, count]) => lines.push(`- \`${markdown(name)}\`: used on ${count} page${count === 1 ? '' : 's'}.`));
    lines.push('');
  }
  lines.push('## Details', '', 'See the accompanying CSV file for page-by-page findings and suggested fixes.');
  return `${lines.join('\n')}\n`;
}

function reportCsvDetailed({
  org, site, files, pageTitles, missingLinks, brokenImages, missingBlocks, absoluteUrls, missingAlt, generated,
}) {
  const pages = new Map(files.map((file) => [file, []]));
  const add = (file, type, evidence, action) => pages.get(file).push({ type, evidence, action });
  missingLinks.forEach(({ file, value, target }) => add(
    file,
    'Broken page link',
    `Content URL: ${value}. No DA document was found at ${target}.`,
    `Correct this link or add/import the matching page ${target} in DA.`,
  ));
  brokenImages.forEach(({ file, value, detail }) => add(
    file,
    'Image does not load',
    `Image URL: ${value}. Check result: ${detail}.`,
    'Replace the image URL with a working asset or upload the missing image to this DA site.',
  ));
  missingBlocks.forEach(({ file, name }) => add(
    file,
    'Block implementation missing',
    `The page uses the ${name} block, but no matching local block folder was found.`,
    `Ask a developer to add blocks/${name}/ or change the page to use a supported block.`,
  ));
  absoluteUrls.forEach(({ file, value, kind }) => add(
    file,
    'Absolute URL to review',
    `Absolute ${kind} URL: ${value}.`,
    'If this points to another page on the same site, replace it with a relative link. Keep intentional external URLs.',
  ));
  missingAlt.forEach(({ file, value }) => add(
    file,
    'Image alternative text missing',
    `Image URL: ${value}.`,
    'Add concise, meaningful alt text in the image properties; use empty alt text only for decorative images.',
  ));

  const rows = [
    ['Page File', 'Page Title', 'Issue Type', 'Evidence', 'Suggested Fix', 'DA Edit Link'].map(csvEscape).join(','),
  ];

  for (const [file, items] of pages) {
    if (!items.length) continue;
    items.forEach((item) => {
      rows.push([
        csvEscape(file),
        csvEscape(pageTitles.get(file) || file),
        csvEscape(item.type),
        csvEscape(item.evidence),
        csvEscape(item.action),
        csvEscape(pageUrl(org, site, file)),
      ].join(','));
    });
  }

  return `${rows.join('\n')}\n`;
}

function reportCsv({
  org, site, files, pageTitles, missingLinks, brokenImages, missingBlocks, absoluteUrls, missingAlt, generated,
}) {
  const pages = new Map(files.map((file) => [file, { title: pageTitles.get(file) || file, issues: {} }]));

  const addIssue = (file, type) => {
    if (pages.has(file)) {
      pages.get(file).issues[type] = (pages.get(file).issues[type] || 0) + 1;
    }
  };

  missingLinks.forEach(({ file }) => addIssue(file, 'Broken page link'));
  brokenImages.forEach(({ file }) => addIssue(file, 'Image does not load'));
  missingBlocks.forEach(({ file }) => addIssue(file, 'Block implementation missing'));
  absoluteUrls.forEach(({ file }) => addIssue(file, 'Absolute URL to review'));
  missingAlt.forEach(({ file }) => addIssue(file, 'Image alternative text missing'));

  const sortedPages = Array.from(pages.entries())
    .map(([file, data]) => ({
      file,
      ...data,
      totalIssues: Object.values(data.issues).reduce((a, b) => a + b, 0),
    }))
    .sort((a, b) => b.totalIssues - a.totalIssues || a.file.localeCompare(b.file));

  const headers = [
    'Page File',
    'Page Title',
    'Total Issues',
    'Broken page link',
    'Absolute URL to review',
    'Image does not load',
    'Image alternative text missing',
    'DA Edit Link',
  ];

  const rows = [headers.map(csvEscape).join(',')];

  for (const page of sortedPages) {
    rows.push([
      csvEscape(page.file),
      csvEscape(page.title),
      page.totalIssues,
      page.issues['Broken page link'] || 0,
      page.issues['Absolute URL to review'] || 0,
      page.issues['Image does not load'] || 0,
      page.issues['Image alternative text missing'] || 0,
      csvEscape(pageUrl(org, site, page.file)),
    ].join(','));
  }

  return `${rows.join('\n')}\n`;
}

export function renderPdf(markdownFile, pdfFile) {
  const result = spawnSync(process.execPath, [RENDER_PDF, markdownFile, pdfFile], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    const detail = (result.stderr || result.error?.message || 'PDF renderer exited unsuccessfully').trim();
    throw new Error(`PDF report could not be generated: ${detail}. The Markdown report is available at ${markdownFile}.`);
  }
  return result.stdout.trim();
}

export async function audit({
  org, site, out, token = loadToken(), cwd = process.cwd(), log = console.log, pdfRenderer = renderPdf,
} = {}) {
  assertProject(org, site);
  log(`Reading DA tree for ${org}/${site}...`);
  const files = await readTree(org, site, token, log);
  if (!files.length) throw new Error(`No DA HTML pages found in ${org}/${site}.`);
  log(`Found ${files.length} pages. Starting audit...`);

  const fileSet = new Set(files);
  const localBlocks = path.join(cwd, 'blocks');
  const checkBlockImplementations = fs.existsSync(localBlocks) && fs.statSync(localBlocks).isDirectory();
  const missingLinks = [];
  const brokenImages = [];
  const missingBlocks = [];
  const absoluteUrls = [];
  const missingAlt = [];
  const blockCounts = {};
  const sources = legacySources(cwd);
  const pageTitles = new Map();
  const redirects = await loadRedirects(org, site, token, log);

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    log(`[${i + 1}/${files.length}] Checking ${file}...`);
    const html = await readSource(org, site, file, token);
    pageTitles.set(file, pageTitle(html, file));
    const refs = sourceReferences(html);
    for (const reference of refs) {
      if (urlIsAbsolute(reference.value)) absoluteUrls.push({ file, value: reference.value, kind: reference.kind });
      if (reference.kind === 'link') {
        const target = documentPath(reference.value, file, org, site, sources);
        if (target && !fileSet.has(target) && !hasRedirect(target, redirects)) {
          missingLinks.push({ file, value: reference.value, target });
        }
      } else {
        const issue = await checkImage(reference.value, file, org, site, token);
        if (issue) brokenImages.push(issue);
      }
    }
    missingAlt.push(...imageAltIssues(html, file));
    for (const name of blockNames(html)) {
      blockCounts[name] = (blockCounts[name] || 0) + 1;
      if (checkBlockImplementations && !fs.existsSync(path.join(localBlocks, name))) {
        missingBlocks.push({ file, name });
      }
    }
  }

  log('Generating reports...');

  const generated = new Date().toISOString();
  const report = reportText({
    org, site, files, pageTitles, missingLinks, brokenImages, missingBlocks, absoluteUrls, missingAlt, blockCounts,
    checkBlockImplementations, generated,
  });
  const csv = reportCsv({
    org, site, files, pageTitles, missingLinks, brokenImages, missingBlocks, absoluteUrls, missingAlt, generated,
  });
  const csvDetailed = reportCsvDetailed({
    org, site, files, pageTitles, missingLinks, brokenImages, missingBlocks, absoluteUrls, missingAlt, generated,
  });
  const reportPath = out
    ? path.resolve(cwd, out)
    : path.join(os.homedir(), '.import-lint', `${org}-${site}`, stamp(), 'report.md');
  if (!/\.md$/i.test(reportPath)) throw new Error('--out must be a Markdown file ending in .md; the PDF and CSV are written beside it.');
  const csvPath = reportPath.replace(/\.md$/i, '.csv');
  const csvDetailedPath = reportPath.replace(/\.md$/i, '-detailed.csv');
  const pdfPath = reportPath.replace(/\.md$/i, '.pdf');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, report);
  fs.writeFileSync(csvPath, csv);
  fs.writeFileSync(csvDetailedPath, csvDetailed);
  const pdfMessage = pdfRenderer(reportPath, pdfPath);
  log(`Checked ${files.length} pages; found ${missingLinks.length + brokenImages.length + missingBlocks.length + absoluteUrls.length + missingAlt.length} findings.`);
  log(`Markdown report: ${reportPath}`);
  log(`CSV report (pivot): ${csvPath}`);
  log(`CSV report (detailed): ${csvDetailedPath}`);
  log(`PDF report: ${pdfPath}${pdfMessage ? `\n${pdfMessage}` : ''}`);
  
  // Output artifact metadata for Claude plugin (JSON on stdout, preceded by marker)
  const artifacts = [
    { type: 'file', label: `Import-Lint: Markdown Report — ${org}/${site}`, uri: `file://${reportPath}`, isArtifact: true },
    { type: 'file', label: `Import-Lint: Pivot CSV Report — ${org}/${site}`, uri: `file://${csvPath}`, isArtifact: true },
    { type: 'file', label: `Import-Lint: Detailed CSV Report — ${org}/${site}`, uri: `file://${csvDetailedPath}`, isArtifact: true },
  ];
  if (fs.existsSync(pdfPath)) {
    artifacts.push({ type: 'file', label: `Import-Lint: PDF Report — ${org}/${site}`, uri: `file://${pdfPath}`, isArtifact: true });
  }
  console.log('\n__ARTIFACTS_FOR_CLAUDE__');
  console.log(JSON.stringify(artifacts));
  console.log('__END_ARTIFACTS__');
  
  return { files, missingLinks, brokenImages, missingBlocks, absoluteUrls, missingAlt, reportPath, csvPath, csvDetailedPath, pdfPath };
}

if (isMain(import.meta.url)) {
  run(async () => {
    const { opts } = parseArgs();
    await audit({ org: opts.org, site: opts.site, out: opts.out });
  });
}
