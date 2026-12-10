// Check a work plan's team against the roster and out-of-office (OOO) dates, from a JSON file the
// team-availability skill writes: how old each source is, the plan's weeks from the confirmed
// start, each person's allocation and absences by project week, and every meeting date in each
// attendee's own time, inside or outside their working hours and days. Each meeting date is
// converted on its own, because regions change their clocks on different days (the US and the UK
// in March, and in October or November), so a time that fits one week can miss the next.
//
// A value that's missing (left out, or null) is reported as unknown. A value that's there but
// malformed (a date that isn't YYYY-MM-DD, a time zone that isn't an IANA name) stops the check and
// names the field to fix. The input's shape is in ../references/check-input.md.
//
// usage: node check.mjs <check.json> [--json]
//   --json: print the result as JSON instead of Markdown
//   prints the result; writes nothing
import fs from 'node:fs';
import { isMain, parseArgs, run } from '../../shared/script/script.mjs';

export const STALE_AFTER_DAYS = 30;
export const DEFAULT_WEEKS = 4;
const DAY_MS = 86400000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
};

const given = (v) => v !== null && v !== undefined && v !== '';
// "a", "a or b", "a, b or c"
const orList = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`);

// ---- dates, as day numbers (days since 1970-01-01, UTC) ----

function dayOf(iso, field) {
  const m = typeof iso === 'string' && iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const ms = m && Date.UTC(+m[1], +m[2] - 1, +m[3]);
  if (!m || new Date(ms).toISOString().slice(0, 10) !== iso) {
    throw new Error(`${field}: ${JSON.stringify(iso)} isn't a date (YYYY-MM-DD)`);
  }
  return ms / DAY_MS;
}
const maybeDay = (iso, field) => (given(iso) ? dayOf(iso, field) : null);
const isoOf = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const weekdayOf = (day) => new Date(day * DAY_MS).getUTCDay();
const span = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function minutesOf(text, field) {
  const m = typeof text === 'string' && text.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error(`${field}: ${JSON.stringify(text)} isn't a time of day (HH:MM, 24-hour)`);
  return +m[1] * 60 + +m[2];
}

// "09:00-17:00" (a hyphen, an en dash or "to") as [start, end] in minutes of the day. An end at or
// before the start runs past midnight (22:00-06:00).
function hoursOf(text, field) {
  if (!given(text)) return null;
  const parts = String(text).split(/\s*(?:-|–|\bto\b)\s*/);
  if (parts.length !== 2) throw new Error(`${field}: ${JSON.stringify(text)} isn't a span of working hours (HH:MM-HH:MM)`);
  return [minutesOf(parts[0], field), minutesOf(parts[1], field)];
}

function weekdayNumber(name, field) {
  const n = DAY_NAMES[String(name).trim().toLowerCase()];
  if (n === undefined) throw new Error(`${field}: ${JSON.stringify(name)} isn't a day of the week`);
  return n;
}

// working days as a set of weekday numbers, from ["Mon", "Tue"], "Mon-Fri", "Monday to Friday",
// "Sun-Thu" or "Mon, Wed, Fri"
function daysOf(value, field) {
  if (!given(value)) return null;
  const set = new Set();
  (Array.isArray(value) ? value : String(value).split(/\s*,\s*/)).forEach((item) => {
    const ends = String(item).split(/\s*(?:-|–|\bto\b)\s*/i);
    if (ends.length === 2) {
      const [a, b] = ends.map((e) => weekdayNumber(e, field));
      for (let d = a; ; d = (d + 1) % 7) {
        set.add(d);
        if (d === b) break;
      }
    } else set.add(weekdayNumber(item, field));
  });
  return set;
}
// working days as text, Monday first, with runs of three or more as ranges: "Mon-Fri", "Sun-Thu"
function daysText(set) {
  if (!set) return null;
  if (set.size === 7) return 'every day';
  // start after a day off, so a run that wraps past Sunday stays whole
  const first = [1, 2, 3, 4, 5, 6, 0].find((d) => !set.has((d + 6) % 7) && set.has(d));
  const order = Array.from({ length: 7 }, (_, i) => (first + i) % 7).filter((d) => set.has(d));
  const runs = [];
  order.forEach((d) => {
    const last = runs.at(-1);
    if (last && (last.at(-1) + 1) % 7 === d) last.push(d);
    else runs.push([d]);
  });
  return runs.map((r) => (r.length >= 3 ? `${WEEKDAYS[r[0]]}-${WEEKDAYS[r.at(-1)]}` : r.map((d) => WEEKDAYS[d]).join(', '))).join(', ');
}

