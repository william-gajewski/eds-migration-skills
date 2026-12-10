// node --test adobe-eds-skills/team-availability/scripts/check.test.mjs
// Offline: the time zones come from Node's own Intl data.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { check, format } from './check.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check.mjs');
const person = (id, extra = {}) => ({
  id, role: 'developer', timeZone: 'America/New_York', hours: '09:00-17:00', days: 'Mon-Fri', absences: [], ...extra,
});
const atlas = () => ({
  checkDate: '2026-11-12',
  start: '2027-01-04',
  sources: [{ name: 'roster', verified: '2026-11-01' }],
  people: [
    person('Avery', { role: 'architect', timeZone: 'America/Los_Angeles', allocation: { percent: 100, from: '2027-01-04', to: '2027-01-29' }, absences: [{ from: '2027-01-11', to: '2027-01-15' }] }),
    person('Casey', { allocation: { percent: '50%', from: '2027-01-04', to: '2027-01-29' } }),
    person('Riley', { role: 'EA', timeZone: 'Europe/London', allocation: { percent: 100, from: '2027-01-04', to: '2027-01-29' } }),
  ],
  meetings: [{ name: 'Weekly', day: 'Thursday', time: '10:00', timeZone: 'America/Los_Angeles', attendees: ['Avery', 'Riley'] }],
});
const statesOf = (meeting, id) => Object.fromEntries(Object.entries(meeting.summary.find((s) => s.id === id).states).map(([k, v]) => [k, v.map((x) => x.date)]));

test('weeks start on the confirmed start, and an absence lands in its week', () => {
  const r = check(atlas());
  assert.deepEqual(r.weeks.map((w) => [w.week, w.from, w.to]), [
    [1, '2027-01-04', '2027-01-10'], [2, '2027-01-11', '2027-01-17'], [3, '2027-01-18', '2027-01-24'], [4, '2027-01-25', '2027-01-31'],
  ]);
  const avery = r.people.find((p) => p.id === 'Avery');
  assert.deepEqual(avery.absences[0].weeks, [{ week: 2, from: '2027-01-11', to: '2027-01-15', workdays: 5 }]);
  assert.equal(avery.allocation.cover.state, 'covers');
  assert.equal(avery.days, 'Mon-Fri');
  assert.deepEqual(r.sources[0], { name: 'roster', verified: '2026-11-01', age: 11, state: 'current' });
  assert.deepEqual(r.unknowns, []);
});

test('a meeting is checked in each attendee\'s time, with absences', () => {
  const [m] = check(atlas()).meetings;
  assert.deepEqual(m.occurrences.map((o) => o.date), ['2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28']);
  assert.deepEqual(statesOf(m, 'Riley'), { 'outside hours': ['2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28'] });
  assert.deepEqual(statesOf(m, 'Avery'), { fits: ['2027-01-07', '2027-01-21', '2027-01-28'], absent: ['2027-01-14'] });
  assert.equal(m.occurrences[0].attendees[1].local, 'Thu 2027-01-07 18:00');
  assert.equal(m.occurrences[0].attendees[1].offset, 'UTC+0');
});

test('each meeting date is converted on its own across clock changes', () => {
  // 2027: the US changes on March 14, the UK on March 28, so London is 4 hours ahead of New York
  // for two weeks and 5 hours ahead before and after
  const r = check({
    checkDate: '2027-02-15',
    start: '2027-03-08',
    sources: [{ name: 'roster', verified: '2027-02-10' }],
    people: [person('Morgan'), person('Riley', { timeZone: 'Europe/London' })],
    meetings: [{ name: 'Sync', day: 'Thu', time: '12:15', timeZone: 'America/New_York', minutes: 30, attendees: ['Morgan', 'Riley'] }],
  });
  const [m] = r.meetings;
  assert.deepEqual(m.occurrences.map((o) => [o.date, o.attendees[1].local.slice(-5), o.attendees[1].state]), [
    ['2027-03-11', '17:15', 'outside hours'],
    ['2027-03-18', '16:15', 'fits'],
    ['2027-03-25', '16:15', 'fits'],
    ['2027-04-01', '17:15', 'outside hours'],
  ]);
  assert.deepEqual(m.occurrences.map((o) => o.offset), ['UTC-5', 'UTC-4', 'UTC-4', 'UTC-4']);
  assert.deepEqual(statesOf(m, 'Morgan'), { fits: ['2027-03-11', '2027-03-18', '2027-03-25', '2027-04-01'] });
});

