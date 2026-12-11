// node --test adobe-eds-skills/import-lint/scripts/check.test.mjs
// Document Authoring and the image hosts are stand-ins for fetch: nothing leaves the machine. The
// project is a throwaway git repository whose origin/main has the blocks.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findTools } from '../../shared/pdf/render.mjs';
import { audit, localStamp, renderPdf } from './check.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check.mjs');
const DA = 'https://admin.da.live';
const quiet = () => {};
const noPdf = () => 'PDF skipped in tests';

// a project folder: .migration/ files, and blocks/hero on origin/main with blocks/promo only in the
// working tree
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-lint-'));
  const write = (f, body) => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), typeof body === 'string' ? body : JSON.stringify(body));
  };
  write('.migration/project.json', { sites: { www: { previewOrg: 'acme', previewSite: 'www', libraryUrl: 'https://main--www--acme.aem.page/docs/library/blocks.json' } } });
  write('.migration/redirects.config.json', { sources: [{ prefix: '', origin: 'https://www.legacy.example' }] });
  write('blocks/hero/hero.js', 'export default function decorate() {}\n');
  const git = (...args) => spawnSync('git', ['-C', dir, '-c', 'user.name=Test', '-c', 'user.email=test@test.example', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { encoding: 'utf8' });
  const ok = git('init', '-q').status === 0 && git('add', '-A').status === 0 && git('commit', '-q', '-m', 'blocks').status === 0
    && git('update-ref', 'refs/remotes/origin/main', 'HEAD').status === 0;
  write('blocks/promo/promo.js', 'export default function decorate() {}\n');
  return { dir, git: ok };
}

function withFetch(answer, fn) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const r = await answer(url, init);
    if (r instanceof Error) throw r;
    const res = r || { status: 404 };
    const body = res.body === undefined ? null : typeof res.body === 'string' || res.body instanceof ReadableStream ? res.body : JSON.stringify(res.body);
    return new Response(body, {
      status: res.status ?? 200, headers: res.headers ?? {},
    });
  };
  return Promise.resolve(fn(calls)).finally(() => { globalThis.fetch = original; });
}

