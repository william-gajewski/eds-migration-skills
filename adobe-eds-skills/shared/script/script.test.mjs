// node --test adobe-eds-skills/shared/script/script.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMain, parseArgs, pool } from './script.mjs';
import { parseArgs as redirectsArgs } from '../../legacy-redirects/scripts/lib/site.mjs';
import { parseArgs as publishArgs } from '../../safe-publish/scripts/lib/eds.mjs';
import { parseArgs as parityArgs } from '../../source-parity/scripts/lib/common.mjs';

const SCRIPT = pathToFileURL(fileURLToPath(new URL('./script.mjs', import.meta.url))).href;

test('parseArgs: values, bare flags and positionals', () => {
  assert.deepEqual(parseArgs(['a', '--org', 'acme', '--site=www', '--dry-run', '--ref', 'main', 'b']), {
    opts: {
      org: 'acme', site: 'www', 'dry-run': true, ref: 'main',
    },
    pos: ['a', 'b'],
  });
  // a bare flag takes the next word when it isn't a flag: put positionals first, or use `flags`
  assert.deepEqual(parseArgs(['--dry-run', 'b']), { opts: { 'dry-run': 'b' }, pos: [] });
  // a flag followed by another flag, or last, is true; "=" keeps everything after the first one
  assert.deepEqual(parseArgs(['--no-fetch', '--out', 'x', '--q=a=b', '--empty=', '--last']).opts, {
    'no-fetch': true, out: 'x', q: 'a=b', empty: '', last: true,
  });
  // a negative number is a value, not a flag
  assert.equal(parseArgs(['--offset', '-5']).opts.offset, '-5');
});

test('parseArgs: a repeated key keeps its last value, or collects with repeat', () => {
  const argv = ['--url', 'a', '--url=b', '--url', 'c'];
  assert.equal(parseArgs(argv).opts.url, 'c');
  assert.deepEqual(parseArgs(argv, { repeat: true }).opts.url, ['a', 'b', 'c']);
  assert.equal(parseArgs(['--url', 'a'], { repeat: true }).opts.url, 'a', 'one value stays a string');
  // a name that Object.prototype also has is still a new key
  assert.equal(parseArgs(['--constructor', 'x'], { repeat: true }).opts.constructor, 'x');
});

test('parseArgs: flags never take a value', () => {
  assert.deepEqual(parseArgs(['--png', 'report.md', '--brand', 'none'], { flags: ['png'] }), {
    opts: { png: true, brand: 'none' }, pos: ['report.md'],
  });
  assert.deepEqual(parseArgs(['--png', 'report.md'], { flags: new Set(['png']) }).pos, ['report.md']);
});

test('parseArgs: each skill keeps its convention', () => {
  const argv = ['x', '--list', 'a.csv', '--list=b.csv', '--no-da'];
  // legacy-redirects and source-parity collect repeated keys (--prefix, --list, --url)
  assert.deepEqual(redirectsArgs(argv), { opts: { list: ['a.csv', 'b.csv'], 'no-da': true }, pos: ['x'] });
  assert.deepEqual(parityArgs(argv), { opts: { list: ['a.csv', 'b.csv'], 'no-da': true }, pos: ['x'] });
  // safe-publish keeps the last value
  assert.deepEqual(publishArgs(argv), { opts: { list: 'b.csv', 'no-da': true }, pos: ['x'] });
});

test('pool: results in order, never more than size at a time, with the index', async () => {
  let running = 0;
  let most = 0;
  const seen = [];
  const out = await pool([30, 5, 20, 1, 10, 2], 2, async (ms, i) => {
    running += 1;
    most = Math.max(most, running);
    seen.push(i);
    await new Promise((resolve) => { setTimeout(resolve, ms); });
    running -= 1;
    return ms * 10;
  });
  assert.deepEqual(out, [300, 50, 200, 10, 100, 20]);
  assert.equal(most, 2);
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4, 5]);
});

test('pool: at least one worker, and an empty list', async () => {
  for (const size of [0, -3, NaN, undefined, '2']) {
    assert.deepEqual(await pool([1, 2, 3], size, async (x) => x * 2), [2, 4, 6], `size ${size}`);
  }
  assert.deepEqual(await pool([], 4, async () => assert.fail('not called')), []);
});

test('pool: an error rejects, and no new item starts after it', async () => {
  const started = [];
  await assert.rejects(pool([1, 2, 3, 4, 5, 6], 2, async (x) => {
    started.push(x);
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    if (x === 2) throw new Error('boom');
    return x;
  }), /boom/);
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  assert.ok(started.length <= 3, `started ${started.join(', ')}`);
});

// a script in a temp folder that imports this module and prints what isMain says
function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'script-'));
  fs.mkdirSync(path.join(dir, 'real'));
  const main = path.join(dir, 'real', 'main.mjs');
  fs.writeFileSync(main, `import { isMain } from '${SCRIPT}';\nconsole.log(isMain(import.meta.url) ? 'main' : 'imported');\n`);
  fs.writeFileSync(path.join(dir, 'real', 'other.mjs'), "import './main.mjs';\n");
  return { dir, main };
}
const node = (file) => spawnSync(process.execPath, [file], { encoding: 'utf8' });

test('isMain: the started script, not one it imports', () => {
  const { dir, main } = scratch();
  try {
    assert.equal(node(main).stdout.trim(), 'main');
    assert.equal(node(path.join(dir, 'real', 'other.mjs')).stdout.trim(), 'imported');
    assert.equal(isMain(pathToFileURL(main).href), false, 'this process was started with another file');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('isMain: started through a linked folder', () => {
  const { dir } = scratch();
  try {
    // a junction on Windows (no admin rights needed), a symlink elsewhere
    fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'link'), 'junction');
    assert.equal(node(path.join(dir, 'link', 'main.mjs')).stdout.trim(), 'main');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run: an error is one line on stderr and exit code 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'script-'));
  try {
    const file = path.join(dir, 'fails.mjs');
    fs.writeFileSync(file, `import { run } from '${SCRIPT}';\nrun(async () => { throw new Error('no config'); });\n`);
    const r = node(file);
    assert.equal(r.status, 1);
    assert.equal(r.stderr.trim(), 'error: no config');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