// ---- time zones, through Intl (no packages) ----

const formats = new Map();
function zoneFormat(tz, field) {
  if (!formats.has(tz)) {
    try {
      formats.set(tz, new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      }));
    } catch (e) {
      throw new Error(`${field}: ${JSON.stringify(tz)} isn't a time zone (an IANA name, such as Europe/London)`);
    }
  }
  return formats.get(tz);
}

// what the clock in tz shows at the instant ms: its day number and minutes of the day
function wallClock(tz, ms) {
  const p = Object.fromEntries(zoneFormat(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: Date.UTC(+p.year, +p.month - 1, +p.day) / DAY_MS, minutes: (+p.hour % 24) * 60 + +p.minute };
}
const offsetAt = (tz, ms) => {
  const w = wallClock(tz, ms);
  return w.day * DAY_MS + w.minutes * 60000 - ms;
};
const utcOffset = (tz, ms) => {
  const min = Math.round(offsetAt(tz, ms) / 60000);
  const a = Math.abs(min);
  return `UTC${min < 0 ? '-' : '+'}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
};

// the instant (ms) at which the clock in tz shows the given day and minutes. The second pass
// corrects an offset guessed on the wrong side of a clock change.
export function instantOf(day, minutes, tz) {
  const wall = day * DAY_MS + minutes * 60000;
  const first = wall - offsetAt(tz, wall);
  return wall - offsetAt(tz, first);
}

// ---- the check ----

const RANK = { unknown: 0, stale: 1, current: 2 };

function sourceOf(s, i, checkDay, staleAfter) {
  const field = `sources[${i}]`;
  if (!given(s.name)) throw new Error(`${field}.name: name each source (the roster, the calendar export)`);
  const verified = maybeDay(s.verified, `${field}.verified`);
  const out = { name: s.name, verified: verified === null ? null : isoOf(verified), age: null };
  if (verified === null) return { ...out, state: 'unknown', why: 'no verification date' };
  if (verified > checkDay) return { ...out, state: 'unknown', why: 'verified after the check date' };
  const age = checkDay - verified;
  return { ...out, age, state: age > staleAfter ? 'stale' : 'current' };
}

// the workdays of a list of days, by the person's working days (every day when those aren't known)
const workdaysOf = (days, set) => (set ? days.filter((d) => set.has(weekdayOf(d))) : days);

// days grouped by project week: [{ week, from, to, workdays }], with "before" and "after" for days
// outside the plan's weeks
function byWeek(days, start, weeks) {
  const groups = new Map();
  days.forEach((d) => {
    const n = Math.floor((d - start) / 7) + 1;
    const week = n < 1 ? 'before' : n > weeks ? 'after' : n;
    if (!groups.has(week)) groups.set(week, []);
    groups.get(week).push(d);
  });
  return [...groups].map(([week, list]) => ({ week, from: isoOf(list[0]), to: isoOf(list.at(-1)), workdays: list.length }));
}

function personOf(p, i, ctx) {
  const field = `people[${i}]`;
  if (!given(p.id)) throw new Error(`${field}.id: give each person an id (a name or an approved identifier)`);
  if (given(p.timeZone)) zoneFormat(p.timeZone, `${field}.timeZone`);
  const hours = hoursOf(p.hours, `${field}.hours`);
  const days = daysOf(p.days, `${field}.days`);
  const missing = [!given(p.timeZone) && 'time zone', !hours && 'working hours', !days && 'working days'].filter(Boolean);
  const projectDays = ctx.start === null ? null : workdaysOf(span(ctx.start, ctx.start + 7 * ctx.weeks - 1), days);

  // the allocation, and whether its dates cover the person's workdays in the plan's weeks
  const a = p.allocation || {};
  const from = maybeDay(a.from, `${field}.allocation.from`);
  const to = maybeDay(a.to, `${field}.allocation.to`);
  if (from !== null && to !== null && to < from) throw new Error(`${field}.allocation: ends (${a.to}) before it starts (${a.from})`);
  const allocation = {
    percent: given(a.percent) ? Number(String(a.percent).replace(/\s*%$/, '')) : null,
    from: from === null ? null : isoOf(from),
    to: to === null ? null : isoOf(to),
    datesMissing: from === null && to === null ? 'no effective dates' : from === null || to === null ? `no ${from === null ? 'start' : 'end'} date` : null,
  };
  if (allocation.percent !== null && !(allocation.percent > 0 && allocation.percent <= 100)) {
    throw new Error(`${field}.allocation.percent: ${JSON.stringify(a.percent)} isn't a percentage (1-100)`);
  }
  if (projectDays === null) allocation.cover = { state: 'unknown', why: 'no confirmed start date' };
  else if (allocation.datesMissing) allocation.cover = { state: 'unknown', why: allocation.datesMissing };
  else {
    const out = projectDays.filter((d) => d < from || d > to);
    if (!out.length) allocation.cover = { state: 'covers' };
    else {
      allocation.cover = {
        state: out.length === projectDays.length ? 'none' : 'partial',
        uncovered: byWeek(out, ctx.start, ctx.weeks).filter((g) => typeof g.week === 'number'),
      };
    }
  }

  // availability: listed in a source (maybe with no entries) or not, and how fresh that source is.
  // Without a named source, a person's entries are only as fresh as the stalest source.
  if (given(p.source) && !ctx.sources.some((s) => s.name === p.source)) {
    throw new Error(`${field}.source: there's no source named ${JSON.stringify(p.source)} in sources`);
  }
  const source = given(p.source) ? ctx.sources.find((s) => s.name === p.source) : ctx.worst;
  let availability;
  if (!Array.isArray(p.absences)) availability = { state: 'unknown', why: 'not listed in an availability source' };
  else if (!source) availability = { state: 'unknown', why: 'no source given' };
  else if (source.state !== 'current') {
    availability = { state: source.state === 'stale' ? 'stale' : 'unknown', source: source.name, why: source.state === 'stale' ? `${source.name} is stale` : `${source.name}: ${source.why}` };
  } else availability = { state: p.absences.length ? 'listed' : 'none recorded', source: source.name };

  const absent = new Set();
  const absences = Array.isArray(p.absences) ? p.absences.map((x, j) => {
    const f = `${field}.absences[${j}]`;
    const start = dayOf(x.from ?? x.date, `${f}.from`);
    const end = given(x.to) ? dayOf(x.to, `${f}.to`) : start;
    if (end < start) throw new Error(`${f}: ends (${x.to}) before it starts (${x.from})`);
    const all = span(start, end);
    all.forEach((d) => absent.add(d));
    const work = workdaysOf(all, days);
    return {
      from: isoOf(start), to: isoOf(end), workdays: work.length, workdaysKnown: Boolean(days),
      weeks: ctx.start === null ? null : byWeek(work, ctx.start, ctx.weeks),
    };
  }) : null;

  return {
    id: p.id, role: p.role ?? null, timeZone: p.timeZone || null, hours: hours && `${hhmm(hours[0])}-${hhmm(hours[1])}`,
    days: daysText(days), missing, allocation, availability, absences,
    // kept for the meeting check, left out of the printed result
    _: { hours, days, absent },
  };
}