const timeout = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
const lists = {
  '': [{ name: 'index', ext: 'html' }, { name: 'about', ext: 'html' }, { name: 'products' }, { name: 'drafts' }, { name: 'docs' }, { name: '.index' }, { name: 'media' }],
  products: [{ name: 'index', ext: 'html' }, { name: 'widget', ext: 'html' }],
  docs: [{ name: 'library' }, { name: 'guide', ext: 'html' }],
  media: [{ name: 'brochure', ext: 'pdf' }],
};
const page = (body) => `<body><header></header><main>${body}</main><footer></footer></body>`;
const sources = {
  'index.html': page(`<div><div class="hero"><div><div><picture><img src="https://content.da.live/acme/www/.index/good.png" alt="Good"></picture></div></div></div>
    <p><a href="/about">fine</a> <a href="https://www.legacy.example/products/widget">full URL</a> <a href="/About">legacy way</a> <a href="/gone">gone</a> <a href="https://www.youtube.com/watch?v=1">external</a> <a href="/media/brochure.pdf">pdf</a> <a href="/redirected">has a row</a> <a href="/redirected.html">no row for this path</a></p>
    <p><img src="https://content.da.live/acme/www/.index/missing.png"><img src="https://img.example/page.png"><img src="https://img.example/slow.png" alt=""><img src="https://img.example/big.svg" alt=""><img src="https://img.example/stalls.svg" alt=""><img src="https://www.legacy.example/img/logo.png" alt="Logo"><img src="/local.png" alt="Local"></p>
    <div class="promo"><div><div>Sale</div></div></div></div>
    <div><div class="metadata"><div><div><p>Image</p></div><div><img src="https://content.da.live/acme/www/.index/good.png"></div></div></div></div>`),
  'about.html': page('<div><p><a href="/products/">products</a></p><p><img src="https://www.legacy.example/img/logo.png" alt="Logo"></p></div>'),
  'products/index.html': page('<div><p><a href="widget">widget</a></p></div>'),
  'products/widget.html': page('<div><p><a href="/about">about</a> <a href="https://main--www--acme.aem.page/products/">preview host</a></p></div>'),
  'docs/guide.html': page('<div><p>How to author.</p></div>'),
};
function site(url, init) {
  if (url.startsWith(`${DA}/`)) {
    assert.equal(init.headers.Authorization, 'Bearer test-token');
    const list = url.match(/^https:\/\/admin\.da\.live\/list\/acme\/www\/?(.*)$/);
    if (list) {
      const dir = decodeURIComponent(list[1]);
      assert.ok(lists[dir], `listed /${dir}, which should be skipped`);
      return { body: lists[dir] };
    }
    const src = url.match(/^https:\/\/admin\.da\.live\/source\/acme\/www\/(.+)$/);
    const file = src && decodeURIComponent(src[1]);
    if (sources[file]) return { body: sources[file], headers: { 'content-type': 'text/html' } };
    if (file === '.index/good.png') return { body: 'png', headers: { 'content-type': 'image/png' } };
    if (file === 'redirects.json') {
      return { body: { total: 1, offset: 0, limit: 1, data: [{ Source: '/redirected', Destination: 'https://www.legacy.example/redirected' }], ':type': 'sheet' }, headers: { 'content-type': 'application/json' } };
    }
    return { status: 404 };
  }
  assert.equal(init.headers?.Authorization, undefined, `the sign-in went to ${url}`);
  if (url === 'https://img.example/page.png') return { body: '<html>sign in</html>', headers: { 'content-type': 'text/html; charset=utf-8' } };
  if (url === 'https://img.example/slow.png') return timeout();
  if (url === 'https://img.example/big.svg') return { body: '<svg/>', headers: { 'content-type': 'image/svg+xml', 'content-length': '51200' } };
  // an SVG sent without a length whose body stalls: read to measure it, it times out part-way
  if (url === 'https://img.example/stalls.svg') return { body: new ReadableStream({ pull(c) { c.error(timeout()); } }), headers: { 'content-type': 'image/svg+xml' } };
  if (url === 'https://www.legacy.example/img/logo.png') return { body: 'png', headers: { 'content-type': 'image/png' } };
  return { status: 404 };
}

