---
name: project-intake
description: Turn a new client's request for work into a concise, client-facing work plan for the kickoff (Markdown and PDF), written for the client and the platform vendor to read. Inputs can be an RFW, RFP, SOW draft, onboarding brief, discovery or kickoff notes. It covers purpose, team, scope of work (with a light survey of the current site), open questions, named phases with their dates and deliverables over the usual four weeks, risks and the meeting cadence. Commercial and internal context goes in separate internal notes. It also writes PROGRESS.md, the repository's progress tracker that the progress-report skill keeps up to date. It draws on a real Edge Delivery Services migration, so it looks for what actually drives effort there (related sites, browser-built flows, regional content, search, forms, logins, redirects). Use it whenever someone shares a new client's documents and wants a plan, a scope summary, kickoff preparation or "what are we getting into", even if they never say "work plan".
---

# Project intake

A new client's documents say what they want. They rarely say what will make it hard: the related
site nobody mentioned, the flow that only exists in the browser, the data the client still owes.
This skill reads the documents, surveys the current site, checks both against what drove the
effort on a real migration, and writes the short plan the project kicks off with. Its PDF goes to
the client and the platform vendor: who's on the team, what's in scope and what's still open, what
we deliver in each phase and by when, and when everyone meets. What's only for us stays out of it:
commercial and internal context goes in separate internal notes, and our own to-dos and the verdict
on the timing in your reply.

## What you need

- The client's documents: PDFs (read them with the Read tool, by page), Word files (convert with
  `pandoc file.docx -t gfm`), emails or notes pasted into the conversation.
- The current site's address(es), from the documents or the person.
- The team: our architect, developers and project manager, and the platform vendor's EA. Documents
  rarely name them, so they come from the person (migration-kickoff collects them before it runs
  this skill).
- The start date, and the length if it isn't the usual four weeks.
- The joint call's day, time and time zone.
- The brand on the plan: `merkle`, our default (the logo, colours and team credit on the cover,
  header and footer), or `none` when we work under the platform vendor's name or the person says
  so. migration-kickoff collects it.
- Node 18 or later for the scripts. For the PDF: pandoc and typst 0.12 or later (the renderer finds
  them on PATH, or where winget installs them). The template, brands and fonts come with this
  plugin, in `<skill>/../shared/pdf/`.

Scripts are in this skill's `scripts/` folder; call them by absolute path. Save everything in the
folder the person names, or `./intake/<client-name>/`.

## Workflow

### 1. Read every document and take notes

For each document, note its name, its date and whose it is. Then pull out, each with its source
(`brief p.3`):

