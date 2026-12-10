// For the tests only: a stand-in for fetch that answers from a function and records every call, a
// throwaway project folder, and running a test inside one with its own home folder (so no real
// sign-in is read). Nothing leaves the machine.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function standIn(answer) {
  const calls = [];
  const fn = async (input, init = {}) => {
    const call = {
      method: (init.method || 'GET').toUpperCase(), url: String(input), headers: init.headers || {}, body: init.body,
    };
    calls.push(call);
    const r = (await answer(call)) || { status: 404 };
    const body = r.body === undefined || call.method === 'HEAD' ? null : (typeof r.body === 'string' ? r.body : JSON.stringify(r.body));
    return new Response(body, { status: r.status || 200, headers: r.headers || {} });
  };
  fn.calls = calls;
  return fn;
}

export const json = (call) => (typeof call.body === 'string' ? JSON.parse(call.body) : null);

// files: { "relative/path": string or object (written as JSON) }
export function project(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-rounds-'));
  Object.entries(files).forEach(([rel, content]) => {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' || Buffer.isBuffer(content) ? content : `${JSON.stringify(content, null, 2)}\n`);
  });
  return dir;
}

// fn() run in the project folder, with fetch answered by the stand-in, the home folder inside the
// project and the given Jira environment; everything is put back afterwards
export async function inProject(dir, fetchFn, fn, env = {}) {
  const was = {
    cwd: process.cwd(), fetch: globalThis.fetch, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, JIRA_EMAIL: process.env.JIRA_EMAIL, JIRA_API_TOKEN: process.env.JIRA_API_TOKEN, JIRA_CREDENTIALS_FILE: process.env.JIRA_CREDENTIALS_FILE,
  };
  const set = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  process.chdir(dir);
  if (fetchFn) globalThis.fetch = fetchFn;
  set('HOME', path.join(dir, '.home'));
  set('USERPROFILE', path.join(dir, '.home'));
  set('JIRA_EMAIL', env.JIRA_EMAIL);
  set('JIRA_API_TOKEN', env.JIRA_API_TOKEN);
  set('JIRA_CREDENTIALS_FILE', env.JIRA_CREDENTIALS_FILE);
  try {
    return await fn();
  } finally {
    process.chdir(was.cwd);
    globalThis.fetch = was.fetch;
    ['HOME', 'USERPROFILE', 'JIRA_EMAIL', 'JIRA_API_TOKEN', 'JIRA_CREDENTIALS_FILE'].forEach((k) => set(k, was[k]));
  }
}

export const quiet = () => {};
