---
name: team-availability
description: Check whether the team in a project-intake plan is actually available, using an approved roster and out-of-office (OOO) data, for an AEM Edge Delivery Services project. It maps absences and listed holidays to the plan's weeks, checks allocations and open roles, checks every meeting date against each attendee's working hours across time zones and clock changes, and writes a concise internal report (Markdown and PDF) kept outside the repository. Use it after project-intake whenever someone asks who is out or on leave during the project, whether a role is covered, whether a roster is current, or whether a meeting time works across time zones, even if they only say "is everyone around in January?". It doesn't write the plan; project-intake does.
---

# Team availability

project-intake's plan names the team and the weeks, but it doesn't know who will be out. This skill
checks the plan's team against the approved roster and out-of-office (OOO) data: absences by project
week, allocations against those weeks, people to propose for open roles, and every meeting date in
each attendee's own time. It writes an internal note, Markdown and PDF, kept outside the repository.
It doesn't write or change the plan, and it doesn't promise a date.

Run it after project-intake, again at least weekly while the start is coming up, and whenever the
start date, assignments, allocations or meetings change. A new check doesn't need a new plan.

## What you need

- The intake plan: its Team, Project plan and Meeting cadence sections, and the brand in its front
  matter. With no plan yet, say so and suggest project-intake; don't build one here.
- The approved roster and availability (OOO) data, as a file in the workspace or through an enabled
  connector, ideally in the shape of `references/resourcing-data-template.md`. A share link alone
  isn't access: never say you checked a link, calendar or drive you couldn't open. Ask for a
  sanitized export or a connector instead.
- The confirmed start date, from the plan (the first date in its Timeline row; "to agree at
  kickoff" isn't confirmed) or the person.
- Node 18 or later for the scripts. For the PDF, pandoc and typst 0.12 or later (the renderer finds
  them on PATH, or where winget installs them, and the machine check reports them). The template,
  brands and fonts come with this plugin, in `<skill>/../shared/pdf/`.

Scripts are in this skill's `scripts/` folder; call them by absolute path.

## Where the note goes

Save it in the intake plan's folder, as `<client>-availability-note.md` and `.pdf`, when that folder
is outside the project's repository: migration-kickoff keeps it in `<projects>/<client>/intake/`,
next to the clone. The note names people and their absences, so it never goes in the repository,
not even in an ignored folder. If the plan is inside the clone (project-intake run alone saves to
`./intake/<client>/`), or you can't tell, ask for an approved folder outside it; don't fall back to
the repository. Never copy private share links, credentials or authorization details into any file.

## Workflow

### 1. Read the inputs

Read the plan's Team, Project plan and Meeting cadence, then the roster and the availability data.
Take only what the check needs: roles, allocations and their effective dates, time zones, working
hours and days, absence dates, and the meetings. Never the reasons for an absence.

### 2. Run the check

Write what you read to `<dir>/<client>-availability.json`, where `<dir>` is the note's folder
(above), in the shape `references/check-input.md` shows (read it the first time), then:

```bash
node <skill>/scripts/check.mjs <dir>/<client>-availability.json
```

It prints:

- how old each source is: stale when it was verified more than 30 days before the check;
- the project weeks: week 1 starts on the confirmed start date, and each week is the next seven
  days;
- each person's allocation against those weeks, and each absence's workdays by week;
- every meeting date in each attendee's local time, inside or outside their hours and days.

It converts each meeting date on its own, because clocks change on different days around the world
(the US and the UK in March, and in October or November): a time that fits one week can miss the
next. Use its dates and times in the note rather than working them out again. A malformed value
stops it with the field to fix: correct the JSON and run it again. If you can't run commands, do
the same steps by hand and say so in the note's sources and limitations.

### 3. Freshness and the start date

- A stale source, or one with missing or contradictory verification dates, confirms nothing: flag
  it and ask for an updated source.
- Without a confirmed start date, absences can't be placed in project weeks. Ask for the date as a
  blocking question, and don't label anything Week 1, Week 2 or similar. You can still list each
  person's absence dates, and any overlap with dates the plan names (a launch, a milestone).

### 4. Staffing

- Compare each role and allocation in the plan with the roster. Keep confirmed assignments apart
  from recommendations.
- For a role the plan leaves to be assigned, suggest a roster candidate only when their role and
  stated allocation fit, and mark them **proposed**, not confirmed. If the roster is stale,
  incomplete or has no fit, state the gap and ask for a decision.
- For each absence or allocation gap that touches planned work, give the role and project week,
  the evidence and how fresh it is, the impact on the schedule, and the decision or mitigation
  needed. Propose a backup only when the roster has one.

### 5. Meetings

From the check's output, compare each meeting date with every attendee's working days and hours in
their own time zone: a conflict, an absence on a meeting date, or a missing detail. A meeting that
fits some weeks and not others is a conflict on those dates. Before you suggest another time, check
it: add it to the JSON as a second meeting, named as a proposal, with the same length, and run the
check again. Never infer a meeting time, working hours, a time zone or a holiday from where someone
lives.

### 6. Write the note

Follow `references/availability-report-template.md`. Its front matter carries the plan's brand
(`merkle` or `none`; `merkle`, the default, when the plan has none), so the PDF matches the plan
even though the note is outside the repository, where the project's brand can't be found. Make it easy to scan: short tables for comparable records
(staffing, absences, meeting checks, the anonymized rows), and prose or bullets for the overall
finding, the sources' limits, the points that need attention and the decisions. Keep table cells
short, and use bullets where a table would have one row. It holds, in order:

- the overall result and the decision needed;
- staffing, role by role: the person and team side, the plan's status (confirmed, proposed, to be
  assigned), the allocation and its dates, and the result (covered, conflict, gap, or can't
  confirm when the source is stale or silent);