- the client, and who runs the project on their side;
- the sites and their addresses;
- the goals and the reasons behind them;
- in scope, out of scope, and what's undecided;
- the target platform and authoring model (or that it isn't stated);
- milestones and dates the client named, and any agreed length (an SOW's weeks, a launch date);
- people: name, role, organization, and what they own or decide, the platform vendor's and ours
  included;
- standing meetings: day, time, time zone, who attends;
- what the client owes (data, access, decisions, handoffs), and what was last said about each, when;
- constraints (compliance, brand, dates) and the tools in use today (search, forms, analytics).

Some documents aren't the client's: the platform vendor's brief, account notes, a summary of an
internal call. Use them for what the client said, agreed to or was told: goals, sites, scope,
people, meetings, what it owes. What was only said on our side, or between us and the vendor, stays
out of the plan, even as a risk or a question: commercial figures, how the delivery is positioned,
plans or doubts at the client that only reached us that way. That goes in the internal notes. When
you can't tell whether the client knows something, treat it as internal and say so in your reply.
Leave remarks about people out of both.

### 2. Fill in what the documents don't say

The plan needs four things the documents usually leave out: our architect, developers and project
manager and the platform vendor's EA; the start date; the length, if it isn't the usual four weeks;
and the joint call's day, time and time zone. Take what migration-kickoff collected or the person
already said. If you can ask the person directly, ask once for the rest, with any other question
you have. Don't hold the plan for the answers: a role is "to be assigned", the start date and the
call's time are "to agree at kickoff", and your reply says the plan isn't ready to send without
them. Don't guess names or roles from email threads or signatures, or a start date from a deadline.

### 3. Survey the sites

```bash
node <skill>/scripts/survey.mjs https://www.client.example https://shop.client.example --out <dir>/survey
```

Survey only the sites the client runs today. The new build isn't the starting point: when a
document links to it (an `aem.page` or `aem.live` host, a da.live folder, the project's
repository), don't open it, and leave out of the plan what a document says is already set up, built
or shared there. The exception is a person who asks for a plan that starts part-way.

For each site, the survey reads robots.txt, the sitemaps and about 24 pages spread over the
sections. It takes seconds to a minute per site and writes `survey.md` and `survey.json`. It
reports:

- the page count by section;
- the platform and front-end framework;
- forms and where they post;
- search, login links, and regional or location choosers;
- PDFs, languages, tags, consent, chat and video;
- pages that send little text, or the same shell as other URLs (built in the browser);
- pages with exactly the same content as another URL (duplicates to consolidate);
- related sites the pages link to.

Read the related-sites line closely: a host many pages link to, but the documents don't
mention, is a scope question. It reads server HTML without running scripts, so it can't see
browser-built content or logged-in areas. If a site can't be reached (not public yet, behind a
VPN), say so in the plan and make the survey a deliverable of Onboarding.

### 4. Check the drivers

Go through `references/complexity-drivers.md` with your notes and the survey. Each driver lists
its signals, what it adds to the plan, the questions it raises, and what it cost on the reference
project. Use a driver only where there's a signal. Each one becomes a scope item, a phase of its
own, something we need from the client, a question or a risk, whichever fits. The reference project
is another client's: use it to judge, and don't mention it in the plan.

### 5. Write the plan

With a start date, get the dates first:

```bash
node <skill>/scripts/schedule.mjs --start 2027-01-04 --call "Thu 10:00 America/New_York"
```

It prints every weekday of the four weeks (`--weeks` for a length the documents or the person
give), the last one, and each date of the call. Take the phases' and the calls' dates from it:
a wrong date in a plan the client keeps is worse than none. Without a start date, phases go in
weeks ("Week 1", "Weeks 2 and 3").

Then follow `references/plan-template.md`: its skeleton, writing rules and section notes. In short:

- six sections: purpose and summary, team, scope of work, gaps and questions, project plan, and
  meeting cadence;
- it's written for the client: nothing commercial or internal, no to-dos of ours, no remarks about
  people;
- the body states facts and what we will do. What's open is asked once: scope in the open scope
  questions, things to hand over in what we need from the client, the rest in the questions;
- scope is three lists: in scope, out of scope, open scope questions;
- the project plan is one table of named phases with their dates, deliverables and "done when".
  Work that doesn't fit the four weeks (or the length given) is a named follow-on phase without
  dates. No verdict, effort, cost or pricing, and no length of our own;
- phases go by name everywhere, and what we need from the client is Open, Pending or Resolved with
  its date;
- every fact has its source in an HTML comment, which the PDF leaves out;
- the target platform is named, and the plan stays in that model's terms;
- it's three to six pages after the cover, the short end for a small site or a thin request;
- its front matter names the brand: `brand: merkle` unless we work under the platform vendor's name
  or the person chose `none`.

Save it as `<dir>/<client>-work-plan.md`. If the documents hold commercial or internal context,
write that to `<dir>/<client>-internal-notes.md`, as the end of the template describes, and keep it
out of the plan.

### 6. Write the progress tracker

Turn the plan into `<dir>/PROGRESS.md`, following `references/progress-template.md`: the milestones
the client named (with only the dates they gave), each phase's deliverables under the phase's name,
all Not started, and, as "Waiting on the client", what we need from the client and the decisions a
phase waits for. The plan's dates aren't targets until the client agrees to them. The tracker goes
into the project's repository (migration-kickoff copies it in with the starter kit), where the
progress-report skill keeps it up to date for each status report. So, unlike the plan, it names no
people, and it holds nothing from the internal notes.

### 7. Render and look at it

```bash
node <skill>/scripts/render-pdf.mjs <dir>/<client>-work-plan.md --no-contents --png
```

This writes the PDF beside the Markdown, which is kept, and with `--png` page images to
`<name>-pages/`. Its last lines check the plan's text, with a warning for each line that leaves a
point open in the body ("as decided", "to confirm") or says whether the work fits the weeks: fix
them, and render again until there's none.

Read the images as the client would: the tables aren't cramped, the length is right, and no source
shows. Then look for what the check can't see, fix it and render again:

- an open point in two lists: an item in scope that's also an open scope question, or a decision
  that's a question and also a row in what we need from the client;
- anything about the new build: that it's up, what's in it, who has access;
- a Team table without the EA, our architect, our developers or our project manager;
- a one-off meeting listed without a date.

The renderer prints the brand it used and where it came from: check it's the plan's. `--paper a4`
switches from US letter. Without pandoc or typst it stops: hand over the Markdown, and say so.

### 8. Report

The plan speaks to the client, so what's for us goes here. Cover each point, in a line or two:

- where the plan, its PDF, the internal notes, the tracker and the survey are, and the page count;
- whether the PDF is ready to send once they've reviewed it. It isn't while the start date or the
  joint call's time is missing: say which;
- whether the work fits the four weeks (or the length given) and why, also when it does fit; and
  which work you made a follow-on phase and why. The split is a proposal: the delivery lead confirms
  it before the plan goes out;
- questions for our side and the platform vendor, such as roles still to be assigned;
- our first steps: the access to request, what to prepare for the kickoff, the decisions to get;
- what you kept out of the plan and where it is, and everyone the Team table leaves out, by name;
- anything you couldn't check (an unreachable site, a document you couldn't read, a build you
  didn't open).

The tracker goes in the repository's root once there is one; the plan and the notes stay out of it.

## Judgment calls

- **Gaps:** when the documents are thin, the plan is short and the question list is long. Don't
  fill the gaps with typical scope.
- **The four weeks:** they're the norm, not a promise. Don't stretch them, or squeeze in work that
  won't fit: date what fits, name the rest as follow-on phases, and leave their length to the
  delivery lead. When the person gives a longer length, date all of it. When a date the client
  named (a launch, a campaign) doesn't leave room for the work, say so in your reply before the
  plan goes out.
- **Which AEM:** "AEM" alone doesn't name a target. Ask which one as the first question, with the
  model the plan works with until the client answers.
- **The documents vs the survey:** say both, and make it a question. For example, the brief says
  20 pages but the sitemap lists 1,400.
- **Product claims:** check what the platform does in the aem.live documentation (the docs-search
  skill, if installed), and any other product in its own, not in sales material or from memory.
- **How we're presented:** the Team section shows our team as the client knows it. If the documents
  say we work under the platform vendor's name, list our people that way, and put the positioning
  itself in the internal notes. Then the plan doesn't name our company anywhere else either, not
  even in passing, and it carries `brand: none`, so the PDF has no logo or team credit.
- **Sharing:** the PDF is what goes out, and the person decides when and to whom. The Markdown stays
  with us, because its comments name our sources, and so do the client's documents and the internal
  notes. Don't send, publish or post any of it.
