// node --test adobe-eds-skills/review-rounds/scripts/setup.test.mjs
// Jira is answered by a stand-in for fetch: nothing leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { setup } from './setup.mjs';
import {
  inProject, project, quiet, standIn,
} from './lib/testing.mjs';

const SITE = 'https://acme.atlassian.net';
const GATEWAY = 'https://api.atlassian.com/ex/jira/cloud-1';
const TOKEN = 'test-token-not-real';
const SIGN_IN = { JIRA_EMAIL: 'dev@acme.example', JIRA_API_TOKEN: TOKEN };

function jira({ scoped = false } = {}) {
  return (c) => {
    const u = new URL(c.url);
    if (c.url === `${SITE}/_edge/tenant_info`) return { body: { cloudId: 'cloud-1' } };
    const base = scoped ? GATEWAY : SITE;
    if (!c.url.startsWith(base)) return { status: 401, body: { errorMessages: ['Unauthorized'] } };
    const p = c.url.slice(base.length).split('?')[0];
    if (p === '/rest/api/3/myself') return { body: { displayName: 'Dev' } };
    if (p === '/rest/api/3/project/WEB') return { body: { key: 'WEB', name: 'Website', style: 'classic' } };
    if (p === '/rest/api/3/issue/createmeta/WEB/issuetypes') return { body: { issueTypes: [{ id: '1', name: 'Task' }, { id: '2', name: 'Bug' }, { id: '3', name: 'Sub-task', subtask: true }], total: 3 } };
    if (p === '/rest/api/3/issue/createmeta/WEB/issuetypes/2') return { body: { fields: [{ fieldId: 'summary', required: true }, { fieldId: 'customfield_1', name: 'Team', required: true }], total: 2 } };
    if (p === '/rest/api/3/issue/createmeta/WEB/issuetypes/1') return { body: { fields: [{ fieldId: 'summary', required: true }], total: 1 } };
    return { status: 404, body: {} };
  };
}

test('setup.mjs: a classic token on the site, the settings without secrets, and the ignore lines', async () => {
  const dir = project({ '.gitignore': 'node_modules/' });
  await inProject(dir, standIn(jira()), async () => {
    const r = await setup({
      site: `${SITE}/`, project: 'web', type: 'Task', 'code-type': 'Bug', label: ['review-rounds-test'], epic: 'WEB-1',
    }, quiet);
    assert.deepEqual(r.types, ['Task', 'Bug']);
    assert.deepEqual(r.needs, ['Bug: Team (customfield_1)']);
    const conf = JSON.parse(fs.readFileSync('.migration/jira.json', 'utf8'));
    assert.equal(conf.api, SITE);
    assert.equal(conf.project, 'WEB');
    assert.deepEqual(conf.issueTypes, {
      default: 'Task', block: 'Bug', styles: 'Bug', fragment: 'Bug',
    });
    assert.deepEqual(conf.labels, ['review-rounds-test']);
    assert.equal(conf.epic, 'WEB-1');
    assert.match(conf.namespace, /^review-rounds-[a-z0-9]+$/, 'no site to go by: the folder\'s name');
    const raw = fs.readFileSync('.migration/jira.json', 'utf8');
    assert.ok(!raw.includes(TOKEN) && !raw.includes('dev@acme.example'), 'no sign-in in the settings');
    assert.equal(fs.readFileSync('.hlxignore', 'utf8'), 'review-rounds/\n');
    assert.equal(fs.readFileSync('.gitignore', 'utf8'), 'node_modules/\nreview-rounds/*/inputs/\n');
    await assert.rejects(setup({ site: SITE, project: 'WEB' }, quiet), /exists: pass --force/);

    // --force keeps what isn't passed: the namespace the tickets' labels carry, "fields", "components"
    const read = () => JSON.parse(fs.readFileSync('.migration/jira.json', 'utf8'));
    const first = read();
    fs.writeFileSync('.migration/jira.json', JSON.stringify({ ...first, fields: { customfield_1: { value: 'Web' } }, components: { block: 'Frontend' } }));
    fs.writeFileSync('.migration/project.json', JSON.stringify({ sites: { www: { previewOrg: 'acme', previewSite: 'acme-www' } } }));
    const again = await setup({ site: SITE, project: 'WEB', force: true }, quiet);
    assert.equal(fs.readFileSync('.gitignore', 'utf8'), 'node_modules/\nreview-rounds/*/inputs/\n', 'added once');
    const kept = read();
    assert.equal(kept.namespace, first.namespace, 'the namespace stays, though the site has a name now');
    assert.deepEqual(kept.fields, { customfield_1: { value: 'Web' } });
    assert.deepEqual(kept.components, { block: 'Frontend' });
    assert.deepEqual(kept.labels, ['review-rounds-test']);
    assert.equal(kept.epic, 'WEB-1');
    assert.equal(kept.issueTypes.block, 'Bug');
    assert.deepEqual(again.needs, [], 'Team has a value now');
    await setup({
      site: SITE, project: 'WEB', namespace: 'Acme WWW 2', force: true,
    }, quiet);
    assert.equal(read().namespace, 'acme-www-2', 'changed only when asked');

    // settings that don't load: only --force writes them again, keeping what it can read
    fs.writeFileSync('.migration/jira.json', JSON.stringify({ site: 'https://jira.acme.example', project: 'WEB', namespace: 'acme-www-2' }));
    await assert.rejects(setup({ site: SITE, project: 'WEB' }, quiet), /must be a Jira Cloud site.*setup\.mjs --force writes it again/);
    await setup({ site: SITE, project: 'WEB', force: true }, quiet);
    assert.equal(read().site, SITE);
    assert.equal(read().namespace, 'acme-www-2');
    await assert.rejects(setup({
      site: SITE, project: 'WEB', type: 'Story', force: true,
    }, quiet), /has no issue type Story \(it has Task, Bug\)/);
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('setup.mjs: a token with scopes goes through the gateway; the namespace is the site\'s name', async () => {
  const dir = project({ '.migration/project.json': { sites: { www: { previewOrg: 'acme', previewSite: 'acme-www' } } } });
  await inProject(dir, standIn(jira({ scoped: true })), async () => {
    await assert.rejects(setup({ check: true }, quiet), /no \.migration\/jira\.json to check/);
    await setup({ site: SITE, project: 'WEB' }, quiet);
    const conf = JSON.parse(fs.readFileSync('.migration/jira.json', 'utf8'));
    assert.equal(conf.api, GATEWAY);
    assert.equal(conf.namespace, 'acme-www');
  }, SIGN_IN);
  await inProject(dir, standIn(() => ({ status: 401, body: { errorMessages: ['Unauthorized'] } })), async () => {
    await assert.rejects(setup({ site: SITE, project: 'WEB', force: true }, quiet), /Jira refused the sign-in from JIRA_EMAIL and JIRA_API_TOKEN/);
  }, SIGN_IN);
  fs.rmSync(dir, { recursive: true, force: true });
});