// whether a meeting that starts `at` minutes into the day, for `length` minutes (or an unknown
// length), sits inside working hours [start, end]; hours past midnight wrap around
function inside([start, end], at, length) {
  const close = end > start ? end : end + 1440;
  const begin = end > start || at >= start ? at : at + 1440;
  if (begin < start) return false;
  return length ? begin + length <= close : begin < close;
}

function attendeeAt(person, id, at, length) {
  if (!person) return { id, state: 'unknown', why: 'not in people' };
  if (!person.timeZone) return { id, state: 'unknown', why: 'no time zone' };
  const w = wallClock(person.timeZone, at);
  const out = { id, local: `${WEEKDAYS[weekdayOf(w.day)]} ${isoOf(w.day)} ${hhmm(w.minutes)}`, offset: utcOffset(person.timeZone, at) };
  if (person._.absent.has(w.day)) return { ...out, state: 'absent' };
  if (!person._.days || !person._.hours) return { ...out, state: 'unknown', why: `no ${!person._.days ? 'working days' : 'working hours'}` };
  if (!person._.days.has(weekdayOf(w.day))) return { ...out, state: 'not a working day' };
  return { ...out, state: inside(person._.hours, w.minutes, length) ? 'fits' : 'outside hours' };
}

function meetingOf(m, i, ctx) {
  const field = `meetings[${i}]`;
  const name = m.name || `meeting ${i + 1}`;
  const attendees = Array.isArray(m.attendees) ? m.attendees : [];
  const missing = [!given(m.day) && 'day', !given(m.time) && 'time', !given(m.timeZone) && 'time zone', !attendees.length && 'attendees'].filter(Boolean);
  const out = {
    name, day: m.day ?? null, time: m.time ?? null, timeZone: m.timeZone ?? null, minutes: given(m.minutes) ? Number(m.minutes) : null,
    everyWeeks: given(m.everyWeeks) ? Number(m.everyWeeks) : 1, attendees, missing,
  };
  if (out.minutes !== null && !(out.minutes > 0 && out.minutes < 1440)) throw new Error(`${field}.minutes: ${JSON.stringify(m.minutes)} isn't a length in minutes`);
  if (!(Number.isInteger(out.everyWeeks) && out.everyWeeks > 0)) throw new Error(`${field}.everyWeeks: ${JSON.stringify(m.everyWeeks)} isn't a whole number of weeks`);
  if (missing.length) return { ...out, occurrences: [], summary: [] };
  const weekday = weekdayNumber(m.day, `${field}.day`);
  const minutes = minutesOf(m.time, `${field}.time`);
  zoneFormat(m.timeZone, `${field}.timeZone`);

  // its dates: the plan's weeks, or with no confirmed start the same number of weeks from the check
  // date (examples, not project weeks); `first` sets the first date of a series that skips weeks
  const basis = ctx.start === null ? 'from the check date (no confirmed start)' : 'the plan\'s weeks';
  const from = ctx.start === null ? ctx.checkDay : ctx.start;
  const to = from + 7 * ctx.weeks - 1;
  let day = given(m.first) ? dayOf(m.first, `${field}.first`) : from + ((weekday - weekdayOf(from) + 7) % 7);
  if (weekdayOf(day) !== weekday) throw new Error(`${field}.first: ${m.first} isn't a ${WEEKDAYS[weekday]}`);
  const occurrences = [];
  for (; day <= to; day += 7 * out.everyWeeks) {
    const at = instantOf(day, minutes, m.timeZone);
    occurrences.push({
      date: isoOf(day), utc: new Date(at).toISOString(), offset: utcOffset(m.timeZone, at),
      attendees: attendees.map((id) => attendeeAt(ctx.people.get(id), id, at, out.minutes)),
    });
  }
  // for each attendee, the dates in each state
  const summary = attendees.map((id) => {
    const states = {};
    occurrences.forEach((o) => {
      const a = o.attendees.find((x) => x.id === id);
      (states[a.state] ||= []).push({ date: o.date, local: a.local || null, why: a.why || null });
    });
    return { id, states };
  });
  return { ...out, basis, occurrences, summary };
}

