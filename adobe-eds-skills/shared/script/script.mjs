// What every skill script needs: its arguments, whether it's the script node was started with, a
// pool that runs async work a few at a time, one-line errors, and the browser user agents its
// requests present. The sign-in token is in token.mjs.
//
// Skill scripts import these from here, some through their skill's scripts/lib/. The starter kit's
// checks (migration-kickoff/templates/checks/) are copied into client projects, so they keep their
// own parseArgs and pool, and send Playwright's own user agent.
//
// No packages; Node 18 or later.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Some sites, and bot rules on CDNs, turn away clients that don't look like a browser, so requests
// present themselves as a current Chrome, in the reduced form Chrome sends: no minor version, and on
// Android "Android 10; K" whatever the phone (since Chrome 110). Chrome 158 was the stable version
// on 2026-12-02. Bump it here when it gets old: it's the only copy.
export const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
export const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';

// --key value, --key=value and a bare --flag (true); everything else is positional, in order. A
// key given more than once keeps its last value, or with `repeat` collects its values in an array.
// Keys in `flags` never take a value, so `--png file.md` leaves file.md positional.
export function parseArgs(argv = process.argv.slice(2), { repeat = false, flags = [] } = {}) {
  const opts = {};
  const pos = [];
  const bare = new Set(flags);
  const set = (key, value) => {
    opts[key] = repeat && Object.hasOwn(opts, key) ? [].concat(opts[key], value) : value;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) pos.push(a);
    else {
      const eq = a.indexOf('=');
      const key = eq > -1 ? a.slice(2, eq) : a.slice(2);
      if (eq > -1) set(key, a.slice(eq + 1));
      else if (!bare.has(key) && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        set(key, argv[i + 1]);
        i += 1;
      } else set(key, true);
    }
  }
  return { opts, pos };
}

// true when the module is the script node was started with. node resolves symlinks and junctions
// in that script's path before it sets import.meta.url, so the path it was given is resolved too:
// a script started through a linked folder (a project's .claude/skills, say) still runs.
export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  const real = (p) => {
    try {
      return fs.realpathSync(p);
    } catch (e) {
      return path.resolve(p);
    }
  };
  return real(fileURLToPath(metaUrl)) === real(process.argv[1]);
}

// fn(item, index) over the items, at most `size` at a time (at least one); the results come back
// in the items' order. After an error no new item starts, and the error rejects the pool.
export async function pool(items, size, fn) {
  const out = new Array(items.length);
  const workers = Math.max(1, Math.min(Math.floor(Number(size)) || 1, items.length));
  let next = 0;
  let failed = false;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (!failed && next < items.length) {
      const i = next;
      next += 1;
      try {
        out[i] = await fn(items[i], i);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  }));
  return out;
}

// Run a script's main: an error prints as one line (no stack trace) and exits with code 1
export async function run(main) {
  try {
    await main();
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
