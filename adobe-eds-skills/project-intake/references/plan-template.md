# Work plan template

The plan is the project's kickoff document. Its PDF goes to the client's project lead and to the
platform vendor's team: what the client wants and why, who's on the project, what's in scope and
what's still open, what we deliver and when, and when everyone meets. Commercial and internal
context goes in separate internal notes (the last section of this file), never in the plan.

Aim for three to six pages after the cover: three for a small site or a thin request, about six for
several sites with rebuilt flows. Prefer lists and tables to prose, one idea per row, and only the
rows that matter.

## Writing rules

- **Client-facing.** "We" is our team, and the client goes by its name. Leave out what the client
  shouldn't read or can't act on: internal remarks, our own to-dos, a verdict on whether the work
  fits, and questions only our side or the platform vendor can answer ("who is the architect?").
  Those go in your reply.
- **State it, or ask it once.** The body holds facts and what we will do, said directly: "We migrate
  the /plans section". No "could", "to confirm" or "assumption" in it. Whatever is open is asked
  once, in the one list it belongs to:
  - what's in or out, or how much of it: "Open scope questions";
  - something to hand over (data, access, a document): "What we need from <Client>";
  - a decision, a date or a fact, who approves or reviews what included: "Questions", even when a
    document lists it with what the client owes.

  Every question says what the plan works with until it's answered ("We plan on ..."), and the body
  states that as the plan, without pointing back to the question: "Search stays on the current
  service", not "Search (question 5)", "linked or rebuilt, as decided" or "as in the open scope
  questions". Only three things may stay open in the body itself: a role "to be assigned", and a
  start date and a call's time "to agree at kickoff".
- **Sources in comments.** After a fact, name its source in an HTML comment:
  `<!-- src: brief p.3 -->`, `<!-- src: survey -->`, or the role and date for what someone told you,
  `<!-- src: delivery lead, Nov 9 -->`. Comments don't reach the PDF: the client gets a clean
  document, and the Markdown, which stays with us, shows where each fact came from. Something no
  source says is a question, or our own plan.
- **From before the work starts.** The client's documents, what the person told you, and the survey
  of the sites the client runs today. Nothing about the new build, even when a document describes it
  or links to it: not that an environment is up, what's in it, or who already has access. What's still
  to set up (the site, its repository, access) goes in, in one place: Onboarding's deliverables when
  we do it, "What we need" when the client does.
- **Dates from the script,** never worked out by hand (SKILL.md, step 5).
- **The length isn't ours to set.** The dated phases fill the usual four weeks, or the length the
  documents or the person give. Work that doesn't fit is a follow-on phase: named, with what it
  delivers, and with no dates or number of weeks. No effort, rates, cost or pricing, and no view on
  how many people the work needs (the Team section lists who's assigned). Sizing signals (page
  counts, templates, sites, forms, integrations) belong in the plan.
- **Phases go by name,** the same names in the plan, PROGRESS.md and the progress reports:
  Onboarding, Core build, Page migration, one phase per large feature under the feature's own name
  (Regional branding, Shop and API integration, Search), then Accessibility, SEO and launch. Keep
  the standard names as they are, the last one too: when nothing replaces the current site yet, its
  launch is publishing at the new site's own address. Refer to a phase by its name everywhere
  ("Needed for: Core build"), never by a number.
- **Don't invent scope.** If the documents don't say whether something is in scope, it's an open
  scope question, and so is anything we'd add that nobody asked for, such as author training.
- **People: names in the Team section and the meeting list, roles elsewhere.** Record what each
  person owns or decides. Leave out remarks about people, even when the source makes them
  ("slow-moving", "difficult").
- **Nothing commercial or internal.** Deal size, renewal timing, sales strategy, how the delivery
  is positioned, and whatever else the client doesn't know we know (SKILL.md, step 1) go in the
  internal notes.
- **One platform model.** Name the target (see complexity-drivers.md, 17) and use its terms only.
  Don't mix Document Authoring, Universal Editor, AEM as a Cloud Service and AEM 6.5 vocabulary.
- **Claims about products are checked.** Before saying the platform does something, check it in the
  aem.live documentation (the docs-search skill can search it). The same goes for any other product
  the plan leans on, such as a font or search service: check its own documentation, or leave the
  claim out, since what you remember may be out of date. Don't repeat sales-deck claims.