test('half-hour zones and a meeting that is already the next day elsewhere', () => {
  const r = check({
    checkDate: '2026-12-01',
    start: '2027-01-04',
    weeks: 1,
    sources: [{ name: 'roster', verified: '2026-12-01' }],
    people: [person('Asha', { timeZone: 'Asia/Kolkata', hours: '09:30-18:30' }), person('Lee', { timeZone: 'America/Los_Angeles' })],
    meetings: [
      { name: 'Morning', day: 'Thu', time: '10:00', timeZone: 'America/New_York', attendees: ['Asha'] },
      { name: 'Friday wrap', day: 'Fri', time: '17:00', timeZone: 'America/Los_Angeles', attendees: ['Lee', 'Asha'] },
    ],
  });
  const [morning, wrap] = r.meetings;
  assert.deepEqual(morning.occurrences[0].attendees[0], { id: 'Asha', local: 'Thu 2027-01-07 20:30', offset: 'UTC+5:30', state: 'outside hours' });
  const asha = wrap.occurrences[0].attendees[1];
  assert.equal(asha.local, 'Sat 2027-01-09 06:30');
  assert.equal(asha.state, 'not a working day');
  assert.match(format(r), /Sat 2027-01-09 06:30 UTC\+5:30: not a working day/);
  assert.equal(wrap.occurrences[0].attendees[0].state, 'outside hours'); // 17:00 is the end of Lee's day
});

test('working days decide what an absence costs: a Sun-Thu week, and an allocation that ends early', () => {
  const r = check({
    checkDate: '2027-02-15',
    start: '2027-03-08',
    sources: [{ name: 'roster', verified: '2027-02-10' }],
    people: [
      person('Sami', { timeZone: 'Asia/Dubai', days: 'Sun-Thu', absences: [{ from: '2027-03-12', to: '2027-03-13' }, { date: '2027-03-14' }] }),
      person('Dev', { allocation: { percent: 50, from: '2027-03-08', to: '2027-03-26' }, absences: [{ date: '2027-03-26' }] }),
    ],
  });
  const [sami, dev] = r.people;
  assert.equal(sami.days, 'Sun-Thu');
  assert.deepEqual(sami.absences.map((a) => a.workdays), [0, 1]); // Friday and Saturday are days off
  assert.deepEqual(sami.absences[1].weeks, [{ week: 1, from: '2027-03-14', to: '2027-03-14', workdays: 1 }]);
  assert.deepEqual(dev.allocation.cover, { state: 'partial', uncovered: [{ week: 4, from: '2027-03-29', to: '2027-04-02', workdays: 5 }] });
  assert.deepEqual(dev.absences[0].weeks, [{ week: 3, from: '2027-03-26', to: '2027-03-26', workdays: 1 }]);
  assert.equal(sami.allocation.cover.state, 'unknown');
  assert.ok(r.unknowns.includes('Sami: the allocation has no effective dates.'));
});

test('hours past midnight', () => {
  const r = check({
    checkDate: '2027-01-01',
    start: '2027-01-04',
    weeks: 1,
    sources: [{ name: 'roster', verified: '2027-01-01' }],
    people: [person('Night', { timeZone: 'UTC', hours: '22:00-06:00', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] })],
    meetings: [
      { name: 'Late', day: 'Mon', time: '23:00', timeZone: 'UTC', minutes: 60, attendees: ['Night'] },
      { name: 'Early', day: 'Tue', time: '05:30', timeZone: 'UTC', minutes: 60, attendees: ['Night'] },
      { name: 'Noon', day: 'Wed', time: '12:00', timeZone: 'UTC', attendees: ['Night'] },
    ],
  });
  assert.deepEqual(r.meetings.map((m) => m.occurrences[0].attendees[0].state), ['fits', 'outside hours', 'outside hours']);
  assert.equal(r.people[0].days, 'every day');
});

test('freshness: 30 days is current, 31 is stale, and a date after the check or none is unknown', () => {
  const r = check({
    checkDate: '2026-11-12',
    sources: [
      { name: 'a', verified: '2026-10-13' }, { name: 'b', verified: '2026-10-12' }, { name: 'c', verified: '2026-11-13' }, { name: 'd' },
    ],
  });
  assert.deepEqual(r.sources.map((s) => [s.name, s.age, s.state]), [['a', 30, 'current'], ['b', 31, 'stale'], ['c', null, 'unknown'], ['d', null, 'unknown']]);
  assert.equal(r.sources[2].why, 'verified after the check date');
});

