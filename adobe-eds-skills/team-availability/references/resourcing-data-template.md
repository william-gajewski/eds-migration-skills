# Resourcing and availability data template

Keep this information in an approved, access-controlled location the planning agent can read, or
provide the equivalent information in the request. This is a blank template: do not add actual
names, project details or OOO information to this skill repository.

Use ISO dates (`YYYY-MM-DD`) and specify each person's time zone, working hours and working days.
Keep only the minimum availability information needed for scheduling. Do not include OOO reasons
or other personal details.

## How the check reads this form

- A person on the roster with no rows in a current Availability table has no recorded absences:
  they're available at their stated allocation, within its effective dates.
- Holidays count only when they're listed: add a row for each person and holiday date. The check
  doesn't add holidays from where people live.
- No Availability table, a person who isn't on the roster or whom the table doesn't cover, an
  allocation without dates, or a source verified more than 30 days before the check means unknown,
  not available.
- Rules of the roster's own ("unavailable except on the dates below") go under Source metadata, and
  win over these.

## Source metadata

- Source owner:
- Last verified (date):
- Source location or system:
- Who the Availability table covers, if not everyone on the roster:
- The roster's own rules, if any:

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
- Regional holidays or workday exceptions (also add them as Availability rows for each person they
  affect):

Update the source when assignments, allocations or availability change. A missing person, date,
time zone or working schedule means unknown, not available.
