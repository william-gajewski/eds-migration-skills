// The PDF renderer of the migration skills' documents: project-intake's work plan,
// progress-report's reports, project-outtake's handover, review-rounds' reply to a review round,
// team-availability's internal note and import-lint's author report. Each of those skills runs it
// through its own scripts/render-pdf.mjs, which calls cli() here (see README.md).
//
// pandoc reads the Markdown into its JSON form, escapeMarkers() fixes what pandoc's typst writer
// would leave for typst to misread, and pandoc turns that into typst with template.typ, in a
// scratch copy beside the Markdown that starts with the brand and the options. typst writes the
// PDF with the fonts in fonts/ (and in the brand's own fonts/, if it has one). The scratch files
// are deleted; the Markdown is kept. Pandoc reads it without "smart" typography, so "--" in host
// names (main--site--org.aem.live) stays two hyphens.
//
// The brand (logo, colours, team credit) is the first that's set of: --brand, the front matter's
// brand, the brand in the nearest .migration/project.json (from the Markdown's folder up to the
// repository's root), and DEFAULT_BRAND. Brands are the folders in brands/; "none" has no logo
// and no credit. See README.md.
//
// usage: node render-pdf.mjs <file.md> [<file.pdf>] [--brand <name>] [--paper us-letter|a4]
//          [--no-contents] [--break-sections] [--png]
//   --no-contents: no contents page; --break-sections: start each top-level section on a new page
//   (by default sections follow each other); --png: also write page images to <name>-pages/
//   The Markdown needs YAML front matter with at least a title (subtitle and date are used too).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from '../script/script.mjs';

export const DEFAULT_BRAND = 'merkle';
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BRANDS = path.join(HERE, 'brands');
const FONTS = path.join(HERE, 'fonts');
const TEMPLATE = path.join(HERE, 'template.typ');
const COLORS = ['primary', 'accent', 'text', 'muted', 'rule', 'tint'];
// options that never take a value, so `--png report.md` keeps report.md as the file
export const FLAGS = ['no-contents', 'break-sections', 'png'];
const USAGE = 'usage: node render-pdf.mjs <file.md> [<file.pdf>] [--brand <name>] [--paper us-letter|a4] [--no-contents] [--break-sections] [--png]';
const BS = String.fromCharCode(92);

const works = (cmd) => {
  const r = spawnSync(cmd, ['--version'], { encoding: 'utf8' });
  return r.status === 0 ? cmd : null;
};
const dirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(p, d.name)); } catch (e) { return []; } };

// pandoc and typst: on PATH, or where winget puts them on Windows
export function findTools() {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const pandoc = works('pandoc') || [path.join(local, 'Pandoc', 'pandoc.exe')].find((p) => fs.existsSync(p) && works(p));
  let typst = works('typst');
  if (!typst) {
    const pkgs = path.join(local, 'Microsoft', 'WinGet', 'Packages');
    typst = dirs(pkgs).filter((d) => /Typst\.Typst/i.test(d)).flatMap(dirs).map((d) => path.join(d, 'typst.exe')).find((p) => fs.existsSync(p) && works(p));
  }
  return { pandoc, typst };
}

// pandoc's typst writer escapes a list marker that starts a paragraph (\1. text), but not one that
// starts a table cell, a list item, a footnote, a definition or a link's text: there it writes
// [1. text], and typst reads "1. ", "- ", "+ ", "= " or "/ " at the start of that content as a
// list, a heading or a term. A table cell "1. Mobilize" became a numbered list and wrapped onto
// two lines (pandoc 3.12.1, typst 0.15.1, checked 2026-12-02). So in pandoc's JSON, where the first
// word of a block of text (a paragraph, a cell, a list item) or of a link's text is such a marker,
// it becomes typst with the escape pandoc uses at a paragraph's start. Returns the node, changed in
// place.
const MARKER = /^(?:\d+\.|[-+/]|=+)$/;
const WORD_END = new Set(['Space', 'SoftBreak', 'LineBreak']);
export function escapeMarkers(node) {
  if (Array.isArray(node)) {
    node.forEach(escapeMarkers);
    return node;
  }
  if (!node || typeof node !== 'object') return node;
  // a Link is [attributes, text, target]
  const inlines = node.t === 'Para' || node.t === 'Plain' ? node.c : node.t === 'Link' && node.c[1];
  if (Array.isArray(inlines)) {
    const [first, next] = inlines;
    if (first && first.t === 'Str' && MARKER.test(first.c) && (!next || WORD_END.has(next.t))) {
      inlines[0] = { t: 'RawInline', c: ['typst', `${BS}${first.c}`] };
    }
  }
  Object.values(node).forEach(escapeMarkers);
  return node;
}

