---
name: team-availability
description: Check whether the team in a project-intake plan is actually available, using an approved roster and out-of-office (OOO) data, for an AEM Edge Delivery Services project. It maps absences to the plan's weeks, checks allocations and open roles, flags meeting times outside attendees' working hours, and produces a concise internal PDF report kept outside the repository. Use it after project-intake whenever someone asks who is out during the project, whether a role is covered, whether a roster is current, or whether a meeting time works across time zones, even if they only say "is everyone around in January?". It doesn't write the plan; project-intake does.
---

# AEM Edge Delivery Services team availability check

Run this skill after `project-intake` has written the work plan. If there is no intake plan yet,
say so and suggest running `project-intake` first; do not build one here. Keep it separate: the
intake plan is written for sharing, while roster and out-of-office (OOO) information is internal
and changes often. Check the proposed team and schedule against approved sources; do not make a
second project plan or promise a delivery date.

Re-run this check at least weekly while the project start is upcoming, and whenever the start date,
assignments, allocations or meeting details change. A new availability check does not require
rewriting an unchanged intake plan.

## Find the inputs

1. Read the intake plan's **Team** and **Project plan** sections. Read its meeting cadence when
   checking the listed attendees' availability. Find the approved roster and availability source
   the user identifies, using the structure in [resourcing data template](./references/resourcing-data-template.md).
2. Use a source only if it is accessible in the workspace or through an enabled connector. A share
   URL alone is not access. Never claim to have checked a link, calendar or drive you cannot open;
   ask for an accessible, sanitized export or authorized connector. Never copy private share links,
   credentials or authorization details into repository files.
3. Check when the roster and availability were last verified. Treat information as stale if its
   verification date is more than 30 days before the check. Missing or contradictory verification
   dates mean freshness is unknown. Flag stale or unknown data, do not treat it as confirmation,
   and ask for an updated source.
4. A confirmed project start date is required to map OOO dates to project weeks. If it is missing or
   unconfirmed, ask for it as a blocking question. Do not label absences Week 1, Week 2, or similar.
   You may still list each person's absence dates, and any overlap with dates the plan names (a
   launch or a milestone), without project-week labels.
5. Read only the availability information needed for this check. Use OOO dates only, never reasons.
   Do not copy real names, OOO dates or project details into this skill, its templates, or its eval
   inputs. Do not publish or share the internal note.

## Interpret availability data

Before checking staffing, establish the default assumptions about how to interpret OOO and
capacity data:

- **0 leaves means full availability.** A person listed with no OOO entries in the roster is
  assumed to be available for the entire project period. Do not flag "no data" as a gap; treat
  it as "fully available."
- **Each holiday reduces availability by one day.** A person marked with a holiday on a specific
  date has one day less availability in that week. Count holidays as one-day absences unless the
  roster specifies otherwise. Regional holidays and company-wide holidays are treated the same way.
- **Allocation without OOO is interpreted as stated.** If the roster gives a person's allocation
  (e.g., 50%, 100%) and no OOO dates, they are assumed to be available at that allocation for
  the entire project period unless a later update or calendar entry shows otherwise.

These defaults apply to every roster and project; do not ask the user to repeat them in each
request. If a roster provides explicit OOO data or different rules (e.g., "2 holidays = 2 days"), use
the roster's rules instead.

## Check staffing and availability

- Compare each role and allocation in the intake plan with the roster. Keep confirmed assignments
  distinct from recommendations. If the plan says a role is to be assigned, suggest a roster
  candidate only when their role and stated capacity fit; mark the person and assignment as
  **proposed**, not confirmed. If the roster is stale, incomplete or does not show a fit, state the
  gap and ask for a decision rather than presenting availability as certain.
- Use only the allocation and effective dates the source provides. Do not invent allocations,
  convert them to person-hours, or treat unlisted capacity as full-time.
- With a confirmed start date, map each OOO date to the intake plan's project weeks. Week 1 starts
  on the confirmed start date; each following project week is the next seven calendar days. Show
  ISO date ranges in the internal note, and interpret workdays and OOO dates in each person's
  stated time zone. If a time zone or date is unclear, flag it rather than guessing.
- Identify OOO overlaps with planned work, reduced capacity during planned work, and uncovered
  roles. For each, state the affected role and project week (when known), the evidence and freshness
  limitation, the schedule or staffing impact, and the decision or mitigation needed. Do not invent
  a backup; propose one only when the roster supports it.
