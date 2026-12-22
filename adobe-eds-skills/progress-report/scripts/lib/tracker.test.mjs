// node --test adobe-eds-skills/progress-report/scripts/lib/tracker.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTracker } from './tracker.mjs';

const statuses = (section) => section.rows.map((r) => r.status);

test('a tracker from the plan: phases by name, and what the client owes as Open, Pending or Resolved', () => {
  const { sections, problems } = parseTracker(`# Progress

<!-- Statuses: Not started, In progress, ... Waiting on the client: Open, Pending, Resolved. -->

## Milestones

| Milestone | Target | Needs | Status | Updated | Source |
|:---|:---|:---|:---|:---|:---|
| Plans section live | 2027-01-29 | Page migration (/plans) | In progress | 2027-01-12 | brief |

## Core build

Done when: the header and footer match the current site.

| Deliverable | Status | Updated | Evidence |
|:---|:---|:---|:---|
| Header | Done | 2027-01-12 | released Jan 12 |
| Footer | In review, on preview since Jan 13 | 2027-01-13 | |

## Shop and API integration

Follow-on: no dates yet. Done when: a plan can be bought on the new site.

| Deliverable | Status | Updated | Evidence |
|:---|:---|:---|:---|
| Quote flow | Not started | 2027-01-04 | |

## Waiting on the client

| Needed | From (role) | Needed for | Asked | Status |
|:---|:---|:---|:---|:---|
| API access | IT | Shop and API integration | 2027-01-04 | Open |
| ZIP list | IT | Regional branding | 2027-01-04 | Pending: promised for 2027-01-15 |
| Brand guidelines | Marketing | Core build | 2027-01-04 | **Resolved** (received 2027-01-08) |
`);
  assert.deepEqual(problems, []);
  assert.deepEqual(sections.map((s) => [s.title, s.kind]), [
    ['Milestones', 'milestones'], ['Core build', 'phase'], ['Shop and API integration', 'phase'], ['Waiting on the client', 'waiting'],
  ]);
  assert.deepEqual(statuses(sections[1]), ['done', 'in review']);
  assert.deepEqual(statuses(sections[3]), ['open', 'pending', 'resolved']);
  assert.deepEqual(
    [sections[3].rows[1].raw, sections[3].rows[1].needs, sections[3].rows[1].asked, sections[3].rows[1].from],
    ['Pending: promised for 2027-01-15', 'Regional branding', '2027-01-04', 'IT'],
  );
});

test('a tracker written before the phases had names still reads: numbered headings, Received and Not needed', () => {
  const { sections, problems } = parseTracker(`## 1. Mobilize

| Deliverable | Status | Updated | Evidence |
|:---|:---|:---|:---|
| Access | Done | 2026-10-01 | log |

## Waiting on the client

| Needed | From (role) | Needed for | Asked | Status |
|:---|:---|:---|:---|:---|
| Brand guidelines | Marketing | 2. Foundation | 2026-10-05 | Received Oct 27 |
| Analytics ID | Marketing | 4. Quality and launch | - | Not needed |
`);
  assert.deepEqual(problems, []);
  assert.deepEqual(sections.map((s) => s.title), ['1. Mobilize', 'Waiting on the client']);
  assert.deepEqual(statuses(sections[1]), ['received', 'not needed']);
});

test('a status nobody defined is listed with its line', () => {
  const { sections, problems } = parseTracker(`## Core build

| Deliverable | Status |
|:---|:---|
| Header | Nearly there |
`);
  assert.deepEqual(statuses(sections[0]), ['nearly there']);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^line 5: "Nearly there" isn't a status this skill knows \(not started, .*pending, resolved/);
});