- the absences the source lists, with their dates and project weeks (an allocation that ends
  early is a staffing gap, not an absence), and the meeting check;
- the sources, their verification dates, and any freshness or access limits;
- a few anonymized rows for the plan's **Risks** section: a role and a project week only, never
  people, exact dates or reasons;
- **Attention required**: BLOCKER, then HIGH RISK, then WATCH, each with its evidence, its impact
  (confirmed or conditional), and the next action and owner if known. If there are none, say so;
- the decisions needed to confirm staffing and availability.

Don't edit the plan: it goes to the client. If asked to update its **Risks** section, add only the
anonymized rows.

### 7. Render and look at it

```bash
node <skill>/scripts/render-pdf.mjs <dir>/<client>-availability-note.md --no-contents --png
```

This writes the PDF beside the Markdown, which is kept, and with `--png` page images to
`<name>-pages/`. Read them: check that tables aren't cramped or split badly and that the headings
and lists scan, then fix the Markdown and render again. The renderer prints the brand it used and
where it came from: check it's the plan's. Then delete the `-pages/` folder; the images are only for
this check. `--paper a4` switches from US letter. If pandoc or typst is missing or the render fails,
the script says why: hand over the Markdown, say the PDF wasn't made and why, and don't present the
Markdown as the finished report.

### 8. Report

Tell the person where the note is, the overall result, the blockers and high risks, who is proposed
for open roles, the decisions needed, and anything you couldn't check (a source you couldn't open,
a missing start date). The note is internal: don't publish or share it.

## How to read the data

These hold for every roster unless the roster states its own rules (say, "unavailable except on the
dates below"), which win:

- **No entries means no absences, if the source is current.** A person a current availability
  source lists with no absences is available at their stated allocation, within its stated dates.
  That's not a gap.
- **Missing is unknown, not available.** No availability source, a stale one, a person it doesn't
  list, or an allocation without dates: say what's missing and ask for it. Don't present the person
  as available.
- **Holidays are absences, and only the listed ones count.** A holiday the roster or calendar lists
  is an absence on that person's working days. Don't add holidays from where someone lives or their
  time zone. If the source doesn't say whether it includes holidays, ask once, in the decisions.
- **An allocation holds only within its dates.** Don't stretch it to the whole project, invent one,
  turn it into hours, or treat an unlisted allocation as full time.

## Judgment calls

- **How serious:** BLOCKER when missing or conflicting information prevents a reliable decision, or
  a required role has no confirmed coverage for planned work. HIGH RISK when the evidence shows a
  likely capacity or schedule conflict on planned work and no mitigation is confirmed. WATCH for a
  plausible concern that depends on an unconfirmed assumption. Not every absence or unknown is a
  blocker: say how certain each one is.
- **Proposed isn't confirmed:** a roster candidate who fits stays proposed until the assignment is
  confirmed, and the platform vendor confirms its own people.
- **Privacy:** read only the availability the check needs, and dates, never reasons. Don't copy real
  names, absence dates or project details into this skill, its templates or its evals. The note and
  the check's JSON stay in the approved folder; don't publish or circulate them.