// the front matter's top-level "key: value" lines, which is enough for the title and the brand: a
// quoted value is what's in the quotes, an unquoted one loses a trailing "# comment"
export function frontMatter(text) {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const m = source.match(/^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/);
  if (!m) return null;
  const fields = {};
  m[1].split(/\r?\n/).forEach((line) => {
    const kv = line.match(/^([A-Za-z][\w-]*)[ \t]*:[ \t]*(.*)$/);
    if (!kv) return;
    const quoted = kv[2].match(/^(["'])(.*?)\1/);
    fields[kv[1]] = quoted ? quoted[2] : kv[2].replace(/[ \t]+#.*$/, '').trim();
  });
  return fields;
}

// the brand in the nearest .migration/project.json, from dir up to the repository's root
export function projectBrand(dir) {
  let d = path.resolve(dir);
  for (;;) {
    const file = path.join(d, '.migration', 'project.json');
    if (fs.existsSync(file)) {
      try {
        const { brand } = JSON.parse(fs.readFileSync(file, 'utf8'));
        return { brand: typeof brand === 'string' ? brand : null, file };
      } catch (e) {
        return { brand: null, file, error: `${file} isn't valid JSON, so its brand wasn't read` };
      }
    }
    const up = path.dirname(d);
    if (fs.existsSync(path.join(d, '.git')) || up === d) return null;
    d = up;
  }
}

export const listBrands = () => dirs(BRANDS).map((d) => path.basename(d))
  .filter((n) => fs.existsSync(path.join(BRANDS, n, 'brand.json'))).sort();

// YAML's false ("false", "no", "off") and null ("null", "~"), in front matter or --brand, mean no
// brand
const brandName = (value) => {
  const n = String(value).trim().toLowerCase();
  return ['false', 'no', 'off', 'null', '~'].includes(n) ? 'none' : n;
};

// a brand's settings, checked: its logo file, its colours as #RRGGBB, its fonts and their folders
export function loadBrand(name) {
  const dir = path.join(BRANDS, name);
  const file = path.join(dir, 'brand.json');
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || !fs.existsSync(file)) {
    throw new Error(`There's no brand "${name}". The brands are ${listBrands().join(', ')} (the folders in ${BRANDS}).`);
  }
  let b;
  try {
    b = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file} isn't valid JSON: ${e.message}`);
  }
  const problems = [];
  const text = (k) => (b[k] === null || b[k] === undefined ? null : String(b[k]).replace(/\s+/g, ' ').trim());
  const logo = b.logo ? path.join(dir, String(b.logo)) : null;
  if (logo && !/\.(svg|png|jpe?g)$/i.test(logo)) problems.push(`its logo should be an SVG, PNG or JPEG file, not ${b.logo}`);
  else if (logo && !fs.existsSync(logo)) problems.push(`its logo ${logo} is missing`);
  const colors = {};
  COLORS.forEach((k) => {
    const v = b.colors && b.colors[k];
    if (/^#[0-9a-f]{6}$/i.test(String(v))) colors[k] = String(v).toUpperCase();
    else problems.push(`colors.${k} should be #RRGGBB, not ${JSON.stringify(v)}`);
  });
  const fonts = [].concat(b.fonts || ['Figtree']).map(String);
  const fontDirs = [FONTS, path.join(dir, 'fonts')].filter((d) => fs.existsSync(d));
  if (problems.length) throw new Error(`Brand "${name}" (${file}): ${problems.join('; ')}.`);
  return { name, label: text('name'), logo, credit: text('credit'), team: text('team'), colors, fonts, fontDirs };
}

// a typst string, or none
const str = (s) => (s === null || s === undefined ? 'none' : `"${String(s).split(BS).join(BS + BS).split('"').join(`${BS}"`)}"`);

// the scratch template: the brand and the options, then template.typ
function scratchTemplate(brand, logoFile, opts) {
  const c = brand.colors;
  return [
    '// Written by render.mjs for one render and deleted after it: the brand and the options, then template.typ',
    '#let brand = (',
    `  name: ${str(brand.label)},`,
    `  logo: ${str(logoFile)},`,
    `  credit: ${str(brand.credit)},`,
    `  team: ${str(brand.team)},`,
    `  colors: (${COLORS.map((k) => `${k}: rgb("${c[k]}")`).join(', ')}),`,
    `  fonts: (${brand.fonts.map(str).join(', ')},),`,
    ')',
    `#let options = (contents: ${!opts['no-contents']}, break-sections: ${Boolean(opts['break-sections'])})`,
    '',
    fs.readFileSync(TEMPLATE, 'utf8'),
  ].join('\n');
}

// for the machine check: the template, each brand, and whether typst finds the fonts they name
export function checkKit(typst = findTools().typst) {
  const problems = [];
  if (!fs.existsSync(TEMPLATE)) problems.push(`${TEMPLATE} is missing`);
  const brands = listBrands();
  if (!brands.includes(DEFAULT_BRAND)) problems.push(`the default brand, ${DEFAULT_BRAND}, is missing from ${BRANDS}`);
  const loaded = [];
  brands.forEach((n) => {
    try { loaded.push(loadBrand(n)); } catch (e) { problems.push(e.message); }
  });
  if (typst && loaded.length) {
    const fontDirs = [...new Set(loaded.flatMap((b) => b.fontDirs))];
    const r = spawnSync(typst, ['fonts', '--ignore-system-fonts', ...fontDirs.flatMap((d) => ['--font-path', d])], { encoding: 'utf8' });
    const families = new Set((r.stdout || '').split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean));
    loaded.forEach((b) => b.fonts.filter((f) => !families.has(f.toLowerCase()))
      .forEach((f) => problems.push(`brand ${b.name} sets type in ${f}, which isn't in ${b.fontDirs.join(' or ')}`)));
  }
  return { ok: problems.length === 0, brands, defaultBrand: DEFAULT_BRAND, problems };
}

export function cli(argv = process.argv.slice(2)) {
  const { opts, pos } = parseArgs(argv, { flags: FLAGS });
  const md = pos[0] && path.resolve(pos[0]);
  if (!md || !fs.existsSync(md) || opts.brand === true) {
    console.error(USAGE);
    process.exit(1);
  }
  const pdf = path.resolve(pos[1] || md.replace(/\.md$/i, '.pdf'));
  const fm = frontMatter(fs.readFileSync(md, 'utf8'));
  if (!fm || !fm.title) {
    console.error(`${md}: add YAML front matter with a title first (--- / title: "..." / date: "..." / ---).`);
    process.exit(1);
  }

  // the brand: --brand, then the front matter, then the project, then the default
  const notes = [];
  const project = projectBrand(path.dirname(md));
  if (project && project.error) notes.push(project.error);
  const [name, from] = [
    [opts.brand, '--brand'],
    [fm.brand, 'front matter'],
    [project && project.brand, project && path.relative(process.cwd(), project.file).split(path.sep).join('/')],
    [DEFAULT_BRAND, 'default'],
  ].find(([n]) => n && String(n).trim());
  let brand;
  try {
    brand = loadBrand(brandName(name));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }

  const { pandoc, typst } = findTools();
  if (!pandoc || !typst) {
    console.error(`Missing ${[!pandoc && 'pandoc', !typst && 'typst'].filter(Boolean).join(' and ')}. Install them (winget install JohnMacFarlane.Pandoc Typst.Typst; brew install pandoc typst), or share the Markdown as it is.`);
    process.exit(2);
  }

  // scratch files beside the Markdown: pandoc's typst import and typst's image paths resolve from there
  const cwd = path.dirname(md);
  const tag = `.render-${process.pid}`;
  const scratch = path.join(cwd, `${tag}-template.typ`);
  const logo = brand.logo && path.join(cwd, `${tag}-logo${path.extname(brand.logo).toLowerCase()}`);
  const typ = path.join(cwd, `${tag}.typ`);
  // --columns=30: pipe tables take the full width, their columns shared by the separator's dashes
  // (pandoc's reader does that only for tables with a line longer than --columns)
  const columns = '--columns=30';
  const vars = ['-V', `template=${path.basename(scratch)}`, '-V', `papersize=${opts.paper || 'us-letter'}`, '-V', 'fontsize=10pt', columns];
  const env = { ...process.env, TYPST_FONT_PATHS: brand.fontDirs.join(path.delimiter) };
  // pandoc's JSON of a long document can pass spawnSync's 1 MB default
  const pandocRun = (args, input) => spawnSync(pandoc, args, { cwd, env, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
  const failed = (p) => {
    console.error(`pandoc failed (${p.status}):\n${(p.stderr || (p.error && p.error.message) || '').trim()}`);
    process.exitCode = p.status || 1;
  };
  try {
    fs.writeFileSync(scratch, scratchTemplate(brand, logo && path.basename(logo), opts));
    if (logo) fs.copyFileSync(brand.logo, logo);
    const read = pandocRun([path.basename(md), '-f', 'markdown-smart', '-t', 'json', columns]);
    if (read.status !== 0) {
      failed(read);
      return;
    }
    const json = JSON.stringify(escapeMarkers(JSON.parse(read.stdout)));
    const r = pandocRun(['-f', 'json', '-o', pdf, `--pdf-engine=${typst}`, ...vars], json);
    if (r.status !== 0) {
      failed(r);
      return;
    }
    // page images to look at (no PDF viewer needed): pandoc writes the typst source, typst renders it
    let previews = null;
    if (opts.png) {
      const t = pandocRun(['-f', 'json', '-t', 'typst', '-s', '-o', typ, ...vars], json);
      previews = pdf.replace(/\.pdf$/i, '-pages');
      fs.mkdirSync(previews, { recursive: true });
      // a shorter re-render would otherwise leave the previous render's last pages behind
      fs.readdirSync(previews).filter((f) => /^page-\d+\.png$/.test(f)).forEach((f) => fs.rmSync(path.join(previews, f)));
      const c = t.status === 0 && spawnSync(typst, ['compile', '--format', 'png', '--ppi', '100', typ, path.join(previews, 'page-{p}.png')], { cwd, env, encoding: 'utf8' });
      if (!c || c.status !== 0) notes.push(`page images failed: ${((c && c.stderr) || t.stderr || '').trim().split('\n')[0]}`);
    }
    const pages = (fs.readFileSync(pdf, 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    // the reader's warnings (front matter, say) and the writer's
    const warnings = `${read.stderr || ''}\n${r.stderr || ''}`.split('\n').filter((l) => /warning|error/i.test(l));
    if (warnings.length) notes.push(warnings.slice(0, 3).join(' '));
    console.log(`PDF: ${pdf} (${pages} pages; brand: ${brand.name}, from ${from})${previews ? `\npage images: ${previews}` : ''}${notes.length ? `\nnote: ${notes.join('; ')}` : ''}`);
  } finally {
    [scratch, logo, typ].filter(Boolean).forEach((f) => fs.rmSync(f, { force: true }));
  }
}
