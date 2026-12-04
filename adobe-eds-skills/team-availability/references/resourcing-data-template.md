# Resourcing and availability data template

Keep this information in an approved, access-controlled location the planning agent can read, or
provide the equivalent information in the request. This is a blank template: do not add actual
names, project details or OOO information to this skill repository.

Use ISO dates (`YYYY-MM-DD`) and specify each person's time zone, working hours and working days.
Keep only the minimum availability information needed for scheduling. Do not include OOO reasons
or other personal details.

## Default assumptions (apply to all rosters)

These assumptions are built into the team-availability skill and do not need to be restated for
each project:

- **0 leaves means full availability.** A person with no OOO entries is assumed fully available
  for the project period. Silence on availability = fully available.
- **Each holiday reduces availability by one day.** A person with a holiday on a date has one day
  less availability that week. Holidays are counted as single-day absences unless specified
  otherwise.
- **Allocation without OOO is interpreted as stated for the full project.** If a roster shows a
  person at 50% allocation and no OOO, they are available at 50% for the entire project unless a
  later update shows otherwise.

If a roster specifies different rules (e.g., "2 holidays = 2 days off", or "X person is unavailable
except for the below dates"), those rules override the defaults for that roster.

## Source metadata

- Source owner:
- Last verified (date):
- Source location or system:

## Team roster

| Person or approved identifier | Team side (our team / platform vendor) | Role (platform vendor's EA / architect / developer / project manager) | Skills or project responsibility | Allocation and effective dates | Time zone | Working hours and days (local) | Source / verified date |
|---|---|---|---|---|---|---|---|
| `<identifier>` | `<team side>` | `<role>` | `<relevant responsibility>` | `<e.g. 50% from YYYY-MM-DD to YYYY-MM-DD>` | `<IANA time zone>` | `<e.g. 09:00-17:00, Monday-Friday>` | `<source; date>` |

## Availability

| Person or approved identifier | Unavailable from | Through (inclusive) | Source / verified date |
|---|---|---|---|
| `<identifier>` | `YYYY-MM-DD` | `YYYY-MM-DD` | `<approved calendar or source; date>` |

## Project-specific planning inputs

- Intake plan location:
- Confirmed project start date and source:
- Meeting day, time, time zone and frequency:
- Meeting attendees (approved identifiers):
- Relevant regional holidays or workday exceptions:

Update the source when assignments, allocations or availability change. A missing person, date,
time zone or working schedule means unknown, not available.
