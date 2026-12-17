---
name: project-outtake
description: Write one concise, client-facing handover document for an AEM Edge Delivery Services project, as Markdown and PDF. It covers what was delivered and its verified status, known issues, next steps with owners, short sections for authors, site administrators and developers, and an appendix answering the client's own questions. Questions that come before the handover get a short answers document, which the handover later collects. Every claim is checked, on the day it's issued, against the project's repository, live site, configuration and measured Lighthouse scores. The document says what's in place, what the platform supports but this site doesn't have yet, and what couldn't be checked, never repeating a sales deck's claims as facts. Use it at the end of an engagement or phase, after a demo, when a client sends follow-up or open questions, or whenever someone asks for handover documentation, a client wrap-up or a short version of the aem-project-management handover guides.
---

# Project outtake

At the end of an engagement the client needs one document they can act on: what they have, what
it means for each of their teams, what's still open, and straight answers to what they asked.
The aem-project-management plugin's handover-author, handover-admin and handover-developer skills
produce three long guides for people taking over the work. This skill produces the short, client-facing version.

It checks every statement against the project itself. After the reference project's demo, the
client received answers saying a Lighthouse budget ran in CI on every branch preview and authors
pulled images from the DAM. On that site, the CI workflow only ran lint, the Lighthouse report on
pull requests blocked nothing, and AEM Assets was configured but no page used it. A handover that
repeats such claims, or misses what is there, fails the first time someone checks.

## What you need

- The project's repository (run from its root): an Edge Delivery Services project with
  `scripts/aem.js`. For other platforms the document structure still applies, but the facts script
  doesn't.
- The client's questions, if they sent any (a document, an email, notes), and the answers
  documents in `project-guides/` from questions answered earlier. Ask for them.
- What was promised (the work plan, SOW or intake plan), to compare against what was delivered, if
  there is one.
- For the configuration facts (content source, production CDN, roles, AEM Assets settings), a DA
  sign-in: `npx -y github:adobe-rnd/da-auth-helper token > /dev/null`. Never print the token. Without
  it those checks come back as "Not checked".
- For a private repository's GitHub facts, a token with read access in `GITHUB_TOKEN` (or
  `GH_TOKEN`, or a signed-in `gh`). A public repository needs none.
- Node 18 or later, and Chrome for the Lighthouse runs (or a `PSI_API_KEY`). pandoc and typst 0.12
  or later for the PDF. The PDF carries the project's brand: `brand` in `.migration/project.json`,
  else `merkle`, our default (the logo, colours and team credit). `none` has no logo and no credit.

Scripts are in this skill's `scripts/` folder; call them by absolute path. Save the handover where
the person says, or in `project-guides/` in the repository. Before it's committed there, check that
`.hlxignore` lists `project-guides/*`: the site serves every committed file `.hlxignore` doesn't
list, the PDF and facts.json included. The starter kit adds the line.

## Workflow

### 1. Gather the facts

```bash
node <skill>/scripts/facts.mjs --out project-guides/handover-facts
```

It writes `facts.md` and `facts.json`, with a status for each check: In place, Not set up, Unknown
or info. It reads:

