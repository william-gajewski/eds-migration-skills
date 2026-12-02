// node --test adobe-eds-skills/shared/script/token.test.mjs
// Every case runs against a throwaway home and project folder: the real sign-in caches are never read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { EXPIRY_MARGIN, SIGN_IN, loadToken } from './token.mjs';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const HOUR = 60 * 60 * 1000;

function folders(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'token-'));
  const home = path.join(root, 'home');
  const dir = path.join(root, 'project');
  Object.entries(files).forEach(([rel, body]) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
  });
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(dir, { recursive: true });
  const load = (opts = {}) => loadToken({
    home, dir, now: NOW, env: {}, ...opts,
  });
  return {
    root, home, dir, load, done: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

test('DA_TOKEN wins over every file', () => {
  const f = folders({ 'home/.aem/da-token.json': { access_token: 'from-file', expires_at: NOW + HOUR } });
  try {
    assert.equal(f.load({ env: { DA_TOKEN: 'from-env' } }), 'from-env');
  } finally {
    f.done();
  }
});

test('the files in order: DA_TOKEN_FILE, da-auth-helper, aem content', () => {
  const f = folders({
    'elsewhere.json': { access_token: 'named', expires_at: NOW + HOUR },
    'home/.aem/da-token.json': { access_token: 'helper', expires_at: NOW + HOUR },
    'project/.hlx/.da-token.json': { token: 'aem-content' },
  });
  try {
    assert.equal(f.load({ env: { DA_TOKEN_FILE: path.join(f.root, 'elsewhere.json') } }), 'named');
    assert.equal(f.load(), 'helper');
    assert.equal(f.load({ env: { DA_TOKEN_FILE: path.join(f.root, 'missing.json') } }), 'helper', 'a missing named file is passed over');
    fs.rmSync(path.join(f.home, '.aem', 'da-token.json'));
    assert.equal(f.load(), 'aem-content', 'a token without an expiry is used');
  } finally {
    f.done();
  }
});

test('a token that expires within the margin is passed over', () => {
  const f = folders({
    'home/.aem/da-token.json': { access_token: 'nearly-gone', expires_at: NOW + EXPIRY_MARGIN - 1 },
    'project/.hlx/.da-token.json': { access_token: 'fresh', expires_at: NOW + EXPIRY_MARGIN + 1000 },
  });
  try {
    assert.equal(f.load(), 'fresh');
    fs.rmSync(path.join(f.dir, '.hlx'), { recursive: true });
    assert.throws(() => f.load(), (e) => e.message.startsWith('The cached DA token has expired.') && e.message.includes(SIGN_IN));
    assert.equal(f.load({ optional: true }), null);
  } finally {
    f.done();
  }
});

test('the admin login counts only for admin API reads', () => {
  const f = folders({ 'home/.aem/ims-token.json': { authToken: 'admin-login', authTokenExpiry: (NOW + HOUR) / 1000 } });
  try {
    assert.equal(f.load({ optional: true }), null, 'not for DA');
    assert.equal(f.load({ admin: true }), 'admin-login');
    fs.writeFileSync(path.join(f.home, '.aem', 'ims-token.json'), JSON.stringify({ authToken: 'old', authTokenExpiry: (NOW - HOUR) / 1000 }));
    assert.equal(f.load({ admin: true, optional: true }), null, 'its expiry is in seconds');
    fs.writeFileSync(path.join(f.home, '.aem', 'da-token.json'), JSON.stringify({ access_token: 'helper', expires_at: NOW + HOUR }));
    assert.equal(f.load({ admin: true }), 'helper', 'the DA sign-in comes first');
  } finally {
    f.done();
  }
});

test('an unreadable file is passed over and named, and no token is ever in a message', () => {
  const f = folders({
    'home/.aem/da-token.json': '{ "access_token": "half-writt',
    'project/.hlx/.da-token.json': { access_token: 'secret-but-expired', expires_at: NOW - HOUR },
  });
  try {
    assert.throws(() => f.load(), (e) => {
      assert.match(e.message, /^The cached DA token has expired \(couldn't read .*da-token\.json\)\. Sign in: npx -y github:adobe-rnd\/da-auth-helper token > \/dev\/null/);
      assert.ok(!e.message.includes('secret-but-expired') && !e.message.includes('half-writt'));
      return true;
    });
    fs.rmSync(path.join(f.dir, '.hlx'), { recursive: true });
    assert.throws(() => f.load(), /^Error: No DA token found \(couldn't read /);
  } finally {
    f.done();
  }
});

test('a file without a token, or with a token that is not a string, is passed over', () => {
  const f = folders({
    'home/.aem/da-token.json': { expires_at: NOW + HOUR },
    'project/.hlx/.da-token.json': { access_token: { nested: true } },
  });
  try {
    assert.equal(f.load({ optional: true }), null);
    assert.throws(() => f.load(), /^Error: No DA token found\. Sign in:/);
  } finally {
    f.done();
  }
});
