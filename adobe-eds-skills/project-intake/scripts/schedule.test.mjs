// node --test adobe-eds-skills/project-intake/scripts/schedule.test.mjs
// Offline: the time zones come from Node's own Intl data.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { check } from '../../team-availability/scripts/check.mjs';
import { format, schedule } from './schedule.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'schedule.mjs');

test('a Monday start: four working weeks, and every date of the call', () => {
  const s = schedule({ start: '2027-01-04', calls: ['Thu 10:00 America/New_York'] });
  assert.deepEqual(s.weeks.map((w) => [w.weekdays[0], w.weekdays.at(-1)]), [
    ['2027-01-04', '2027-01-08'], ['2027-01-11', '2027-01-15'], ['2027-01-18', '2027-01-22'], ['2027-01-25', '2027-01-29'],
  ]);
  assert.equal(s.lastWeekday, '2027-01-29');
  assert.match(format(s), /^# Dates: 4 weeks from Monday, January 4, 2027\n\nLast weekday: Friday, January 29, 2027\.\n/);
  assert.match(format(s), /Call on Thursdays at 10:00 America\/New_York \(UTC-5\): Jan 7, Jan 14, Jan 21, Jan 28\n$/);
});

test('a midweek start: each week runs seven days from it, across the new year', () => {
  const s = schedule({ start: '2026-12-08' });
  assert.deepEqual(s.weeks[0].weekdays, ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14']);
  assert.equal(s.weeks[1].weekdays[0], '2026-12-15');
  assert.equal(s.lastWeekday, '2027-01-04');
  assert.match(format(s), /- Week 4: Tue Dec 29, Wed Dec 30, Thu Dec 31, Fri Jan 1, 2027, Mon Jan 4, 2027\n/);
});

test('the weeks and call dates are the ones the availability check uses', () => {
  const s = schedule({ start: '2027-02-10', weeks: '6', calls: ['Mon 15:30 Europe/London', 'Wednesday 9:00 Asia/Kolkata'] });
  const r = check({
    start: '2027-02-10', weeks: 6, meetings: [{ day: 'Mon', time: '15:30', timeZone: 'Europe/London', attendees: ['x'] }],
  });
  assert.equal(s.weeks.length, 6);
  assert.deepEqual(s.weeks.map(({ week, from, to }) => ({ week, from, to })), r.weeks);
  assert.deepEqual(s.calls[0].dates.map((d) => d.date), r.meetings[0].occurrences.map((o) => o.date));
  assert.equal(s.calls[1].dates[0].date, '2027-02-10');
});

test('the offset is given by date when the clocks change during the plan', () => {
  // the US changes its clocks on March 14, 2027
  const text = format(schedule({ start: '2027-03-08', calls: ['Thu 12:15 America/New_York'] }));
  assert.match(text, /at 12:15 America\/New_York, where the clocks change during the plan: Mar 11 \(UTC-5\), Mar 18 \(UTC-4\), Mar 25 \(UTC-4\), Apr 1 \(UTC-4\)\n$/);
});

test('a start on a weekend is pointed out', () => {
  assert.match(format(schedule({ start: '2027-01-03' })), /\nCheck the start date: it's a Sunday\.\n/);
  assert.doesNotMatch(format(schedule({ start: '2027-01-04' })), /Check the start date/);
});

test('the command prints the dates, and a value it can\'t use is one line and exit code 1', () => {
  const node = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  const ok = node('--start', '2027-01-04', '--call', 'Thu 10:00 America/New_York', '--call', 'Tue 09:00 America/New_York');
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /Call on Thursdays at 10:00[^\n]*\n\nCall on Tuesdays at 09:00/);
  [
    [[], /^error: usage: node schedule\.mjs --start/],
    [['--start', '2027-02-30'], /^error: start: "2027-02-30" isn't a date/],
    [['--start', '2027-01-04', '--weeks'], /^error: usage:/],
    [['--start', '2027-01-04', '--weeks', 'four'], /^error: weeks: "four" isn't a number of weeks/],
    [['--start', '2027-01-04', '--call', 'Thu 10:00'], /^error: --call "Thu 10:00": give the day, the 24-hour time and the time zone/],
    [['--start', '2027-01-04', '--call', 'Thu 10:00 Eastern'], /^error: meetings\[0\]\.timeZone: "Eastern" isn't a time zone/],
  ].forEach(([args, message]) => {
    const r = node(...args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, message);
    assert.equal(r.stderr.trim().split('\n').length, 1);
  });
});
