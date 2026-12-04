// node --test adobe-eds-skills/import-lint/scripts/check.test.mjs
// DA responses and image URLs are stand-ins; the tests make no network requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { findTools } from '../../shared/pdf/render.mjs';
import { audit, renderPdf } from './check.mjs';
import { listProjects } from './projects.mjs';

const root = 'https://admin.da.live';
const auth = 'Bearer test-token';

function withFetch(answer, callback) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const result = answer(url, init) || { status: 404 };
    return new Response(result.body === undefined ? null : typeof result.body === 'string' ? result.body : JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: result.headers ?? {},
    });
  };
  return Promise.resolve(callback(calls)).finally(() => { globalThis.fetch = original; });
}

test('project list displays only site folders and authenticates each DA request', async () => {
  await withFetch((url) => {
    if (url === `${root}/list`) return { body: [{ name: 'acme' }, { name: 'other' }] };
    if (url === `${root}/list/acme`) return { body: [{ name: 'www' }, { name: 'docs', ext: 'html' }] };
    if (url === `${root}/list/other`) return { body: [{ name: 'store' }] };
    return { status: 404 };
  }, async (calls) => {
    const lines = [];
    const projects = await listProjects({ token: 'test-token', log: (line) => lines.push(line) });
    assert.deepEqual(projects, [{ org: 'acme', site: 'www' }, { org: 'other', site: 'store' }]);
    assert.match(lines[0], /Accessible DA projects/);
    assert.ok(calls.every(({ init }) => init.headers.Authorization === auth));
    assert.ok(calls.every(({ url }) => !url.includes('test-token')));
  });
});

test('audit reports missing page links, missing blocks, absolute URLs, bad images and missing alt', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-lint-'));
  fs.mkdirSync(path.join(dir, 'blocks', 'hero'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.migration'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.migration', 'redirects.config.json'), JSON.stringify({
    sources: [{ origin: 'https://legacy.example', prefix: '' }],
  }));
  const out = path.join(dir, 'report.md');
  try {
    await withFetch((url, init) => {
      if (url === `${root}/list/acme/www`) return { body: [{ name: 'index', ext: 'html' }, { name: 'about', ext: 'html' }, { name: 'about-us', ext: 'html' }] };
      if (url === `${root}/source/acme/www/redirects.json`) {
        // Return AEM Live format with data array and Source/Destination keys
        return {
          body: {
            total: 1,
            offset: 0,
            limit: 1,
            data: [{ Source: '/missing', Destination: '/about-us' }],
          },
        };
      }
      if (url === `${root}/source/acme/www/index.html`) return {
        body: '<div class="hero"><p>Welcome</p></div><div class="missing-widget"></div><a href="./about">Relative</a><a href="https://content.da.live/acme/www/about.html">DA URL</a><a href="https://legacy.example/About_Us.html">Imported legacy URL</a><a href="https://legacy.example/missing.html">Missing legacy URL</a><a href="/absent">Missing</a><a href="/missing">Has redirect</a><a href="https://www.example.test/path">External</a><img src="/assets/good.png" alt="Good"><img src="/assets/bad.png"><img src="https://images.example.test/broken.png" alt="Broken">',
      };
      if (url === `${root}/source/acme/www/about.html`) return { body: '<h1>About</h1>' };
      if (url === `${root}/source/acme/www/about-us.html`) return { body: '<h1>About us</h1>' };
      if (url === `${root}/source/acme/www/assets/good.png`) return { body: 'image' };
      if (url === `${root}/source/acme/www/assets/bad.png`) return { status: 404 };
      if (url === 'https://images.example.test/broken.png' && init.method === 'GET') {
        assert.equal(init.headers.Authorization, undefined, 'the DA token must never be sent to an external image host');
        return { status: 502 };
      }
      return { status: 404 };
    }, async () => {
      const result = await audit({
        org: 'acme', site: 'www', token: 'test-token', cwd: dir, out, log: () => {},
        pdfRenderer: (markdownFile, pdfFile) => {
          assert.equal(markdownFile, out);
          fs.writeFileSync(pdfFile, '%PDF-test');
          return 'PDF created';
        },
      });
      assert.equal(result.files.length, 3);
      assert.equal(result.missingLinks.length, 1, 'should not report /missing as broken since it has a redirect');
      assert.deepEqual(result.missingLinks.map(({ target }) => target), ['absent.html']);
      assert.equal(result.missingBlocks.length, 1);
      assert.equal(result.missingBlocks[0].name, 'missing-widget');
      assert.equal(result.brokenImages.length, 2);
      assert.equal(result.absoluteUrls.length, 5);
      assert.equal(result.missingAlt.length, 1);
      assert.equal(result.pdfPath, out.replace(/\.md$/, '.pdf'));
      assert.equal(result.csvPath, out.replace(/\.md$/, '.csv'));
      assert.equal(fs.readFileSync(result.pdfPath, 'utf8'), '%PDF-test');
      const report = fs.readFileSync(out, 'utf8');
      assert.match(report, /Pages checked: 3/);
      assert.match(report, /Pages with findings:/);
      assert.match(report, /See the accompanying CSV file/);
      assert.match(report, /Block implementation check: checked local blocks/);
      assert.match(report, /Broken page links: 1/, 'AEM Live redirects format should be recognized and not counted as broken');
      assert.match(report, /Missing block implementations: 1/);
      assert.match(report, /Unloadable images: 2/);
      const csv = fs.readFileSync(result.csvPath, 'utf8');
      assert.match(csv, /Page File,Page Title,Total Issues,Broken page link,Absolute URL to review,Image does not load,Image alternative text missing,DA Edit Link/);
      assert.match(csv, /index\.html,/);
      assert.ok(fs.existsSync(result.csvDetailedPath), 'detailed CSV should be created');
      const csvDetailed = fs.readFileSync(result.csvDetailedPath, 'utf8');
      assert.match(csvDetailed, /Page File,Page Title,Issue Type,Evidence,Suggested Fix,DA Edit Link/);
      assert.match(csvDetailed, /index\.html/);
      assert.match(csvDetailed, /Broken page link/);
      assert.match(csvDetailed, /Block implementation missing/);
      assert.match(csvDetailed, /https:\/\/da\.live\/edit#\/acme\/www\/index\.html/);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const { pandoc, typst } = findTools();
test('PDF renderer creates a PDF from the overview report Markdown', {
  skip: !pandoc || !typst ? 'pandoc and typst are needed for PDF rendering' : false,
}, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-lint-pdf-'));
  const markdownFile = path.join(dir, 'report.md');
  const pdfFile = path.join(dir, 'report.pdf');
  try {
    fs.writeFileSync(markdownFile, [
      '---',
      'title: "Import health report: acme/www"',
      'subtitle: "Overview of findings by issue type"',
      'date: "2026-12-03"',
      '---',
      '',
      '# Findings by type',
      '',
      'Broken page link: `/missing`.',
      '',
    ].join('\n'));
    renderPdf(markdownFile, pdfFile);
    assert.ok(fs.readFileSync(pdfFile).subarray(0, 5).equals(Buffer.from('%PDF-')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('authentication failures are explicit and token values are not included in errors', async () => {
  await withFetch(() => ({ status: 401 }), async () => {
    await assert.rejects(
      listProjects({ token: 'private-test-token', log: () => {} }),
      (error) => error.message.includes('HTTP 401') && !error.message.includes('private-test-token'),
    );
  });
});