- **Plain words, defined where they first appear.** Spell out "Edge Delivery Services" at first use.
  Explain a term the reader may not know (the client's jargon, a code name, "block") in a few words
  in the sentence that first uses it, not further down.
- **Tables for the PDF:** pipe tables with left-aligned `:---` separators. The number of dashes in
  each column sets its share of the width, so give wide columns more dashes. Give every table a
  real header row: the PDF template bolds the first row, so an empty header makes the first data
  row look like one.

## Skeleton

```markdown
---
title: "<Client>: <program or project name>"
subtitle: "Work plan (draft)"
date: "<Month D, YYYY>"
brand: "<merkle, or none>"
---

# Purpose and summary

<Purpose, in one or two sentences: what the client wants and why. <!-- src: brief p.1 --> Then two to
four sentences: the sites and their size, the target platform and how pages are authored, what the
dated phases deliver, and what follows them.>

| Item | Detail |
|:-------------|:------------------------------------------------------|
| Client | <organization; the part running the project, if different> |
| Sites | <host (pages)>; ... |
| Target | <platform and authoring model> |
| Timeline | <Month D to Month D, YYYY; or four weeks from a start date to agree at kickoff>. Follow-on: <phase names, if any> |
| Sources | <the client's documents, each with its date>; our survey of <hosts>, <date> |

# Team

| Organization | Role | Name | Owns or decides |
|:-----------------|:-------------------|:-------------------|:----------------------------------|
| <platform vendor's name> | Enterprise architect (EA) | <name, or to be assigned> | <what they own or decide> |
| <our organization, as the client knows it> | Architect | <name, or to be assigned> | <...> |
| <our organization> | Developers | <names, or to be assigned> | <...> |
| <our organization> | Project manager | <name, or to be assigned> | <...> |
| <client> | <role> | <name> <!-- src: ... --> | <what they own or decide> |
| <other party> | <role> | <name> | <what they own or decide> |

# Scope of work

## In scope

- <item> <!-- src: brief p.2 -->

## Out of scope

- <item> <!-- src: brief p.2 -->

## Open scope questions

1. **<Item>:** <in or out, or how much of it?> <Who decides, as a role, and the phase that waits for
   the answer.> We plan on <...> until then. <!-- src: ... -->

## Starting point

<The sites the client runs today: one table row per site from the survey. Then what the survey and
the documents found that affects the work. Only what applies.>

| Site | Pages | Platform | Largest sections |
|:-------------------|-----:|:-----------------------|:----------------------------------|

- **Forms:** ...
- **Search:** ...
- **Logged-in areas:** ...
- **Regional or personalized content:** ...
- **Pages built in the browser:** ...
- **Documents and assets:** ...
- **Tags, analytics, consent:** ...
- **Related sites:** <host (n of N sampled pages link to it)>

## Target

- **Platform:** <target>, and what follows from it (where content is authored, where code lives,
  how pages are published).
- **Sites and repositories:** <one site or several; one repository or shared code>.
- **What gets rebuilt, kept or linked:** <integrations and features, one line each; for one that's
  still a question, what we plan on>.

# Gaps and questions

<Only when something couldn't be checked, one or two sentences: what, and when we'll check it.>

## What we need from <Client>

| Needed | From | Needed for | Status |
|:-----------------------------|:-----------------|:------------------|:-----------------------------|
| <data, access or a document to hand over> | <role> | <phase, by name> | Pending: promised on the Sep 14 call |
| <...> | <role> | <phase, by name> | Open: asked in this plan, <Mon D> |

## Questions

<Numbered on from the open scope questions, so each question has one number. The ones that hold up
Onboarding first.>

4. **<Topic>:** <question> <Why it matters: what the answer changes.> We plan on <...> until then.

# Project plan

<One or two sentences: what the client has at the end of the dated phases, and when. Then what
follows, if anything, and why it comes after.>

| Phase | Dates | Deliverables | Done when |
|:-----------------|:------------------|:------------------------------------|:------------------------|
| Onboarding | <Jan 4 to Jan 8> | <deliverable>; <deliverable> | <exit criteria in one line> |
| Core build | <Jan 11 to Jan 15> | <...> | <...> |
| Page migration | <Jan 18 to Jan 22> | <...> | <...> |
| <feature phase that fits> | <...> | <...> | <...> |
| Accessibility, SEO and launch | <Jan 25 to Jan 29> | <...> | <...> |
| <phase that doesn't fit> | Follow-on | <what we plan on, never "as decided"> | <...> |

<With follow-on phases, one line: they get their dates in a plan of their own, agreed with <Client>
before the last dated phase ends.>

## Risks

- **<Risk>:** <what shows it, and the phase it would hold up>. <What we do about it.> <!-- src: ... -->

# Meeting cadence

| Meeting | When | Dates | Who | Covers |
|:----------------|:--------------------|:------------------|:--------------------|:--------------------|
| Joint project call | <Thursdays, 10:00 to 10:30 AM ET (UTC-5)> | <Jan 7, 14, 21 and 28> | <the platform vendor, our team and the client, by name> | <progress, decisions, what we need> |

<Other standing meetings, one row each. Then one line: we send a progress report before each joint
call.>
```

## Notes on the sections

- **Front matter:** `brand` sets the PDF's logo, colours and team credit. It's `merkle`, our
  default, unless we work under the platform vendor's name (SKILL.md, "How we're presented") or the
  person chose otherwise: then `none`, which has no logo and no credit.
- **Purpose and summary:** someone reading only this should know what they're getting, by when, and
  what comes after. The Sources row names the client's own documents and our survey. A document the
  client hasn't seen, such as the platform vendor's brief, isn't named there: comments cite it.
- **Team:** our team and the platform vendor's EA come from the person (or migration-kickoff), the
  client's and other parties' people from the documents: everyone they give a part in the project.
  The EA, our architect, our developers and our project manager are always in the table: "to be
  assigned" until someone is named, or "none" when the person says there isn't one. Name each
  organization: the platform vendor is the company behind the target platform, and our organization
  goes by the name the client knows it by, which on a plan with our brand is the company in the logo
  ("Our team" only when nobody has said). Give each role as its source does, without inferring it
  from a job title. Several people in one role can share a row. Someone the documents name without
  saying what they do on the project is left out, and your reply names each of them, not only their
  group.
- **Scope of work:** three lists, not a table, because an item in one has no counterpart in the
  others. An item is in one list only: something the client asked for whose scope is still open goes
  in the open list, not also in scope "as agreed below". When nothing has been ruled out, the
  out-of-scope list says that and stops: "Nothing has been ruled out yet."
- **Starting point:** quote numbers from the survey with their basis (sitemap count, sampled
  pages). Say what the survey can't see: it reads server HTML without running scripts, so
  browser-built content and logged-in areas are invisible to it. A related site the documents
  don't mention is listed here as a fact, and asked about in the open scope questions.
- **Target:** what the new site will be, as the documents or the person say it, never what's set up
  already. When they don't name the platform, leave out what depends on it and make the platform the
  first question, with the one the plan works with.
- **What we need:** what someone at the client hands over. A decision, a date, a choice of pages or
  who does what isn't a row here, because it's already a question. Each status is one word, then
  what happened last and its date, so the client can see where it stands.
  - **Open:** asked, with nothing back yet: "Open: asked in this plan, Jan 4".
  - **Pending:** promised, or being worked on: "Pending: promised on the Sep 14 call".
  - **Resolved:** received, decided, or no longer needed: "Resolved: received Sep 22".
- **Questions:** what the documents leave open and what the drivers raise, for the client to answer.
  Don't ask what the documents already answer, what's on another list, or what's ours to decide. A
  start date or a call's time the client has to agree is a question here.
- **Project plan:** shape the phases to the project, and leave out one it doesn't need. What they
  usually hold:
  - **Onboarding:** kickoff, access, the page and template inventory, the look-and-feel bar, the
    record of the current site as it is on day 1.
  - **Core build:** styles, header and footer, the blocks the first templates need, importers.
  - **Page migration:** pages imported by template and checked against the current site, redirects
    after each batch, the client's review on preview.
  - **A phase per large feature:** a transactional flow, regional logic, search, forms. A feature we
    plan on leaving where it is until the client answers has no phase: Target says it stays.
  - **Accessibility, SEO and launch:** accessibility and performance checks, what search engines
    read compared with the current site, fixes from review, publishing, the cut-over steps,
    handover.

  Deliverables are things the client can see (a template, a feature, a section of pages, a
  checklist), and they become PROGRESS.md's rows. The first phase starts on the start date, the
  last dated one ends by the last weekday the script prints, and phases can overlap. With no start
  date, the Dates column says "Week 1" or "Weeks 2 and 3".
- **What fits the dated phases:** Onboarding, Core build and the launch steps always do. Of the
  rest, take what the client named first, then what gives the most with the fewest unknowns: a
  rebuilt flow, a search service or data that hasn't arrived rarely fits. When only some pages fit,
  Page migration names their sections, and the others are a follow-on phase, "Page migration:
  remaining sections". What a client's deadline needs and the length can't hold goes in your reply,
  for the person to settle before the plan goes out.
- **Risks:** three to five, each with a signal. "The client may be slow" isn't one; "the ZIP list,
  promised on Sep 14, isn't here yet" is. The drivers in complexity-drivers.md are risks when they
  apply, and so is a public holiday or year end inside the dates. Say what it would hold up, never
  by how many weeks.
- **Meeting cadence:** the joint call with the platform vendor and the client, and any other
  standing meeting the documents or the person name: the day, the time with its time zone, and
  every date within the plan. If the day is known and the time isn't, give the day and its dates,
  with the time "to agree at kickoff". A one-off meeting (the kickoff, a workshop) gets a row once its
  date is set; until then it's a deliverable of its phase.
- **Thin requests:** when the documents are short or the survey couldn't run, most of the plan is
  unknown, and the questions carry it. Keep Starting point and Target to a few lines each, and leave
  out any row or bullet that would only say "unknown".

## Internal notes

Write `<client>-internal-notes.md` beside the plan when the documents hold commercial or internal
context, and skip it when they don't. It's for our team only: Markdown without a PDF, facts only,
each with its source in brackets, and no remarks about people. Like the plan, it stays out of the
repository.

```markdown
# <Client>: internal notes

Not for the client. Goes with the work plan of <Month D, YYYY>.

- **Commercial:** <deal size, renewal timing, the wider opportunity> [source]
- **Positioning:** <how the delivery is presented, and how our team appears to the client> [source]
- **Not in the plan:** <what only an internal document says: other plans at the client, risks and
  opinions reported between us and the platform vendor> [source]
```
