# Progress tracker template

`PROGRESS.md` goes in the project's repository, next to `PROJECT-LOG.md`. It holds what the project
delivers and where each part stands: the milestones the client named, each phase's deliverables,
and what the client owes. The `progress-report` skill reads it for every status report, updates it
from the evidence (merged pull requests, pages live, the project log), and reports what moved. The
log keeps the history (what was decided, when, by whom); this file keeps the current state.

Unlike the work plan, it's committed, so:

- no people's names: roles and teams;
- nothing from the internal notes: no commercial figures, positioning or remarks;
- in a public repository it's public too.

## Writing rules

- **Deliverables, not activities.** One row per thing the client would recognize: a template, a
  feature, a section of pages, a checklist. Merge small ones until each phase has three to six
  rows, fifteen to thirty in all.
- **The plan's phases, under the plan's names.** In its order and without numbers, the follow-on
  phases included. The progress reports use the same names, so the client follows one set of them
  from the kickoff to the handover.
- **Statuses:** Not started, In progress, In review (on preview, waiting for the client's sign-off),
  Done, Blocked (say on what), Dropped (cite the "Decided" entry in PROJECT-LOG.md). A milestone is
  In progress once anything it needs has started. For what the client owes, as in the plan: Open
  (asked, with nothing back yet), Pending (promised, or being worked on), Resolved (received,
  decided, or no longer needed), the last two with what happened and its date: "Pending: promised
  for 2026-09-14".
- **Start honest.** Every row starts Not started, with the plan's date in Updated; only in a plan
  that starts part-way is what's done already Done, with its evidence. A row that's waiting on
  something, even a site the survey couldn't reach, still starts Not started: what it waits on goes
  in "Waiting on the client". Updated changes when the status does.
- **Targets only from the client.** A target is a date the client gave or agreed, with its source.
  The plan's dates are ours until the client agrees to them: a phase's last day becomes a target
  only then, with the PROJECT-LOG.md entry that says so as its source. Otherwise the target is "-".
  "Before the spring campaign" is a target of "spring (date to confirm)", and a question in the
  plan.
- **Page sections with their size.** "/plans section (120 pages)", from the survey or the inventory,
  so the report can say how many are live.
- **Evidence in a few words:** a pull request, a page live, a log date. Empty while Not started.
- **Tables for the parser:** pipe tables with a header row and a Status column, one table per
  section, under `## ` headings. The progress-report script reads them, so keep the columns as below.

## Skeleton

```markdown
# Progress

What we deliver for <Client> and where each part stands, from the work plan of <Month D, YYYY>. The
`progress-report` skill reads this file for each status report and proposes changes from the
evidence. Change a row when its status changes, and put the why in PROJECT-LOG.md.

<!-- Statuses: Not started, In progress, In review (on preview, waiting for the client's sign-off), Done, Blocked (say on what), Dropped (cite the decision in PROJECT-LOG.md). Waiting on the client: Open, Pending (promised, with the date), Resolved (received, decided or not needed, with the date). Target: a date the client gave or agreed, else "-". Updated: when the status last changed. -->

## Milestones

| Milestone | Target | Needs | Status | Updated | Source |
|:---|:---|:---|:---|:---|:---|
| <a milestone the client named> | <YYYY-MM-DD, or -> | <phases or deliverables it needs> | Not started | <plan date> | <the client's document, or the log entry> |

## <Phase>

Done when: <the plan's exit criteria>.

| Deliverable | Status | Updated | Evidence |
|:---|:---|:---|:---|
| <deliverable> | Not started | <plan date> | |

## <Follow-on phase>

Follow-on: no dates yet. Done when: <the plan's exit criteria>.

| Deliverable | Status | Updated | Evidence |
|:---|:---|:---|:---|
| <deliverable> | Not started | <plan date> | |

## Waiting on the client

| Needed | From (role) | Needed for | Asked | Status |
|:---|:---|:---|:---|:---|
| <data, access or decision> | <role> | <phase or deliverable> | <YYYY-MM-DD> | Open |
```

Leave out the Milestones section when the documents name none. The phases are the rows of the plan's
Project plan table, and "Done when" is that table's column. "Waiting on the client" is the plan's
"What we need from <Client>" table, then a row for each open question a phase waits for, as the
decision we need ("Which sections move"): the plan asks it once, and the tracker follows it until
it's answered. Asked is the day the client was first asked: the plan's date for what the plan asks
first.