- If meeting details and attendee schedules are available, compare the meeting's stated day, time
  and time zone with each attendee's workdays and working hours in their own time zone. Flag
  conflicts or missing details. Never infer a meeting time or working hours from where someone
  lives.
- Prioritize issues by impact and certainty. Use **BLOCKER** when missing or conflicting
  information prevents a reliable availability decision, or a required role has no confirmed
  coverage for planned work. Use **HIGH RISK** when evidence shows a likely capacity or schedule
  conflict on planned work and no mitigation is confirmed. Use **WATCH** for a plausible concern
  that depends on an unconfirmed assumption or needs follow-up but is not yet a demonstrated
  blocker. Do not label every absence or unknown as a blocker; explain uncertainty honestly.

## Write the internal report

Save the Markdown source and final PDF next to the intake plan, in
`<projects>/<client>/intake/<client>-availability-note.md` and
`<projects>/<client>/intake/<client>-availability-note.pdf`. This directory must be outside the
project's Git repository. If its location is unknown or inside the repository, ask for an
approved external destination; do not save either file in the repository as a fallback. The PDF
is the deliverable; keep the Markdown source beside it for regenerating the report, and do not
circulate it by default.

Follow [availability report template](./references/availability-report-template.md). Make it easy
to scan: use short, plain-language tables for comparable staffing, absence-impact, meeting-check
and anonymized shared-plan records. Keep the overall finding, source limitations, decisions and
blocker/alarm points in brief prose or bullets; do not turn explanations or action lists into
tables. Keep table cells concise, avoid wide tables and long paragraphs in cells, and use bullets
or prose when a table would have only one item or make the information harder to read. Include:

- an **Attention required** section after **What could move the shared plan** and before
  **Decisions needed**, ordered BLOCKER, HIGH RISK, then WATCH. For each point, state the evidence,
  the specific project/schedule impact, and the next action and owner if known. Distinguish
  confirmed impact from conditional risk. If there are no such points, say so explicitly;
- the intake plan and roster/availability sources reviewed, their last-verified dates, and any
  freshness or access limitations;
- a role-by-role result with the person and team side where known, confirmed or proposed status,
  stated allocation and effective dates, relevant OOO date ranges and project weeks, conflicts,
  and decisions needed;
- meeting attendee conflicts or missing time-zone/working-hours details, if applicable;
- a short set of anonymized rows that can be used in the shared plan's **What could move it**
  section. Each row may name only the affected role and project week; omit people, exact dates,
  OOO details and reasons.

Do not edit or overwrite the shareable intake plan by default. If asked to update its **What could
move it** section, add only anonymized role-and-week rows; never expose names, exact OOO dates or
reasons there. End the note with the decisions needed to confirm staffing and availability.

## Render and review the PDF

**This step is mandatory.** After saving the Markdown report, immediately render it to PDF:

1. **Run the render command** using the shared renderer. Replace `<skill-path>` with the absolute
   path to the team-availability skill folder and `<markdown-path>` with the markdown file's path:

```bash
node <skill-path>/../progress-report/scripts/render-pdf.mjs \
  <markdown-path> --no-contents --paper a4 --png
```

**Example:**
```bash
node /Users/username/Documents/GitHub/eds-migration-skills/adobe-eds-skills/progress-report/scripts/render-pdf.mjs \
  /path/to/projects/highmark/intake/highmark-availability-note.md --no-contents --paper a4 --png
```

2. **Review the generated page images** in the `-pages/` folder. Check that:
   - Tables are legible and not cramped or split in confusing places
   - Headings, prose and lists are easy to scan
   - All content is readable

3. **If rendering needs fixes:**
   - Edit the Markdown source (`.md` file)
   - Re-run the render command
   - Review the updated page images

4. **Clean up and finalize:**
   - Remove the generated `-pages/` preview directory once you approve the PDF
   - Keep only the `.md` and `.pdf` files in the external location

**Error handling:** If pandoc or typst is unavailable or rendering fails:
   - Report the specific error message explicitly
   - Leave the Markdown source in the approved external location
   - Explain which tool is missing (pandoc, typst, or both)
   - **Do NOT present the Markdown as a completed deliverable** when PDF rendering fails
   - Suggest installing the missing tools: `brew install pandoc typst` (macOS) or via your package manager

**Success criteria:** The PDF file (`.pdf`) is saved in the same directory as the Markdown source,
with the same base filename. When complete, provide the requester with:
   - The PDF file location
   - A summary of any source limitations or decisions still needed
