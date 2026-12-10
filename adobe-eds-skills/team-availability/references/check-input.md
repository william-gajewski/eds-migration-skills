# The check's input

`scripts/check.mjs` reads one JSON file, written from the intake plan and the roster. Save it as
`<dir>/<client>-availability.json`, beside the note. It holds names and absence dates, so it stays
outside the repository with the note, and the next check starts from it.

Leave out, or set to `null`, anything the sources don't give: the check reports it as unknown. Don't
fill a gap with a guess. A value that's there but malformed (a date that isn't `YYYY-MM-DD`, a time
zone that isn't an IANA name) stops the check and names the field to fix.

```json
{
  "checkDate": "2026-11-12",
  "start": "2027-01-04",
  "weeks": 4,
  "sources": [
    { "name": "roster", "verified": "2026-11-01" },
    { "name": "calendar export", "verified": "2026-11-01" }
  ],
  "people": [
    {
      "id": "Avery Example",
      "role": "architect",
      "timeZone": "America/Los_Angeles",
      "hours": "09:00-17:00",
      "days": "Mon-Fri",
      "allocation": { "percent": 100, "from": "2027-01-04", "to": "2027-01-29" },
      "source": "calendar export",
      "absences": [{ "from": "2027-01-11", "to": "2027-01-15" }, { "date": "2027-01-18" }]
    },
    { "id": "Architect (to be assigned)", "role": "architect" }
  ],
  "meetings": [
    {
      "name": "Weekly coordination",
      "day": "Thu",
      "time": "10:00",
      "timeZone": "America/Los_Angeles",
      "minutes": 60,
      "attendees": ["Avery Example", "Riley Demo"]
    }
  ]
}
```

| Field | What goes in it |
|:--|:--|
| `checkDate` | the day of the check (default: today) |
| `start` | the confirmed start date; `null` when it isn't confirmed, never a proposed date |
| `weeks` | the plan's length in weeks (default 4) |
| `sources` | each roster or availability source, with the date it was last verified as the source states it (`null` when it doesn't say). When two dates in a source disagree, give `null` and say why in the note |
| `people[].id` | the name or approved identifier the roster uses; meetings name attendees by it |
| `people[].role` | the role, as the roster or plan states it |
| `people[].timeZone` | an IANA name (`Europe/London`, `Asia/Kolkata`), as the roster states it; never from where someone lives |
| `people[].hours`, `days` | working hours, local and 24-hour (`09:00-17:00`), and days (`Mon-Fri`, `Sun-Thu`, or a list) |
| `people[].allocation` | `percent`, and `from` and `to`: the effective dates the source gives, and no others |
| `people[].source` | the source the person's absences come from; leave it out when there's one. Without it, their absences are only as fresh as the stalest source |
| `people[].absences` | every absence the source lists for them, listed holidays included: `{ "from", "to" }` (both inclusive) or `{ "date" }`. `[]` when the source lists the person with none; `null` when it doesn't cover them. Dates only, never reasons |
| `meetings[]` | `day`, `time` and `timeZone` as the plan states them; `minutes` when known; for a meeting every other week, `everyWeeks: 2` and its first date in `first`. A time you want to suggest goes in as another meeting, named as a proposal, with the same length and attendees |

List everyone the plan names, the roster candidates you might propose for its open roles, and anyone
the plan names who isn't on the roster (with only `id` and `role`, so the check reports them as
unknown).
