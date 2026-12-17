// Whether a host serves a path now, past any cache: progress-report's checks of what a span
// published, and project-outtake's facts.mjs, which checks every published page and reads its
// <head> for the title, the description and the template.
//
// No packages; Node 18 or later. Requests go through shared/script/fetch.mjs.
import { pacedFetch } from '../script/fetch.mjs';
import { DESKTOP_UA } from '../script/script.mjs';

export const HEAD_MAX = 65536;

const encodePath = (p) => p.split('/').map((s) => {
  try { return encodeURIComponent(decodeURIComponent(s)); } catch (e) { return encodeURIComponent(s); }
}).join('/');

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ',
};
const decode = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return ENTITIES[e.toLowerCase()] ?? m;
});

// a page's head: { title, description, template }, each null when it isn't there ('' when empty)
export function headFacts(html) {
  const meta = (name) => {
    const tag = String(html).match(new RegExp(`<meta\\b[^>]*\\bname=["']${name}["'][^>]*>`, 'i'));
    if (!tag) return null;
    const content = tag[0].match(/\bcontent=(["'])([\s\S]*?)\1/i);
    return content ? decode(content[2]).trim() : '';
  };
  const title = String(html).match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return { title: title ? decode(title[1]).trim() : null, description: meta('description'), template: meta('template') };
}

export const BODY_MAX = 2000000;

// the response's text, at most `max` characters, or up to </head> with untilHead; the rest isn't
// downloaded
async function readText(res, { max, untilHead = false }) {
  const reader = res.body?.getReader?.();
  if (!reader) return '';
  const dec = new TextDecoder();
  let text = '';
  try {
    while (text.length < max) {
      const { done, value } = await reader.read();
      if (done) break;
      text += dec.decode(value, { stream: true });
      if (untilHead && /<\/head>/i.test(text)) break;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return text.slice(0, max);
}
const headOf = (text) => {
  const end = text.search(/<\/head>/i);
  return end >= 0 ? text.slice(0, end) : text.slice(0, HEAD_MAX);
};

// { found: 'live' (or 'on preview' when host is 'preview') | 'redirected' (with to) | 'not found'
// | 'protected' | 'answered <status>' | 'no answer (<error>)' }. A sheet is asked for one row. With
// { head: true }, a page served as HTML also gives head: headFacts() of its <head>; with
// { body: true }, that and html, the page itself (at most BODY_MAX characters).
export async function checkPath(base, p, kind, host = 'live', { head = false, body = false } = {}) {
  const bust = `nocache=${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const url = `${base}${encodePath(p)}${kind === 'sheet' ? `?limit=1&${bust}` : `?${bust}`}`;
  let r;
  try {
    r = await pacedFetch(url, {
      redirect: 'manual', cache: 'no-store', headers: { 'User-Agent': DESKTOP_UA }, timeoutMs: 20000,
    });
  } catch (e) {
    return { found: `no answer (${e.name === 'TimeoutError' ? 'timeout' : (e.cause?.code || e.message)})` };
  }
  if (r.status === 200) {
    const found = host === 'preview' ? 'on preview' : 'live';
    const html = /html/i.test(r.headers.get('content-type') || '');
    if (html && body) {
      const text = await readText(r, { max: BODY_MAX });
      return { found, head: headFacts(headOf(text)), html: text };
    }
    if (html && head) return { found, head: headFacts(headOf(await readText(r, { max: HEAD_MAX, untilHead: true }))) };
    if (r.body?.cancel) await r.body.cancel().catch(() => {});
    return { found };
  }
  if (r.body?.cancel) await r.body.cancel().catch(() => {});
  if (r.status >= 300 && r.status < 400) {
    const loc = (r.headers.get('location') || '').replace(base, '').replace(/[?&]nocache=[^&]*$/, '');
    return { found: 'redirected', to: loc };
  }
  if (r.status === 404) return { found: 'not found' };
  if (r.status === 401 || r.status === 403) return { found: 'protected' };
  return { found: `answered ${r.status}` };
}

// whether an endpoint would take a form's POST from a page at `origin`: one CORS preflight
// (OPTIONS), as a browser sends before posting JSON; nothing is submitted. { accepts, status,
// allowOrigin } or { error }
export async function acceptsOrigin(endpoint, origin) {
  let r;
  try {
    r = await pacedFetch(endpoint, {
      method: 'OPTIONS',
      redirect: 'manual',
      headers: {
        'User-Agent': DESKTOP_UA, Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type',
      },
      timeoutMs: 15000,
    });
  } catch (e) {
    return { error: e.name === 'TimeoutError' ? 'no answer (timeout)' : `no answer (${e.cause?.code || e.message})` };
  }
  if (r.body?.cancel) await r.body.cancel().catch(() => {});
  const allowOrigin = r.headers.get('access-control-allow-origin');
  return { accepts: Boolean(allowOrigin) && (allowOrigin === '*' || allowOrigin === origin), status: r.status, allowOrigin };
}
