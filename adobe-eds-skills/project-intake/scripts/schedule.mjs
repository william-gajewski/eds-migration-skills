// The dates a work plan needs, worked out from its start date: the weekdays of each week, the last
// one, and every date of a weekly call. Week 1 starts on the start date, and each week is the next
// seven days. The weeks and the call dates come from team-availability's check(), so the plan and
// the availability note count the same days.
//
// usage: node schedule.mjs --start YYYY-MM-DD [--weeks 4] [--call "Thu 10:00 America/New_York"]...
//   --weeks: the plan's length, when the documents or the person give one (default 4)
//   --call: a weekly call's day, 24-hour time and time zone (an IANA name); once per call
//   prints the dates; writes nothing
import { isMain, parseArgs, run } from '../../shared/script/script.mjs';
import { check } from '../../team-availability/scripts/check.mjs';

const USAGE = 'usage: node schedule.mjs --start YYYY-MM-DD [--weeks 4] [--call "Thu 10:00 America/New_York"]...';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const dateOf = (iso) => new Date(`${iso}T00:00:00Z`);
const addDays = (iso, n) => new Date(dateOf(iso).getTime() + n * 86400000).toISOString().slice(0, 10);
const isWeekday = (iso) => ![0, 6].includes(dateOf(iso).getUTCDay());
const dayName = (iso) => DAYS[dateOf(iso).getUTCDay()];
// "Monday, January 4, 2027", and "Jan 4", with the year when it isn't the start's
const long = (iso) => `${dayName(iso)}, ${MONTHS[dateOf(iso).getUTCMonth()]} ${dateOf(iso).getUTCDate()}, ${iso.slice(0, 4)}`;
const short = (iso, start) => `${MONTHS[dateOf(iso).getUTCMonth()].slice(0, 3)} ${dateOf(iso).getUTCDate()}${iso.slice(0, 4) === start.slice(0, 4) ? '' : `, ${iso.slice(0, 4)}`}`;

export function schedule({ start, weeks = null, calls = [] }) {
  const meetings = calls.map((text) => {
    const m = String(text).trim().match(/^(\S+)\s+(\d{1,2}:\d{2})\s+(\S+)$/);
    if (!m) throw new Error(`--call ${JSON.stringify(text)}: give the day, the 24-hour time and the time zone, such as "Thu 10:00 America/New_York"`);
    // check() dates a meeting only when it has attendees; who they are doesn't matter here
    return { name: `--call ${JSON.stringify(text)}`, day: m[1], time: m[2], timeZone: m[3], attendees: ['everyone'] };
  });
  const r = check({ start, weeks, meetings });
  const plan = r.weeks.map((w) => ({
    ...w, weekdays: Array.from({ length: 7 }, (_, i) => addDays(w.from, i)).filter(isWeekday),
  }));
  return {
    start: r.start,
    lastWeekday: plan.at(-1).weekdays.at(-1),
    weeks: plan,
    calls: r.meetings.map((m) => ({
      time: m.time, timeZone: m.timeZone, dates: m.occurrences.map(({ date, offset }) => ({ date, offset })),
    })),
  };
}

export function format(s) {
  const lines = [
    `# Dates: ${s.weeks.length} week${s.weeks.length === 1 ? '' : 's'} from ${long(s.start)}`, '',
    `Last weekday: ${long(s.lastWeekday)}.`, '',
  ];
  if (!isWeekday(s.start)) lines.push(`Check the start date: it's a ${dayName(s.start)}.`, '');
  s.weeks.forEach((w) => lines.push(`- Week ${w.week}: ${w.weekdays.map((d) => `${dayName(d).slice(0, 3)} ${short(d, s.start)}`).join(', ')}`));
  s.calls.forEach((c) => {
    // the offset once, or by date when the clocks change during the plan
    const same = new Set(c.dates.map((d) => d.offset)).size === 1;
    const dates = c.dates.map((d) => `${short(d.date, s.start)}${same ? '' : ` (${d.offset})`}`).join(', ');
    lines.push('', `Call on ${dayName(c.dates[0].date)}s at ${c.time} ${c.timeZone}${same ? ` (${c.dates[0].offset})` : ', where the clocks change during the plan'}: ${dates}`);
  });
  return `${lines.join('\n')}\n`;
}

if (isMain(import.meta.url)) {
  run(async () => {
    const { opts } = parseArgs(process.argv.slice(2), { repeat: true });
    if (typeof opts.start !== 'string') throw new Error(USAGE);
    if (opts.weeks === true || opts.call === true) throw new Error(USAGE);
    process.stdout.write(format(schedule({ start: opts.start, weeks: opts.weeks, calls: [].concat(opts.call || []) })));
  });
}