export function check(input) {
  if (!input || typeof input !== 'object') throw new Error('the input must be a JSON object');
  const checkDay = given(input.checkDate) ? dayOf(input.checkDate, 'checkDate') : dayOf(new Date().toISOString().slice(0, 10), 'today');
  const staleAfter = given(input.staleAfterDays) ? Number(input.staleAfterDays) : STALE_AFTER_DAYS;
  const weeks = given(input.weeks) ? Number(input.weeks) : DEFAULT_WEEKS;
  if (!(Number.isInteger(weeks) && weeks > 0 && weeks <= 104)) throw new Error(`weeks: ${JSON.stringify(input.weeks)} isn't a number of weeks`);
  const start = maybeDay(input.start, 'start');
  const sources = (input.sources || []).map((s, i) => sourceOf(s, i, checkDay, staleAfter));
  const worst = sources.length ? [...sources].sort((a, b) => RANK[a.state] - RANK[b.state] || (b.age ?? 0) - (a.age ?? 0))[0] : null;
  const ctx = { checkDay, start, weeks, sources, worst };
  const people = (input.people || []).map((p, i) => personOf(p, i, ctx));
  const ids = people.map((p) => p.id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) throw new Error(`people: ${JSON.stringify(twice)} is listed twice`);
  ctx.people = new Map(people.map((p) => [p.id, p]));
  const meetings = (input.meetings || []).map((m, i) => meetingOf(m, i, ctx));

  const unknowns = [];
  if (start === null) unknowns.push('No confirmed start date: absences and allocations aren\'t placed in project weeks.');
  if (!sources.length) unknowns.push('No sources were given, so nothing can be called current.');
  sources.filter((s) => s.state !== 'current').forEach((s) => unknowns.push(`${s.name}: ${s.state === 'stale' ? `stale (verified ${s.verified}, ${s.age} days before the check)` : s.why}.`));
  people.forEach((p) => {
    if (p.missing.length) unknowns.push(`${p.id}: no ${orList(p.missing)}.`);
    if (p.allocation.datesMissing) unknowns.push(`${p.id}: the allocation has ${p.allocation.datesMissing}.`);
    if (p.availability.state === 'unknown') unknowns.push(`${p.id}: availability unknown (${p.availability.why}).`);
  });
  meetings.forEach((m) => {
    if (m.missing.length) unknowns.push(`${m.name}: no ${orList(m.missing)}, so it can't be checked.`);
    m.attendees.filter((id) => !ctx.people.has(id)).forEach((id) => unknowns.push(`${m.name}: attendee ${id} isn't in people.`));
  });

  return {
    checkDate: isoOf(checkDay),
    start: start === null ? null : isoOf(start),
    weeks: start === null ? null : Array.from({ length: weeks }, (_, i) => ({ week: i + 1, from: isoOf(start + 7 * i), to: isoOf(start + 7 * i + 6) })),
    staleAfterDays: staleAfter,
    sources,
    people: people.map(({ _, ...p }) => p),
    meetings,
    unknowns,
  };
}

