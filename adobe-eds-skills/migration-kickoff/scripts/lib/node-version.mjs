// The Node versions a migration's tools run on, for check-machine.mjs (checked 2026-12-02):
// - Adobe's boilerplate lints CSS with stylelint 18 (since 2026-11-07), whose package.json asks for
//   Node ^22.22.2 || ^24.15.0 || >=26.0.0; the boilerplate's CI runs Node 24;
// - Playwright (source-parity, the starter kit's smoke and axe checks) needs 20 or later;
// - nothing else in the boilerplate, the starter kit or the skills asks for more than 20 (eslint 8,
//   axe-core, Lighthouse 12, the AEM CLI); the skills' own scripts need 18 or later.
// So below 20 is a FAIL, and outside the CSS lint's range a warning: only `npm run lint` needs more
// (decided 2026-12-02). When the boilerplate's lint or CI moves, change LINT_RANGES and the Node
// lines in README.md and migration-kickoff's SKILL.md.

// [major, least minor, least patch] for each release line, and the first major from which every
// version will do
export const LINT_RANGES = [[22, 22, 2], [24, 15, 0]];
export const LINT_OPEN_FROM = 26;
const LINT_TEXT = '22.22.2 or later on Node 22, 24.15 or later on 24, or 26 and later';

const parse = (version) => String(version).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);

// Whether the boilerplate's lint supports this Node version
export function lintSupports(version) {
  const [major, minor, patch] = parse(version);
  if (major >= LINT_OPEN_FROM) return true;
  const line = LINT_RANGES.find(([m]) => m === major);
  return Boolean(line) && (minor > line[1] || (minor === line[1] && patch >= line[2]));
}

// check-machine's line for this Node version: { status, label, detail }
export function checkNode(version) {
  const v = String(version).replace(/^v/, '');
  const [major] = parse(v);
  const label = `Node ${v}`;
  if (major < 20) {
    return { status: 'fail', label, detail: `too old: Playwright needs Node 20, and the boilerplate's CSS lint (stylelint 18) needs ${LINT_TEXT}` };
  }
  if (!lintSupports(v)) {
    const eol = major === 20 ? '; Node 20 reached end of life on 2026-04-30' : '';
    return { status: 'warn', label, detail: `npm run lint needs ${LINT_TEXT} (the boilerplate's CSS lint, stylelint 18); everything else the skills and the kit use runs on this version${eol}` };
  }
  return { status: 'ok', label: `${label}${major % 2 ? ' (not an LTS line, which is fine for these tools)' : ''}` };
}
