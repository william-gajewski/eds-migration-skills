// The sign-in token the DA and admin APIs take, read from where the sign-in tools cache it. Never
// print it, log it or write it to a file.
//
// No packages; Node 18 or later.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Sign in to Document Authoring. The output is the token, so it goes to /dev/null (PowerShell:
// > $null); da-auth-helper caches it in ~/.aem/da-token.json for about a day.
export const SIGN_IN = 'npx -y github:adobe-rnd/da-auth-helper token > /dev/null';

// A cached token this close to its expiry counts as expired: a run that starts with it would fail
// part-way
export const EXPIRY_MARGIN = 2 * 60 * 1000;

// The first usable token of: DA_TOKEN; the file DA_TOKEN_FILE names; ~/.aem/da-token.json
// (da-auth-helper); .hlx/.da-token.json in `dir` (aem content); and with `admin`,
// ~/.aem/ims-token.json, the admin API login that aem-project-management's auth caches. That one
// works for admin.hlx.page only, and only as an x-auth-token header, so it's for scripts that read
// the admin API and retry with that header. A file that's missing, can't be read or expires within
// EXPIRY_MARGIN is passed over. Without a token: null when `optional`, else an error that says how
// to sign in.
export function loadToken({
  optional = false, admin = false, dir = process.cwd(), env = process.env, home = os.homedir(), now = Date.now(),
} = {}) {
  if (env.DA_TOKEN) return env.DA_TOKEN;
  const files = [
    env.DA_TOKEN_FILE,
    path.join(home, '.aem', 'da-token.json'),
    path.join(dir, '.hlx', '.da-token.json'),
    admin && path.join(home, '.aem', 'ims-token.json'),
  ].filter(Boolean);
  let expired = false;
  const unreadable = [];
  for (const file of files) {
    let cached;
    try {
      cached = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') unreadable.push(file);
      continue;
    }
    const token = cached?.access_token || cached?.authToken || cached?.token;
    if (typeof token !== 'string' || !token) continue;
    // expires_at is in milliseconds (da-auth-helper), authTokenExpiry in seconds (the admin login)
    const expires = Number(cached.expires_at) || Number(cached.authTokenExpiry) * 1000 || 0;
    if (expires && expires < now + EXPIRY_MARGIN) {
      expired = true;
      continue;
    }
    return token;
  }
  if (optional) return null;
  const why = expired ? 'The cached DA token has expired' : 'No DA token found';
  const skipped = unreadable.length ? ` (couldn't read ${unreadable.join(', ')})` : '';
  throw new Error(`${why}${skipped}. Sign in: ${SIGN_IN} (the output is the token: keep it out of the terminal).`);
}