test('a whole-site check: links, images fetched once each, blocks on origin/main, skipped folders', async (t) => {
  const { dir, git } = project();
  if (!git) t.skip('git is needed for the origin/main blocks');
  try {
    await withFetch(site, async (calls) => {
      const r = await audit({ cwd: dir, token: 'test-token', out: path.join(dir, 'out', 'report.md'), log: quiet, renderPdf: noPdf });
      assert.deepEqual(r.checked, ['about.html', 'docs/guide.html', 'index.html', 'products/index.html', 'products/widget.html']);
      const of = (type) => r.findings.filter((f) => f.type === type).map((f) => `${f.page} ${f.value}${f.why ? ` | ${f.why}` : ''}${f.fix ? ` > ${f.fix}` : ''}`).sort();
      assert.deepEqual(of('image-breaks'), [
        'index.html /local.png | a path with no host, which preview can\'t fetch',
        'index.html https://content.da.live/acme/www/.index/missing.png | not in Document Authoring',
        'index.html https://img.example/big.svg | an SVG of 50 KB: preview refuses SVGs over 40 KB',
        'index.html https://img.example/page.png | answers with text/html, not an image',
        'index.html https://img.example/slow.png | no answer within 5 s (preview gives each image about 5 s)',
        'index.html https://img.example/stalls.svg | stopped loading part-way (too slow: preview gives each image about 5 s)',
      ]);
      assert.deepEqual(of('legacy-asset'), ['about.html https://www.legacy.example/img/logo.png', 'index.html https://www.legacy.example/img/logo.png']);
      assert.deepEqual(of('link-relative'), [
        'index.html https://www.legacy.example/products/widget > /products/widget',
        'products/widget.html https://main--www--acme.aem.page/products/ > /products/',
      ]);
      assert.deepEqual(of('link-legacy-style'), ['index.html /About > /about']);
      assert.deepEqual(of('not-in-da'), ['index.html /gone', 'index.html /redirected.html'], 'a row for /redirected doesn\'t catch /redirected.html');
      assert.deepEqual(r.redirected.map((f) => `${f.page} ${f.value}`), ['index.html /redirected']);
      assert.deepEqual(of('block-no-code'), ['index.html promo'], 'promo is only in the working tree, not on origin/main');
      assert.deepEqual(r.findings.filter((f) => f.type === 'alt-missing').map((f) => [f.page, f.count]), [['index.html', 2]], 'the metadata image needs no alt');
      const fetched = (u) => calls.filter((c) => c.url === u).length;
      assert.equal(fetched('https://www.legacy.example/img/logo.png'), 1, 'an image on two pages is fetched once');
      assert.equal(fetched(`${DA}/source/acme/www/.index/good.png`), 1);
      assert.equal(calls.filter((c) => c.url.includes('youtube')).length, 0, 'external links are not checked');
      const md = fs.readFileSync(r.reportPath, 'utf8');
      assert.match(md, /Blocks checked against origin\/main \([0-9a-f]{7}\)/);
      assert.match(md, /Skipped: \/drafts\/, \/docs\/library\/, and folders that start with "\."/);
      assert.match(md, /Redirects from DA's \/redirects\.json \(1 row\): 1 link to 1 path that isn't in DA has a row, so it redirects and isn't listed/);
      assert.match(md, /\(https:\/\/da\.live\/edit#\/acme\/www\/index\)/);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a batch: --path checks only that folder, against every page that exists', async () => {
  const { dir } = project();
  try {
    await withFetch(site, async (calls) => {
      const r = await audit({ cwd: dir, token: 'test-token', path: ['products'], out: path.join(dir, 'b.md'), log: quiet, renderPdf: noPdf });
      assert.deepEqual(r.checked, ['products/index.html', 'products/widget.html']);
      assert.equal(r.findings.filter((f) => f.type === 'not-in-da').length, 0, '/about exists outside the batch');
      assert.equal(calls.filter((c) => c.url.includes('/source/acme/www/index.html')).length, 0);
      const p = await audit({ cwd: dir, token: 'test-token', pages: ['https://www.legacy.example/about'], out: path.join(dir, 'p.md'), log: quiet, renderPdf: noPdf });
      assert.deepEqual(p.checked, ['about.html'], 'a legacy URL names our page');
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scope: --exclude inside a --path batch, a draft asked for by name, and --pages URLs that don\'t parse', async () => {
  const { dir } = project();
  const extra = {
    [`${DA}/list/acme/www/products`]: { body: [...lists.products, { name: 'archive' }] },
    [`${DA}/list/acme/www/products/archive`]: { body: [{ name: 'old', ext: 'html' }] },
    [`${DA}/list/acme/www/drafts`]: { body: [{ name: 'try', ext: 'html' }] },
    [`${DA}/source/acme/www/products/index.html`]: { body: page('<div><p><a href="/products/archive/old">archive</a> <a href="widget">widget</a></p></div>') },
    [`${DA}/source/acme/www/products/archive/old.html`]: { body: page('<div><p><a href="/gone-from-the-archive">x</a></p></div>') },
    [`${DA}/source/acme/www/drafts/try.html`]: { body: page('<div><p><a href="/about">about</a></p></div>') },
  };
  try {
    await withFetch((url, init) => extra[url] || site(url, init), async (calls) => {
      const r = await audit({ cwd: dir, token: 'test-token', path: ['products'], exclude: ['products/archive'], out: path.join(dir, 'e.md'), log: quiet, renderPdf: noPdf });
      assert.deepEqual(r.checked, ['products/index.html', 'products/widget.html'], 'the folder excluded inside the batch is left out');
      assert.equal(r.findings.filter((f) => f.type === 'not-in-da').length, 0, 'its pages still exist for the links to them');
      assert.match(fs.readFileSync(r.reportPath, 'utf8'), /Left out with --exclude: \/products\/archive\/\./);
      assert.equal(calls.filter((c) => c.url.endsWith('/list/acme/www/drafts')).length, 0, 'drafts/ isn\'t read for a batch elsewhere');

      const d = await audit({
        cwd: dir, token: 'test-token', pages: ['drafts/try', 'https://main--www--acme.aem.page/products/%E0%A4%A', 'https://'], out: path.join(dir, 'd.md'), log: quiet, renderPdf: noPdf,
      });
      assert.deepEqual(d.checked, ['drafts/try.html'], 'a page in drafts/ asked for by name');
      const md = fs.readFileSync(d.reportPath, 'utf8');
      assert.match(md, /Not this site's URLs, so not checked: https:\/\/\./);
      assert.match(md, /No document for 1 of the pages asked for: \/products\/%E0%A4%A\./);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('--out has to end in .md, and that\'s checked before anything is read', async () => {
  const { dir } = project();
  try {
    await withFetch(site, async (calls) => {
      await assert.rejects(audit({ cwd: dir, token: 'test-token', out: path.join(dir, 'report.txt'), log: quiet, renderPdf: noPdf }), /--out must end in \.md/);
      assert.equal(calls.length, 0);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the report\'s date and folder are in local time', () => {
  assert.equal(localStamp(new Date(2026, 11, 10, 21, 3, 5)), '2026-12-10T21-03-05');
});

test('--from reads a local folder and fetches nothing', async () => {
  const { dir } = project();
  const from = path.join(dir, 'import-work');
  fs.mkdirSync(path.join(from, 'products'), { recursive: true });
  fs.writeFileSync(path.join(from, 'index.html'), page('<div><p><a href="/products/widget">w</a> <a href="/gone">g</a> <a href="/old-page">o</a></p><p><img src="./hero.png" alt="Hero"><img src="https://www.legacy.example/img/logo.png" alt="L"><img src="https://img.example/x.png" alt="X"></p></div>'));
  fs.writeFileSync(path.join(from, 'products', 'widget.html'), page('<div><p>Widget</p></div>'));
  fs.writeFileSync(path.join(from, 'redirects.json'), JSON.stringify({ data: [{ source: '/old-page', destination: '/products/widget' }] }));
  try {
    await withFetch(() => { throw new Error('no request expected'); }, async (calls) => {
      const r = await audit({ cwd: dir, token: null, from: 'import-work', out: path.join(dir, 'l.md'), log: quiet, renderPdf: noPdf });
      assert.equal(calls.length, 0);
      assert.deepEqual(r.findings.map((f) => `${f.type} ${f.value}`).sort(), [
        'image-breaks ./hero.png', 'legacy-asset https://www.legacy.example/img/logo.png', 'not-in-da /gone',
      ]);
      assert.deepEqual(r.redirected.map((f) => f.value), ['/old-page'], 'the folder\'s own redirects sheet, lower-case headers too');
      const md = fs.readFileSync(r.reportPath, 'utf8');
      assert.match(md, /Read from import-work; pages outside it count as not in DA\. Images weren't fetched/);
      assert.match(md, /Redirects from redirects\.json in import-work \(1 row\)/);
      assert.ok(!md.includes(dir), 'the report names the folder, not this machine\'s path to it');
    });
    // signed in, but this account can't read the site: the folder is still checked
    await withFetch(() => ({ status: 403 }), async (calls) => {
      const r = await audit({ cwd: dir, token: 'test-token', from: 'import-work', out: path.join(dir, 'l2.md'), log: quiet, renderPdf: noPdf });
      assert.equal(calls.length, 1);
      assert.equal(r.findings.length, 3);
      assert.match(fs.readFileSync(r.reportPath, 'utf8'), /not in DA \(DA couldn't be read: Document Authoring refused/);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('--from . reads page-import\'s <path>.plain.html files as the pages, and no other HTML', async () => {
  const { dir } = project();
  const put = (f, body) => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), body);
  };
  // the project's own HTML, page-import's scrape and a package's files: none of them are pages
  put('head.html', '<meta name="viewport" content="width=device-width, initial-scale=1"><script src="/scripts/aem.js" type="module"></script>');
  put('404.html', '<html><body><main><div><p><a href="/help-404">help</a></p></div></main></body></html>');
  put('import-work/cleaned.html', '<html><body><main><div><p><a href="/scraped-only">scraped</a><img src="./images/scraped.png"></p></div></main></body></html>');
  put('node_modules/pkg/index.html', '<a href="/from-a-package">x</a>');
  put('index.plain.html', page('<div><p><a href="/products/">products</a></p></div>'));
  put('products/index.plain.html', page('<div><p><a href="/products/widget">widget</a> <a href="/">home</a></p></div>'));
  put('products/widget.plain.html', page('<div><p><a href="/products/">back</a> <a href="/gone">gone</a></p></div>'));
  try {
    await withFetch(() => { throw new Error('no request expected'); }, async () => {
      const r = await audit({ cwd: dir, token: null, from: '.', out: path.join(dir, 'qa', 'r.md'), log: quiet, renderPdf: noPdf });
      assert.deepEqual(r.checked, ['index.html', 'products/index.html', 'products/widget.html']);
      assert.deepEqual(r.findings.map((f) => `${f.page} ${f.type} ${f.value}`), ['products/widget.html not-in-da /gone'], 'links between the imported pages are fine');
      const md = fs.readFileSync(r.reportPath, 'utf8');
      assert.match(md, /\(https:\/\/da\.live\/edit#\/acme\/www\/products\/widget\)/);
      assert.doesNotMatch(md, /\.plain/);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the command: no site is one line and exit code 1, and so is a path Git Bash rewrote', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-lint-cli-'));
  try {
    const none = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8', env: { ...process.env, EDS_ORG: '', EDS_SITE: '' } });
    assert.equal(none.status, 1);
    assert.match(none.stderr, /^error: Which site\?/);
    const rewritten = spawnSync(process.execPath, [SCRIPT, '--org', 'acme', '--site', 'www', '--path', 'C:/Program Files/Git/products'], {
      cwd: dir, encoding: 'utf8', env: { ...process.env, DA_TOKEN: 'x' },
    });
    assert.equal(rewritten.status, 1);
    assert.match(rewritten.stderr, /looks like a path Git Bash rewrote/);
    const help = spawnSync(process.execPath, [SCRIPT, '--help'], { cwd: dir, encoding: 'utf8' });
    assert.equal(help.status, 0);
    assert.match(help.stdout, /^usage: node check\.mjs/);
    assert.match(help.stdout, /--from: read the documents from a local folder/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const { pandoc, typst } = findTools();
test('the PDF renders from the report, unbranded', { skip: !pandoc || !typst ? 'pandoc and typst are needed' : false }, async () => {
  const { dir } = project();
  try {
    await withFetch(site, async () => {
      const r = await audit({ cwd: dir, token: 'test-token', path: ['products'], out: path.join(dir, 'r.md'), log: quiet });
      assert.ok(fs.readFileSync(r.pdfPath).subarray(0, 5).equals(Buffer.from('%PDF-')));
      assert.match(renderPdf(r.reportPath), /brand: none, from front matter/);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
