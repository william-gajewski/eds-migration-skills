// A document of an Edge Delivery Services site, as HTML: its sections, its blocks, and each link and
// image with the block it's in. Document Authoring's source (<main> and the divs under it), a page's
// .plain.html (its top-level divs) and a rendered page (<main>) share that structure: a section is
// a div under <main> (or at the top level when there's no <main>), a block a section's div with a
// class, the first class its name. import-lint reads DA documents with it; project-outtake's
// facts.mjs reads live pages.
//
// No packages; Node 18 or later.

// classes on a section's divs that aren't blocks
export const NOT_BLOCKS = new Set(['metadata', 'section-metadata', 'library-metadata', 'default-content-wrapper']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

const decode = (v) => v.replace(/&quot;/gi, '"').replace(/&#x27;|&#39;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
function attr(attrs, name) {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : null;
}

// A document's links, images and blocks, each image and link with the block it's in (null for
// default content)
export function parseDocument(html) {
  const out = { links: [], images: [], blocks: [] };
  const stack = [];
  let sawMain = false;
  for (const m of String(html).matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g)) {
    const [, close, raw, attrs] = m;
    const tag = raw.toLowerCase();
    if (close) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const parent = stack[stack.length - 1];
    let role = 'inner';
    let block = parent ? parent.block : null;
    if (tag === 'main') {
      role = 'main';
      sawMain = true;
    } else if (tag === 'div' && (parent?.role === 'main' || (!sawMain && (!parent || parent.tag === 'body')))) {
      role = 'section';
    } else if (tag === 'div' && parent?.role === 'section') {
      const name = (attr(attrs, 'class') || '').trim().split(/\s+/)[0];
      if (name) {
        role = 'block';
        block = name;
        out.blocks.push(name);
      }
    }
    if (tag === 'a' || tag === 'area') {
      const href = attr(attrs, 'href');
      if (href !== null) out.links.push({ href: href.trim(), block });
    } else if (tag === 'img') {
      out.images.push({ src: (attr(attrs, 'src') || '').trim(), slot: 'img', alt: attr(attrs, 'alt') !== null, block });
    } else if (tag === 'source') {
      (attr(attrs, 'srcset') || attr(attrs, 'src') || '').split(',').map((c) => c.trim().split(/\s+/)[0]).filter(Boolean)
        .forEach((src) => out.images.push({ src, slot: 'source', alt: true, block }));
    }
    if (!VOID.has(tag) && !/\/\s*$/.test(attrs)) stack.push({ tag, role, block });
  }
  return out;
}
