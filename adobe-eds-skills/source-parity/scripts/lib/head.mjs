// What a search engine reads in a page's HTML, and how two pages compare on it: the title, the
// description, the canonical URL, robots (the meta tag, and the X-Robots-Tag header), hreflang
// alternates, the Open Graph title, description and image, the Twitter card, the types of the
// JSON-LD blocks and the H1s; also <html lang> and the first paragraph of ten words or more, which
// Edge Delivery Services uses as the description when a page sets none. No packages: a tag reader
// that's good enough for <head>, not an HTML parser.

// ---- text ----

// HTML 4's Latin-1 entity names, from &nbsp; (160) to &yuml; (255), in code point order
const LATIN1 = ['nbsp', 'iexcl', 'cent', 'pound', 'curren', 'yen', 'brvbar', 'sect', 'uml', 'copy', 'ordf', 'laquo', 'not', 'shy',
  'reg', 'macr', 'deg', 'plusmn', 'sup2', 'sup3', 'acute', 'micro', 'para', 'middot', 'cedil', 'sup1', 'ordm', 'raquo', 'frac14',
  'frac12', 'frac34', 'iquest', 'Agrave', 'Aacute', 'Acirc', 'Atilde', 'Auml', 'Aring', 'AElig', 'Ccedil', 'Egrave', 'Eacute',
  'Ecirc', 'Euml', 'Igrave', 'Iacute', 'Icirc', 'Iuml', 'ETH', 'Ntilde', 'Ograve', 'Oacute', 'Ocirc', 'Otilde', 'Ouml', 'times',
  'Oslash', 'Ugrave', 'Uacute', 'Ucirc', 'Uuml', 'Yacute', 'THORN', 'szlig', 'agrave', 'aacute', 'acirc', 'atilde', 'auml',
  'aring', 'aelig', 'ccedil', 'egrave', 'eacute', 'ecirc', 'euml', 'igrave', 'iacute', 'icirc', 'iuml', 'eth', 'ntilde',
  'ograve', 'oacute', 'ocirc', 'otilde', 'ouml', 'divide', 'oslash', 'ugrave', 'uacute', 'ucirc', 'uuml', 'yacute', 'thorn', 'yuml'];
const NAMED = new Map([
  ['amp', 38], ['lt', 60], ['gt', 62], ['quot', 34], ['apos', 39], ['ndash', 8211], ['mdash', 8212], ['lsquo', 8216],
  ['rsquo', 8217], ['sbquo', 8218], ['ldquo', 8220], ['rdquo', 8221], ['bdquo', 8222], ['dagger', 8224], ['bull', 8226],
  ['hellip', 8230], ['prime', 8242], ['euro', 8364], ['trade', 8482],
  ...LATIN1.map((n, i) => [n, 160 + i]),
]);

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    let code;
    if (e[0] === '#') code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    else code = NAMED.get(e);
    if (!code || code > 0x10ffff) return m;
    return String.fromCodePoint(code);
  });
}

