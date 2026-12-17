// node --test adobe-eds-skills/shared/eds/site.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  namedSites, prodHostOf, siteCheck, siteOf, STALE_DAYS,
} from './site.mjs';

test('prodHostOf: --prod, then the site configuration, then AGENTS.md; placeholders don\'t count', () => {
  const kit = (v) => `- **Preview / live:** \`https://main--www--acme.aem.page/\`, \`https://main--www--acme.aem.live/\`. Production domain: ${v}.`;
  assert.deepEqual(prodHostOf({ flag: 'www.acme.example', configHost: 'cfg.acme.example', agents: kit('`https://md.acme.example`') }), { url: 'https://www.acme.example', from: '--prod' });
  assert.deepEqual(prodHostOf({ configHost: 'cfg.acme.example', agents: kit('https://md.acme.example') }), { url: 'https://cfg.acme.example', from: 'the site configuration' });
  assert.deepEqual(prodHostOf({ agents: kit('`https://www.acme.example/`') }), { url: 'https://www.acme.example', from: 'AGENTS.md' });
  assert.deepEqual(prodHostOf({ agents: '- **Production domain:** www.acme.example' }), { url: 'https://www.acme.example', from: 'AGENTS.md' });
  for (const placeholder of ['_to fill in_', '{{PROD}}', 'none', 'TBD', '-']) assert.equal(prodHostOf({ agents: kit(placeholder) }), null, placeholder);
  assert.equal(prodHostOf({ flag: true }), null, 'a bare --prod');
  assert.equal(prodHostOf({}), null);
});

const files = (map) => (name) => map[name] || '';
const PJ = JSON.stringify({ sites: { www: { previewOrg: 'Acme', previewSite: 'www' } } });

test('siteOf: flags, then .migration/project.json, then fstab.yaml, then the git remote; it says which', () => {
  const remote = 'https://github.com/Acme-Corp/acme-website.git';
  assert.deepEqual(
    (({ org, site, from }) => ({ org, site, from }))(siteOf({ opts: { org: 'x', site: 'y' }, read: files({ '.migration/project.json': PJ }), remote })),
    { org: 'x', site: 'y', from: 'flags' },
  );
  const pj = siteOf({ read: files({ '.migration/project.json': PJ }), remote });
  assert.deepEqual([pj.org, pj.site, pj.from, pj.repo], ['acme', 'www', '.migration/project.json', 'Acme-Corp/acme-website']);
  assert.equal(pj.live, 'https://main--www--acme.aem.live');
  const fstab = siteOf({ read: files({ 'fstab.yaml': 'mountpoints:\n  /: https://content.da.live/acme/www/\n' }), remote });
  assert.deepEqual([fstab.org, fstab.site, fstab.from], ['acme', 'www', 'fstab.yaml']);
  const git = siteOf({ remote, opts: { ref: 'stage' } });
  assert.deepEqual([git.org, git.site, git.from, git.preview], ['acme-corp', 'acme-website', 'the git remote', 'https://stage--acme-website--acme-corp.aem.page']);
  assert.deepEqual(siteOf({ read: files({ '.migration/project.json': '{ nope' }) }).problems, ['.migration/project.json isn\'t valid JSON.']);
  assert.deepEqual([siteOf({}).org, siteOf({}).live], [null, null]);
});

test('namedSites: the aem.page and aem.live hosts in a text', () => {
  assert.deepEqual(namedSites('Preview https://main--aem-website--adobe.aem.page/ and feature-x--www--acme.aem.live.'), [
    { site: 'aem-website', org: 'adobe', host: 'main--aem-website--adobe.aem.page' },
    { site: 'www', org: 'acme', host: 'feature-x--www--acme.aem.live' },
  ]);
  assert.deepEqual(namedSites('{repo}--{owner}.aem.page and www.aem.live'), []);
});

const SITE = siteOf({ remote: 'https://github.com/adobe/helix-website' });
const day = (s) => Date.parse(`${s}T12:00:00Z`) / 1000;

test('siteCheck: a live index whose newest page is over 60 days older than the last commit', () => {
  const stale = siteCheck(SITE, { indexRows: [{ lastModified: day('2026-07-29') }, { lastModified: day('2026-07-09') }], lastCommit: '2026-12-15T16:32:25Z' });
  assert.match(stale.warning, /^https:\/\/main--helix-website--adobe\.aem\.live may not be this project's site \(found from the git remote\): its newest page changed on 2026-07-29, 139 days before the repository's last commit \(2026-12-15\)\. If the site is registered under another name, run again with --org and --site\.$/);
  const fresh = siteCheck(SITE, { indexRows: [{ lastModified: day('2026-11-19') }], lastCommit: '2026-11-16T11:13:06-06:00' });
  assert.equal(fresh.warning, null, 'a page newer than the last commit');
  const edge = siteCheck(SITE, { indexRows: [{ lastModified: day('2026-10-01') }], lastCommit: new Date(day('2026-10-01') * 1000 + STALE_DAYS * 86400000).toISOString() });
  assert.equal(edge.warning, null, 'exactly 60 days is not stale');
  assert.equal(siteCheck(SITE, { indexRows: [], lastCommit: '2026-12-15T00:00:00Z' }).warning, null, 'an empty index says nothing');
});

test('siteCheck: notes that name another site, but not the site itself or the platform\'s templates', () => {
  const notes = [
    'Run aem up --url https://main--aem-website--adobe.aem.page/ (not main--helix-website--adobe.aem.live).',
    'Started from https://main--aem-boilerplate--adobe.aem.page/ and main--aem-block-collection--adobe.aem.live.',
  ];
  const r = siteCheck(SITE, { notes });
  assert.deepEqual(r.others.map((x) => `${x.org}/${x.site}`), ['adobe/aem-website']);
  assert.match(r.warning, /the repository's notes name main--aem-website--adobe\.aem\.page\. If the site is adobe\/aem-website, run again with --org adobe --site aem-website\.$/);
  assert.equal(siteCheck(SITE, { notes: ['https://main--helix-website--adobe.aem.live/'] }).warning, null);
  const named = siteOf({ opts: { org: 'adobe', site: 'aem-website' }, remote: 'https://github.com/adobe/helix-website' });
  assert.equal(siteCheck(named, { notes }).warning, null, 'a site named with --org and --site isn\'t second-guessed from the notes');
  assert.match(siteCheck(named, { indexRows: [{ lastModified: day('2026-07-01') }], lastCommit: '2026-12-15T00:00:00Z', notes }).warning, /its newest page changed on 2026-07-01/, 'its content still is');
});