// ---- the printout, for the person writing the note ----

const table = (head, rows) => [
  `| ${head.join(' | ')} |`, `|${head.map(() => ':--').join('|')}|`, ...rows.map((r) => `| ${r.map((c) => String(c ?? '').replace(/\|/g, '\\|')).join(' | ')} |`),
];
const weekText = (g) => (typeof g.week === 'number' ? `week ${g.week}` : `${g.week} the plan's weeks`);
// an attendee's local time on a meeting date; their own date only when it isn't the meeting's
const meetingCell = (o, a) => {
  if (!a.local) return `${a.state} (${a.why})`;
  const [weekday, date, time] = a.local.split(' ');
  return `${weekday}${date === o.date ? '' : ` ${date}`} ${time} ${a.offset}: ${a.state}${a.why ? ` (${a.why})` : ''}`;
};

export function format(r) {
  const lines = [`# Availability check, ${r.checkDate}`, '', '## Sources', ''];
  lines.push(...(r.sources.length
    ? table(['Source', 'Last verified', 'Days before the check', 'State'], r.sources.map((s) => [s.name, s.verified || 'not given', s.age ?? '', s.why ? `${s.state} (${s.why})` : s.state]))
    : ['None given.']));
  lines.push('', `Stale means verified more than ${r.staleAfterDays} days before the check.`, '', '## Project weeks', '');
  if (r.weeks) lines.push(`Week 1 starts on the confirmed start, ${r.start}.`, '', ...table(['Week', 'From', 'To'], r.weeks.map((w) => [w.week, w.from, w.to])));
  else lines.push('No confirmed start date: nothing below is placed in a project week.');

  lines.push('', '## People', '');
  lines.push(...table(['Person', 'Role', 'Time zone, hours, days', 'Allocation', 'Covers the plan\'s weeks', 'Availability'], r.people.map((p) => {
    const a = p.allocation;
    const alloc = [a.percent === null ? 'no percentage' : `${a.percent}%`, a.from || a.to ? `${a.from || '?'} to ${a.to || '?'}` : 'no dates'].join(', ');
    const cover = a.cover.state === 'unknown' ? `unknown (${a.cover.why})`
      : a.cover.state === 'covers' ? 'covers every workday'
        : `${a.cover.state === 'none' ? 'none' : 'partly'}: not allocated in ${a.cover.uncovered.map((g) => `${weekText(g)} (${g.workdays} workday${g.workdays === 1 ? '' : 's'} from ${g.from})`).join(', ')}`;
    const avail = p.availability.why ? `${p.availability.state} (${p.availability.why})` : `${p.availability.state} (${p.availability.source})`;
    return [p.id, p.role, [p.timeZone || 'no time zone', p.hours || 'no hours', p.days || 'no days'].join('; '), alloc, cover, avail];
  })));

  const absences = r.people.flatMap((p) => (p.absences || []).map((x) => [p.id, x.from, x.to,
    `${x.workdays}${x.workdaysKnown ? '' : ' (working days unknown: every day counted)'}`,
    x.weeks ? (x.weeks.length ? x.weeks.map((g) => `${weekText(g)}: ${g.workdays} (${g.from} to ${g.to})`).join('; ') : 'none on a workday') : 'not placed (no confirmed start)']));
  lines.push('', '## Absences', '', ...(absences.length ? table(['Person', 'From', 'Through', 'Workdays', 'Project weeks'], absences) : ['None listed.']));

  lines.push('', '## Meetings', '');
  if (!r.meetings.length) lines.push('None given.');
  r.meetings.forEach((m) => {
    lines.push(`### ${m.name}: ${m.day || '?'} ${m.time || '?'} ${m.timeZone || '?'}${m.minutes ? `, ${m.minutes} minutes` : ''}${m.everyWeeks > 1 ? `, every ${m.everyWeeks} weeks` : ''}`, '');
    if (m.missing.length) {
      lines.push(`Can't check it: no ${orList(m.missing)}.`, '');
      return;
    }
    lines.push(`Dates: ${m.basis}.${m.minutes ? '' : ' No length given: only the start time is checked.'}`, '');
    lines.push(...table(['Date', ...m.attendees], m.occurrences.map((o) => [`${o.date} (${o.offset})`, ...o.attendees.map((a) => meetingCell(o, a))])), '');
    m.summary.forEach((s) => {
      const parts = Object.entries(s.states).map(([state, list]) => `${state} on ${list.length === m.occurrences.length ? 'every date' : list.map((x) => x.date).join(', ')}`);
      lines.push(`- ${s.id}: ${parts.join('; ')}`);
    });
    lines.push('');
  });

  lines.push('', '## Unknown', '', ...(r.unknowns.length ? r.unknowns.map((u) => `- ${u}`) : ['Nothing.']));
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

if (isMain(import.meta.url)) {
  run(async () => {
    const { opts, pos } = parseArgs(process.argv.slice(2), { flags: ['json'] });
    if (!pos[0]) throw new Error('usage: node check.mjs <check.json> [--json]');
    let input;
    try {
      input = JSON.parse(fs.readFileSync(pos[0], 'utf8'));
    } catch (e) {
      throw new Error(`${pos[0]}: ${e.code === 'ENOENT' ? 'no such file' : `not valid JSON (${e.message})`}`);
    }
    const result = check(input);
    process.stdout.write(opts.json ? `${JSON.stringify(result, null, 2)}\n` : format(result));
  });
}