test('no entries means no absences only in a current source; otherwise availability is unknown or stale', () => {
  const base = {
    checkDate: '2026-11-12',
    start: '2027-01-04',
    sources: [{ name: 'roster', verified: '2026-11-01' }, { name: 'calendar', verified: '2026-09-15' }],
  };
  const r = check({
    ...base,
    people: [
      person('Listed', { source: 'roster' }),
      person('OldCalendar', { source: 'calendar' }),
      person('NoSource'), // no source named: as fresh as the stalest one
      person('NotInCalendar', { source: 'roster', absences: null }),
    ],
  });
  assert.deepEqual(r.people.map((p) => [p.id, p.availability.state]), [
    ['Listed', 'none recorded'], ['OldCalendar', 'stale'], ['NoSource', 'stale'], ['NotInCalendar', 'unknown'],
  ]);
  assert.ok(r.unknowns.includes('NotInCalendar: availability unknown (not listed in an availability source).'));
});

test('without a confirmed start nothing is placed in a week, and meetings are dated from the check', () => {
  const r = check({
    checkDate: '2026-11-12',
    start: null,
    sources: [{ name: 'roster', verified: '2026-09-15' }],
    people: [person('Taylor', { timeZone: 'America/Chicago', allocation: { percent: 100 }, absences: [{ from: '2027-02-01', to: '2027-02-05' }] })],
    meetings: [{ name: 'Weekly', day: 'Mon', time: '09:00', timeZone: 'America/Chicago', attendees: ['Taylor', 'Nobody'] }],
  });
  assert.equal(r.weeks, null);
  assert.equal(r.people[0].absences[0].weeks, null);
  assert.equal(r.people[0].absences[0].workdays, 5);
  assert.deepEqual(r.people[0].allocation.cover, { state: 'unknown', why: 'no confirmed start date' });
  assert.deepEqual(r.sources[0].age, 58);
  assert.equal(r.meetings[0].basis, 'from the check date (no confirmed start)');
  assert.equal(r.meetings[0].occurrences[0].date, '2026-11-16');
  assert.equal(r.meetings[0].occurrences[0].attendees[1].state, 'unknown');
  const text = format(r);
  assert.match(text, /No confirmed start date: nothing below is placed in a project week/);
  assert.match(text, /not placed \(no confirmed start\)/);
  assert.ok(r.unknowns.some((u) => u.startsWith('roster: stale (verified 2026-09-15, 58 days')));
  assert.ok(r.unknowns.includes('Weekly: attendee Nobody isn\'t in people.'));
});

test('a missing value is unknown, a malformed one stops the check with the field', () => {
  const r = check({ checkDate: '2026-11-12', people: [{ id: 'Quinn' }], meetings: [{ name: 'Sync', day: 'Tue', attendees: ['Quinn'] }] });
  assert.deepEqual(r.people[0].missing, ['time zone', 'working hours', 'working days']);
  assert.ok(r.unknowns.includes('Sync: no time or time zone, so it can\'t be checked.'));
  assert.ok(r.unknowns.includes('Quinn: no time zone, working hours or working days.'));
  const bad = (change) => () => check({ ...atlas(), ...change });
  assert.throws(bad({ start: '2027-02-30' }), /^Error: start: "2027-02-30" isn't a date/);
  assert.throws(bad({ people: [person('X', { timeZone: 'Europe/Londn' })] }), /people\[0\]\.timeZone: "Europe\/Londn" isn't a time zone/);
  assert.throws(bad({ people: [person('X', { hours: '9 to 5' })] }), /people\[0\]\.hours: "9" isn't a time of day/);
  assert.throws(bad({ people: [person('X'), person('X')] }), /"X" is listed twice/);
  assert.throws(bad({ people: [person('X', { source: 'nope' })] }), /no source named "nope"/);
  assert.throws(bad({ people: [person('X', { absences: [{ from: '2027-01-10', to: '2027-01-09' }] })] }), /ends \(2027-01-09\) before it starts/);
  assert.throws(bad({ meetings: [{ name: 'M', day: 'Thu', time: '25:00', timeZone: 'UTC', attendees: ['Avery'] }] }), /meetings\[0\]\.time/);
});

test('the command prints Markdown or JSON, and a bad file is one line and exit code 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'availability-'));
  const file = path.join(dir, 'check.json');
  fs.writeFileSync(file, JSON.stringify(atlas()));
  const md = spawnSync(process.execPath, [SCRIPT, file], { encoding: 'utf8' });
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /^# Availability check, 2026-11-12/);
  assert.match(md.stdout, /- Riley: outside hours on every date/);
  const json = spawnSync(process.execPath, [SCRIPT, file, '--json'], { encoding: 'utf8' });
  assert.equal(JSON.parse(json.stdout).people.length, 3);
  const missing = spawnSync(process.execPath, [SCRIPT, path.join(dir, 'none.json')], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /^error: .*none\.json: no such file\n$/);
  fs.rmSync(dir, { recursive: true, force: true });
});