// visible text: tags out, entities decoded, white space as single spaces
export const clean = (s) => decodeEntities(String(s ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// ---- tags ----

const TAG = (name) => new RegExp(`<${name}\\b(?:[^>"']|"[^"]*"|'[^']*')*>`, 'gi');

function attrs(tag) {
  const out = {};
  const body = tag.replace(/^<[a-z0-9-]+/i, '').replace(/\/?>$/, '');
  for (const m of body.matchAll(/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const k = m[1].toLowerCase();
    if (!(k in out)) out[k] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

// the types a JSON-LD block declares: its own, its array's, its @graph's
function ldTypes(node, out) {
  if (Array.isArray(node)) node.forEach((n) => ldTypes(n, out));
  else if (node && typeof node === 'object') {
    [].concat(node['@type'] || []).forEach((t) => out.add(String(t)));
    if (node['@graph']) ldTypes(node['@graph'], out);
  }
}

// Everything the comparison needs from one page's HTML
export function readHead(html) {
  const doc = String(html || '').replace(/<!--[\s\S]*?-->/g, '');
  const types = new Set();
  let invalid = 0;
  [...doc.matchAll(/<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)].forEach(([, body]) => {
    try {
      ldTypes(JSON.parse(body.trim().replace(/^\/\/\s*<!\[CDATA\[|\/\/\s*\]\]>$/g, '')), types);
    } catch (e) {
      invalid += 1;
    }
  });
  const plain = doc.replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, '');
  const end = plain.search(/<\/head\s*>/i);
  const head = end > -1 ? plain.slice(0, end) : plain;
  const body = end > -1 ? plain.slice(end) : plain;

  const out = {
    title: '',
    description: '',
    canonical: '',
    robots: '',
    hreflang: {},
    og: { title: '', description: '', image: '' },
    twitterCard: '',
    jsonld: { types: [...types].sort(), invalid },
    h1: [],
    lang: '',
    firstParagraph: '',
  };
  const t = head.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  if (t) out.title = clean(t[1]);
  const robots = [];
  (head.match(TAG('meta')) || []).map(attrs).forEach((a) => {
    const name = (a.name || a.property || '').toLowerCase();
    const content = clean(a.content);
    if (name === 'description' && !out.description) out.description = content;
    else if (name === 'robots' && content) robots.push(content);
    else if (name === 'og:title' && !out.og.title) out.og.title = content;
    else if (name === 'og:description' && !out.og.description) out.og.description = content;
    else if (name === 'og:image' && !out.og.image) out.og.image = content;
    else if (name === 'twitter:card' && !out.twitterCard) out.twitterCard = content;
  });
  out.robots = robots.join(', ');
  (head.match(TAG('link')) || []).map(attrs).forEach((a) => {
    const rel = (a.rel || '').toLowerCase().split(/\s+/);
    if (rel.includes('canonical') && !out.canonical) out.canonical = a.href || '';
    if (rel.includes('alternate') && a.hreflang && !(a.hreflang.toLowerCase() in out.hreflang)) out.hreflang[a.hreflang.toLowerCase()] = a.href || '';
  });
  const html1 = (plain.match(TAG('html')) || [])[0];
  if (html1) out.lang = attrs(html1).lang || '';
  out.h1 = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)].map(([, x]) => clean(x)).filter(Boolean);
  for (const [, p] of body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)) {
    const text = clean(p);
    if (text.split(' ').length >= 10) {
      out.firstParagraph = text;
      break;
    }
  }
  return out;
}

// ---- comparing ----

export const SIGNALS = ['title', 'description', 'canonical', 'robots', 'hreflang', 'og:title', 'og:description', 'og:image', 'twitter:card', 'json-ld', 'h1'];

// Edge Delivery Services' own hosts send X-Robots-Tag: noindex by design; the production domain doesn't
export const isPlatformHost = (host) => /\.(aem|hlx)\.(page|live)$/i.test(String(host));

// a description cut short ends in three dots or an ellipsis character (code point 8230)
const TRAILING_ELLIPSIS = new RegExp(`\\s*(\\.\\.\\.|${String.fromCharCode(8230)})$`);

const textVerdict = (o, s) => {
  if (!o && !s) return 'neither';
  if (!o) return 'missing';
  if (!s) return 'extra';
  return o === s ? 'same' : 'differs';
};

const pathOf = (u, base) => {
  try {
    return decodeURI(new URL(u, base).pathname);
  } catch (e) {
    return null;
  }
};

export function robotsFlags(meta, header) {
  const t = `${meta || ''},${header || ''}`.toLowerCase();
  const has = (w) => new RegExp(`(^|[\\s,:])${w}($|[\\s,])`).test(t);
  return { noindex: has('noindex') || has('none'), nofollow: has('nofollow') || has('none') };
}
const robotsText = (f) => `${f.noindex ? 'noindex' : 'index'}, ${f.nofollow ? 'nofollow' : 'follow'}`;

// Compare our page with the legacy page. o and s: { url, status, head (readHead), xRobots,
// imageStatus }. ctx.toOurs(url) maps a legacy URL to our path, or null.
export function compare(o, s, ctx = {}) {
  const res = {};
  const oh = o.head;
  const sh = s.head;

  // title: a constant suffix on every legacy title is a pattern worth naming
  const title = { verdict: textVerdict(oh.title, sh.title), ours: oh.title, source: sh.title };
  if (title.verdict === 'differs' && sh.title.startsWith(oh.title) && oh.title) title.suffix = sh.title.slice(oh.title.length);
  res.title = title;

  const description = { verdict: textVerdict(oh.description, sh.description), ours: oh.description, source: sh.description };
  if (oh.description && oh.firstParagraph && oh.firstParagraph.startsWith(oh.description.replace(TRAILING_ELLIPSIS, ''))) {
    description.generated = true;
    description.note = 'none in the metadata: the platform used the first paragraph';
  }
  res.description = description;

  // canonical: the path ours names should be the legacy canonical's path here (or our own page's,
  // when the legacy page has none). Hosts differ by design before cutover.
  const oursPath = pathOf(o.url);
  const canonical = { ours: oh.canonical, source: sh.canonical };
  if (!oh.canonical) canonical.verdict = sh.canonical ? 'missing' : 'neither';
  else {
    const got = pathOf(oh.canonical, o.url);
    let want = oursPath;
    if (sh.canonical) {
      try { want = ctx.toOurs?.(new URL(sh.canonical, s.url).href) ?? null; } catch (e) { want = null; }
    }
    canonical.host = (() => { try { return new URL(oh.canonical, o.url).host; } catch (e) { return ''; } })();
    if (!sh.canonical) canonical.verdict = got === oursPath ? 'extra' : 'differs';
    else canonical.verdict = want !== null && want !== undefined && got === want ? 'same' : 'differs';
    if (canonical.verdict === 'differs') canonical.note = want ? `expected ${want}` : 'the legacy canonical is on another site';
  }
  res.canonical = canonical;

  // robots: the meta tag and the header, but not the header the platform's own hosts send
  let oursHost = '';
  try { oursHost = new URL(o.url).host; } catch (e) { /* none */ }
  const of = robotsFlags(oh.robots, isPlatformHost(oursHost) ? '' : o.xRobots);
  const sf = robotsFlags(sh.robots, s.xRobots);
  const robots = { ours: robotsText(of), source: robotsText(sf), verdict: of.noindex === sf.noindex && of.nofollow === sf.nofollow ? 'same' : 'differs' };
  if (of.noindex && !sf.noindex) robots.note = 'now noindex';
  else if (!of.noindex && sf.noindex) robots.note = 'now indexable';
  else if (of.nofollow !== sf.nofollow) robots.note = of.nofollow ? 'now nofollow' : 'now followed';
  res.robots = robots;

  const ol = Object.keys(oh.hreflang).sort();
  const sl = Object.keys(sh.hreflang).sort();
  const lost = sl.filter((l) => !ol.includes(l));
  const hreflang = { ours: ol.join(' '), source: sl.join(' ') };
  if (!ol.length && !sl.length) hreflang.verdict = 'neither';
  else if (lost.length) {
    hreflang.verdict = 'missing';
    hreflang.note = `${ol.length ? 'missing' : 'none in the head'}: ${lost.join(' ')}`;
  } else hreflang.verdict = sl.length ? (ol.length === sl.length ? 'same' : 'extra') : 'extra';
  res.hreflang = hreflang;

  res['og:title'] = { verdict: textVerdict(oh.og.title, sh.og.title), ours: oh.og.title, source: sh.og.title };
  res['og:description'] = { verdict: textVerdict(oh.og.description, sh.og.description), ours: oh.og.description, source: sh.og.description };
  const image = { verdict: textVerdict(oh.og.image ? 'set' : '', sh.og.image ? 'set' : ''), ours: oh.og.image, source: sh.og.image };
  if (oh.og.image && o.imageStatus !== undefined && o.imageStatus !== 200) {
    image.verdict = 'broken';
    image.note = `our image answers ${o.imageStatus}`;
  }
  res['og:image'] = image;
  res['twitter:card'] = { verdict: textVerdict(oh.twitterCard, sh.twitterCard), ours: oh.twitterCard, source: sh.twitterCard };

  const ot = oh.jsonld.types;
  const st = sh.jsonld.types;
  const gone = st.filter((x) => !ot.includes(x));
  const ld = { ours: ot.join(' '), source: st.join(' ') };
  if (oh.jsonld.invalid) {
    ld.verdict = 'broken';
    ld.note = `${oh.jsonld.invalid} JSON-LD block(s) on ours don't parse`;
  } else if (!ot.length && !st.length) ld.verdict = 'neither';
  else if (gone.length) {
    ld.verdict = 'missing';
    ld.note = `missing: ${gone.join(' ')}`;
  } else ld.verdict = st.length ? 'same' : 'extra';
  res['json-ld'] = ld;

  const h1 = { verdict: textVerdict(oh.h1[0] || '', sh.h1[0] || ''), ours: oh.h1.join(' | '), source: sh.h1.join(' | ') };
  if (oh.h1.length > 1) h1.note = `${oh.h1.length} H1s on ours`;
  res.h1 = h1;
  return res;
}
