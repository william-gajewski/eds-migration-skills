---
title: "[Client]: team availability"
subtitle: "Internal staffing and schedule check"
date: "[Month D, YYYY]"
brand: "[the plan's brand: merkle or none]"
---

# At a glance

[One or two sentences with the overall staffing result, the most important conflict or gap, and
the decision needed. Say when source freshness or missing information limits the conclusion.]

- **Project start:** [Date or not confirmed]
- **Overall:** [Covered, gaps to resolve or cannot confirm]

# Staffing

| Role | Person, plan status, allocation | Result / action |
|:------------------|:---------------------------|:----------------|
| [Role] | [Person (team side); confirmed, proposed or to be assigned; allocation and dates] | [Covered, conflict, gap or can't confirm; action] |

# Absences and impact

| Person / role | Dates / project week | Impact / next step |
|:------------------|:---------------------|:------------------|
| [Identifier / role] | [ISO dates; week or not mapped] | [Work affected; action] |

# Meeting check

| Attendee / role | Local time / working hours | Result |
|:------------------|:---------------------------|:----------------|
| [Identifier / role] | [Meeting time, local; working hours] | [Fits, conflict on which dates, absent or unknown] |

# Sources and limitations

- **Intake plan:** [Source or location; last verified date if available.]
- **Roster / availability:** [Source or type; last verified date; current, stale, unknown or inaccessible.]
- **Check:** [scripts/check.mjs, or by hand when commands couldn't run.]

[Explain any important evidence, access or freshness limitation in brief prose. Do not include
private share links or credentials.]

# What could move the shared plan

| Affected role | Project week | Anonymized risk |
|:------------------|:--------------|:----------------|
| [Role only] | [Week] | [Short impact, no person or OOO details] |

# Attention required

List the most important items first. Use **BLOCKER** for a decision/data gap preventing reliable
confirmation or a required role without confirmed coverage; **HIGH RISK** for an evidenced likely
conflict with no confirmed mitigation; and **WATCH** for a plausible, conditional concern needing
follow-up. Do not overstate uncertain issues. For each point, give evidence, project impact and
next action/owner. If none apply, write "No blockers, high risks or watch items identified."

### [BLOCKER] [Short, specific issue]

- **Evidence:** [What the source confirms or cannot confirm.]
- **Project impact:** [Milestone, work or decision affected; confirmed or conditional.]
- **Next action:** [What needs to happen and owner, if known.]

# Decisions needed

- [Decision] — [why it is needed; owner if known].

Omit sections that do not apply. Use tables only for short, comparable records; do not use them
for summaries, explanations or lists of decisions. Keep each table narrow, with concise cell
content; split unrelated information into separate tables rather than making one wide table.
Prefer prose or bullets over a one-row table when that is easier to read. In Staffing, keep the
plan's status apart from the result: an assignment the plan confirms is still "can't confirm" when
the roster behind it is stale. "Absences and impact" holds only the absences the source lists; an
allocation that starts late or ends early is a staffing gap, in Staffing and Attention required,
not an absence. Retain the heading "Decisions needed" and say "None" if no decision
is outstanding. Do not include OOO reasons.
