// node --test adobe-eds-skills/project-outtake/scripts/check-urls.test.mjs
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { checkUrl, report, targets } from './check-urls.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-urls.mjs');
const exec = promisify(execFile);
const SITE = 'https://main--www--acme.aem.live';

// a stand-in site on 127.0.0.1: /ok, /moved (to /ok), /file.pdf, /slow-down (a 429 the first
// time), anything else 404
async function standIn() {
  let slowed = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/ok') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    else if (req.url === '/moved') res.writeHead(301, { location: '/ok' });
    else if (req.url === '/file.pdf') res.writeHead(200, { 'content-type': 'application/pdf' });
    else if (req.url === '/slow-down') {
      slowed += 1;
      res.writeHead(slowed === 1 ? 429 : 200, slowed === 1 ? { 'retry-after': '0' } : { 'content-type': 'text/html' });
    } else res.writeHead(404, { 'content-type': 'text/html' });
    res.end('body');
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => { server.close(resolve); }) };
}

test('targets: URLs as given, paths on the base, a path Git Bash rewrote undone, each once', () => {
  const said = console.error;
  console.error = () => {};
  try {
    const { urls, problems } = targets(['https://www.acme.example/a', '/about', 'shop/x', 'C:/Program Files/Git/nav', 'https://www.acme.example/a'], '', SITE);
    assert.deepEqual(urls, ['https://www.acme.example/a', `${SITE}/about`, `${SITE}/shop/x`, `${SITE}/nav`]);
    assert.deepEqual(problems, []);
  } finally { console.error = said; }
  assert.deepEqual(targets(['/about']), { urls: [], problems: ['/about: a path needs --base, the host to check it on'] });
});

test('targets: a list file of any kind, its paths only when they start with "/"', () => {
  const text = [
    '# links from the review',
    'https://www.legacy.example/doc.pdf',
    '/about',
    'url',
    '"https://www.acme.example/b",',
    'Source,Destination',
    '<loc>https://www.acme.example/c</loc>',
    '//not-a-path',
  ].join('\n');
  assert.deepEqual(targets([], text, SITE).urls, [
    'https://www.legacy.example/doc.pdf', 'https://www.acme.example/b', 'https://www.acme.example/c', `${SITE}/about`,
  ]);
});

test('checkUrl: status, where it redirects, the content type; a 429 waited out; no answer', async () => {
  const site = await standIn();
  try {
    assert.deepEqual(await checkUrl(`${site.base}/ok`), { url: `${site.base}/ok`, status: 200, location: null, type: 'text/html' });
    assert.deepEqual(await checkUrl(`${site.base}/moved`), { url: `${site.base}/moved`, status: 301, location: `${site.base}/ok`, type: null });
    assert.equal((await checkUrl(`${site.base}/file.pdf`)).type, 'application/pdf');
    assert.equal((await checkUrl(`${site.base}/missing`)).status, 404);
    assert.equal((await checkUrl(`${site.base}/slow-down`)).status, 200, 'the 429 was waited out');
  } finally { await site.close(); }
  const closed = await standIn();
  await closed.close();
  const gone = await checkUrl(`${closed.base}/ok`);
  assert.equal(gone.status, 0);
  assert.match(gone.error, /ECONNREFUSED|fetch failed/);
});

test('report: a line per URL, the counts, and a warning for what stayed rate limited', () => {
  const text = report([
    { url: `${SITE}/a`, status: 200, location: null, type: 'text/html' },
    { url: `${SITE}/b`, status: 301, location: `${SITE}/a`, type: null },
    { url: `${SITE}/c`, status: 429, location: null, type: null },
    { url: 'https://www.legacy.example/x', status: 0, error: 'ECONNREFUSED' },
  ]);
  assert.match(text, /^200 {2}https:\/\/main--www--acme\.aem\.live\/a {2}text\/html$/m);
  assert.match(text, /^301 {2}\S+\/b {2}-> \S+\/a$/m);
  assert.match(text, /^--- {2}https:\/\/www\.legacy\.example\/x {2}ECONNREFUSED$/m);
  assert.match(text, /4 checked: 2xx 1, 3xx 1, 4xx 1, no answer 1/);
  assert.match(text, /1 still rate limited after 5 tries/);
});

test('the command: checks paths on --base; with nothing to check, one line and exit code 1', async () => {
  const site = await standIn();
  try {
    const { stdout } = await exec(process.execPath, [SCRIPT, 'ok', 'missing', '--base', site.base]);
    assert.match(stdout, new RegExp(`^200 {2}${site.base}/ok`, 'm'));
    assert.match(stdout, /2 checked: 2xx 1, 4xx 1/);
  } finally { await site.close(); }
  await assert.rejects(exec(process.execPath, [SCRIPT]), (e) => e.code === 1 && /^error: nothing to check/.test(e.stderr));
});