- **The repository:** project blocks and untouched boilerplate, templates, the content security
  policy, third-party scripts, Universal Editor files, form blocks, CI steps, test scripts,
  branches and tooling. On GitHub: its visibility, the protection on `main`, the checks on recent
  pull requests (AEM Code Sync's Lighthouse report among them) and the CI runs.
- **The live site:** pages live, by section: what the audit log or the search index says is
  published, each checked on live. Modal pages and other fragments aren't pages, and the count
  matches progress-report's. Also live pages missing from the index, fragments in the index or the
  sitemap, and, with `.migration/team.json`, the pages others published first. From each page: the
  templates in use and where the code styles them, pages with no title or no description, the
  blocks in use and any with no code, the files the pages link by host, and where each form posts
  and whether that address accepts the site (one preflight request each; nothing is submitted).
  Then the sitemap, robots, redirects, and the metadata and placeholders sheets.
- **The configuration, with a sign-in:** content source, production CDN, access roles (counted,
  never named), and whether AEM Assets is configured for Document Authoring (the settings; whether
  authors can pick from it isn't checked). The audit log needs the author role or higher; without
  it, pages come from the index alone, and the facts say so.
- **Lab scores:** the home page and the largest section's landing page, on mobile and desktop. It
  uses PageSpeed Insights when `PSI_API_KEY` is set (keyless calls share a quota that's usually
  spent), else Lighthouse with local Chrome. Each is the median of three runs, with the audits that
  held the scores down. They're measured on the production domain when one is known (`--prod`, the
  site configuration, or AGENTS.md's "Production domain:") and serves the site, else on the
  aem.live host; `--psi-host both` measures both.

This takes about five minutes, mostly Lighthouse. `--psi 1` or `--runs 1` make it quicker, and
`--pages /,/plans` picks the pages.

Run it on the day you issue the handover, for the first issue and for every reissue: the
document's date is the day it's issued, and its claims hold on that date. For a reissue, `--no-psi`
keeps it quick; the handover keeps its earlier lab scores, with the date they were measured. If the
site changed after our work ended (pages others published, code others merged), At a glance says
so, and What was delivered doesn't count it.

The facts say where the site came from: the flags, `.migration/project.json`, `fstab.yaml`, or a
guess from the git remote. If they ask "Is this the right site?", because the live content looks
stale against the code or the repository's notes name another site, settle it before writing: ask
the person, or run again with the `--org` and `--site` the warning names.

The code facts describe the branch that's checked out, and the facts report which branch that is
and how far it is from `origin/main`. The live site runs `main`. If the working copy is a feature
branch behind main, don't switch the person's checkout. Clone the repository at `origin/main`
somewhere else and pass `--repo <that folder> --no-psi`; the live-site and Lighthouse facts don't
depend on the branch. On Windows, clone with `git -c core.longpaths=true`, because deep folders
hit the 260-character path limit.

### 2. Read what the project already knows

Read the project's notes for known issues, decisions and the delivered scope. Those are AGENTS.md,
PROJECT-LOG.md (its dated "Decided" lines are the sources for what is out of scope), README,
BACKLOG, a migration checklist and any existing guides in `project-guides/`. Take statuses
from the facts. When a note and a fact disagree, the fact wins: notes go stale. Say so if it
matters.

### 3. Answer the client's questions

The answers go in an appendix at the end of the handover, in the client's wording and order: every
question they sent, those answered earlier in an answers document included, each checked again
today. If the client sent no questions, there's no appendix; don't write questions for them.

For each question, find its topic in `references/client-questions.md`. Each topic says what to
verify, gives an answer pattern, and lists the pitfalls. It keeps "the platform can" (cite the platform
documentation; the docs-search skill can find pages) apart from "your site has" (cite the facts).
Run any extra check a question needs: open the page, read the block's code, call the endpoint. An
answer is at most 200 words of prose, plus one table where a comparison is the answer. Where a main
section covers this site's detail, the answer points there.

### 4. Write the handover

Follow `references/handover-template.md`: its skeleton, status key, dates, length and writing
rules. In short:

- it's client-facing, with no internal or commercial remarks;
- the sections run At a glance, What was delivered, Known issues, Next steps, For authors, For
  site administrators, For developers, References, then the appendix;
- every statement about the site has a status: **In place**, **Not set up**, **Not in scope** or
  **Not checked**;
- each item has one home: statuses in What was delivered, defects in Known issues, work not done
  yet in Next steps; other sections point to it;
- measured numbers say how and when they were measured;
- links go on words, not bare URLs;
- at most 3,000 words before the appendix.

Save it as `<dir>/<client>-handover.md`.

### 5. Render and look at it

```bash
node <skill>/scripts/render-pdf.mjs <dir>/<client>-handover.md --png
```

Before rendering, it prints the length check: the words before the appendix and in each answer,
with a warning for each over the limit. Cut repetition first, then detail, never statuses, and
render again until there's no warning.

It writes the PDF beside the Markdown, which is kept, with a cover and a contents page; add
`--no-contents` to drop the contents page. With `--png` it writes page images to `<name>-pages/`.
Read them, fix any cramped tables or overlong sections, and render again. `--paper a4` switches
from US letter. The renderer prints the brand it used: the project's, unless the handover's front
matter sets `brand:` for this one document.

### 6. Report

Tell the person where the document is and its page count. Give the statuses that will surprise the
client (claims they heard that aren't true of their site yet, issues found while checking), and
what couldn't be checked and what checking it needs.

## Questions before the handover

When the client sends questions mid-project, answer them on their own; the handover comes later.

1. Gather the facts (step 1); keep the Lighthouse runs if they asked about performance.
2. Answer each question as in step 3, in the answers-only document in
   `references/handover-template.md`. Save it where the person says, or as
   `project-guides/<client>-answers-<YYYY-MM-DD>.md`.
3. Render it with `--no-contents --png`, read the pages and the length check, and report as in
   steps 5 and 6.

The handover's appendix collects these answers later, checked again on its date.

## Judgment calls

- **The client's wording.** Keep their questions in their words and order, so they can match
  answers to questions. Product acronyms are the exception: "EDS" becomes "Edge Delivery
  Services", in a quote as everywhere else.
- **Unverifiable is a status, not a gap to fill.** If you couldn't sign in, say "Not checked" and
  name what checking needs.
- **Bad news goes in plainly.** A known issue with its impact and a fix is worth more to the client
  than a clean-looking document.
- **Checks you run yourself stay under the rate limits.** For a list of URLs (links, PDFs, pages
  to confirm on live), use `scripts/check-urls.mjs`: it paces its requests and waits out a 429.
  Anything else you script: at most 4 requests at a time to one host, and on a 429, stop until its
  `x-retry-after` has passed. A burst gets the machine blocked for minutes.
- **Length.** Cut repetition first, then detail; never statuses. Point to the long guides (the
  aem-project-management handover-author, handover-admin and handover-developer skills) for depth.
