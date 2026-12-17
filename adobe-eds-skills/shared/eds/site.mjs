// Which Edge Delivery Services site a repository is, and whether that looks right: progress-report
// and project-outtake's facts.mjs.
//
// The site comes from --org and --site, then .migration/project.json (the first site with
// previewOrg and previewSite), then fstab.yaml's Document Authoring mountpoint, then the GitHub
// remote's owner and name. The last is a guess: a site can be registered under a name other than
// its repository's, as aem.live's own is (adobe/helix-website deploys to the site aem-website; the
// helix-website host is an old copy, checked 2026-12-16). siteCheck says when the site looks wrong:
// the live index's newest page changed more than STALE_DAYS before the repository's last commit, or
// the repository's notes name another site's host (unless the site was given with --org and
// --site). It warns; it never switches site.
//
// No packages; Node 18 or later.

export const STALE_DAYS = 60;
export const NOTES = ['AGENTS.md', 'CLAUDE.md', 'README.md', '.claude/launch.json', 'package.json'];
// the platform's own template sites, which a project's README can still name
const TEMPLATES = /^(aem-boilerplate(-[a-z0-9-]+)?|aem-block-collection|helix-project-boilerplate|helix-block-collection)$/;

const ymd = (t) => new Date(t).toISOString().slice(0, 10);

// read(file): its text, or '' when it isn't there; remote: the git remote's URL
export function siteOf({ opts = {}, read = () => '', remote = '' } = {}) {
  const ref = opts.ref ? String(opts.ref) : 'main';
  const problems = [];
  let org = opts.org ? String(opts.org).toLowerCase() : null;
  let site = opts.site ? String(opts.site).toLowerCase() : null;
  let from = org && site ? 'flags' : null;
  const fill = (o, s, source) => {
    if (org && site) return;
    org = org || String(o).toLowerCase();
    site = site || String(s).toLowerCase();
    from = source;
  };
  const pj = read('.migration/project.json');
  if (pj) {
    try {
      const s = Object.values(JSON.parse(pj).sites || {}).find((x) => x && x.previewOrg && x.previewSite);
      if (s) fill(s.previewOrg, s.previewSite, '.migration/project.json');
    } catch (e) { problems.push('.migration/project.json isn\'t valid JSON.'); }
  }
  const fstab = String(read('fstab.yaml') || '').match(/content\.da\.live\/([^/\s]+)\/([^/\s]+)/);
  if (fstab) fill(fstab[1], fstab[2], 'fstab.yaml');
  const gh = String(remote || '').match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/);
  if (gh) fill(gh[1], gh[2], 'the git remote');
  return {
    org,
    site,
    ref,
    from,
    problems,
    repo: gh ? `${gh[1]}/${gh[2]}` : null,
    preview: org && site ? `https://${ref}--${site}--${org}.aem.page` : null,
    live: org && site ? `https://${ref}--${site}--${org}.aem.live` : null,
  };
}

// the production domain: --prod, else the site configuration's production host, else AGENTS.md's
// "Production domain:" (the kit writes it on the preview/live line; a placeholder such as
// "_to fill in_" doesn't count): { url, from } or null
export function prodHostOf({ flag = null, configHost = null, agents = '' } = {}) {
  const url = (v) => {
    const x = String(v || '').trim().replace(/^`|`$/g, '').replace(/[.,;]+$/, '');
    if (!x || /^[_{<(]|^(none|tbd|n\/a|-|to fill in)$/i.test(x)) return null;
    const withScheme = /^https?:\/\//i.test(x) ? x : `https://${x}`;
    try {
      const u = new URL(withScheme);
      return u.hostname.includes('.') ? u.origin : null;
    } catch (e) {
      return null;
    }
  };
  if (flag && flag !== true && url(flag)) return { url: url(flag), from: '--prod' };
  if (url(configHost)) return { url: url(configHost), from: 'the site configuration' };
  const m = String(agents).match(/Production domain:\**\s*(`[^`]*`|\S+)/i);
  if (m && url(m[1])) return { url: url(m[1]), from: 'AGENTS.md' };
  return null;
}

// the aem.page and aem.live hosts a text names: [{ org, site, host }]
export const namedSites = (text) => [...String(text).matchAll(/\b([a-z0-9-]+)--([a-z0-9-]+)--([a-z0-9-]+)\.aem\.(?:page|live)\b/gi)]
  .map((m) => ({ site: m[2].toLowerCase(), org: m[3].toLowerCase(), host: m[0].toLowerCase() }));

// whether `site` looks like the wrong one: { warning (one sentence, or null), reasons, others }.
// indexRows: the live query index's rows (lastModified in seconds); lastCommit: the repository's
// last commit, an ISO date; notes: the texts of its notes (NOTES)
export function siteCheck(site, { indexRows = [], lastCommit = null, notes = [] } = {}) {
  const reasons = [];
  const newest = Math.max(0, ...indexRows.map((r) => Number(r.lastModified) || 0)) * 1000;
  const last = lastCommit ? Date.parse(lastCommit) : NaN;
  if (newest && Number.isFinite(last)) {
    const days = Math.floor((last - newest) / 86400000);
    if (days > STALE_DAYS) reasons.push(`its newest page changed on ${ymd(newest)}, ${days} days before the repository's last commit (${ymd(last)})`);
  }
  // a site the person named (--org, --site) isn't second-guessed from the notes, only its content
  const seen = new Map();
  (site.from === 'flags' ? [] : notes).forEach((text) => namedSites(text).forEach((x) => {
    const other = x.site !== site.site || x.org !== site.org;
    const template = x.org === 'adobe' && TEMPLATES.test(x.site);
    if (other && !template && !seen.has(`${x.org}/${x.site}`)) seen.set(`${x.org}/${x.site}`, x);
  }));
  const others = [...seen.values()];
  if (others.length) reasons.push(`the repository's notes name ${others.map((x) => x.host).join(', ')}`);
  if (!reasons.length) return { warning: null, reasons, others };
  const hint = others.length
    ? ` If the site is ${others[0].org}/${others[0].site}, run again with --org ${others[0].org} --site ${others[0].site}.`
    : ' If the site is registered under another name, run again with --org and --site.';
  return {
    warning: `${site.live} may not be this project's site (found from ${site.from}): ${reasons.join('; ')}.${hint}`,
    reasons,
    others,
  };
}
