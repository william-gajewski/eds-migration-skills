// Requests that stay under the platform's rate limits: a schedule per host, and a rate limit waited
// out rather than reported as a failure.
//
// aem.live and aem.page allow 200 requests a second from one IP per host name, and the admin API 10
// a second per project; beyond that they answer 429. Throttled previews answer 503 with an x-error
// header that contains "(429)" (https://www.aem.live/docs/limits, checked 2026-12-16). So
// pacedFetch spaces the requests to each host: the admin APIs (admin.hlx.page, admin.da.live) at 8
// a second, *.aem.live and *.aem.page at 100 (half the limit: other tools may be running too), and
// any other host (legacy and client sites, GitHub, PageSpeed Insights) at 10. A 429, or a 503 whose
// x-error says (429), waits for x-retry-after or retry-after (in seconds, at most 90), else 2, 4, 8
// then 16 seconds, and tries again: 5 tries in all. Nothing else is retried: a 5xx, a timeout or a
// network error goes back to the caller as it came (legacy-redirects stops on them; retries were
// declined on 2026-12-01).
//
// limiter(rate) is one schedule for every host a caller sends to (legacy-redirects' adminFetch and
// siteFetch). Neither adds headers: callers send their own user agent (DESKTOP_UA). An init's
// timeoutMs, if given, is a time limit for each try rather than for the whole call.
//
// No packages; Node 18 or later.

export const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export const TRIES = 5;
export const MAX_WAIT_S = 90;
export const DEFAULT_RATE = 10;
const RATES = [
  [/^admin\.(hlx\.page|da\.live)$/i, 8],
  [/\.aem\.(live|page)$/i, 100],
];

// requests a second to a host (its name, without the port)
export const rateFor = (host) => (RATES.find(([re]) => re.test(String(host).replace(/:\d+$/, ''))) || [null, DEFAULT_RATE])[1];

// a rate limit's answer: a 429, or a 503 whose x-error says (429)
export const isRateLimited = (res) => res.status === 429
  || (res.status === 503 && /\(429\)/.test(res.headers?.get?.('x-error') || ''));

// how long to wait after try `attempt` (1, 2, ...) before the next, in milliseconds: the header's
// seconds, else 2 to the power of the attempt, at most MAX_WAIT_S, plus a quarter second
export function waitMs(res, attempt) {
  const raw = res.headers?.get?.('x-retry-after') ?? res.headers?.get?.('retry-after');
  const given = raw === null || raw === undefined || String(raw).trim() === '' ? NaN : Number(raw);
  const s = Number.isFinite(given) && given >= 0 ? given : 2 ** attempt;
  return Math.min(s, MAX_WAIT_S) * 1000 + 250;
}

// one schedule: each request takes the next slot, 1000 / rate milliseconds after the one before
function schedule(rate) {
  let slot = 0;
  return async () => {
    const now = Date.now();
    const at = Math.max(now, slot);
    slot = at + 1000 / rate;
    if (at > now) await sleep(at - now);
  };
}

async function send(next, url, init, tries) {
  const { timeoutMs, ...rest } = init || {};
  for (let attempt = 1; ; attempt += 1) {
    await next();
    const res = await fetch(url, timeoutMs ? { ...rest, signal: AbortSignal.timeout(timeoutMs) } : rest);
    if (!isRateLimited(res) || attempt >= tries) return res;
    if (res.body?.cancel) res.body.cancel().catch(() => {});
    await sleep(waitMs(res, attempt));
  }
}

// fetch(url, init) on one schedule for every host, `rate` requests a second
export function limiter(rate, tries = TRIES) {
  const next = schedule(rate);
  return (url, init = {}) => send(next, url, init, tries);
}

// fetch(url, init) on a schedule per host, at rateFor(host) requests a second
const hosts = new Map();
export function pacedFetch(url, init = {}) {
  const { host } = new URL(url);
  if (!hosts.has(host)) hosts.set(host, schedule(rateFor(host)));
  return send(hosts.get(host), url, init, TRIES);
}
