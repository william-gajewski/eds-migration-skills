# Handover template

One document for the client's whole team: the product owner, the authors and publishing lead, the
site administrators and the developers. It's walked through in a meeting, then read by each team.
The first four sections are what the meeting goes through: what they have, what's wrong with it,
and what's still needed. Then comes a short section for each team, and last, in an appendix, the
answers to the client's own questions. The aem-project-management handover-author, -admin and
-developer guides run to dozens of pages each. This one is the short, client-facing version, with
links to the long guides when the project has them.

## Length

- **At most 3,000 words before the appendix**, about seven pages after the cover. There's no
  minimum: a small project gets a short handover.
- **Each answer in the appendix: at most 200 words of prose**, plus one table where a comparison is
  the answer, plus its status lines.
- `render-pdf.mjs` prints both counts and a warning for anything over. Cut repetition first, then
  detail, never statuses.

Use tables for anything with more than three items.

## Writing rules

- **Client-facing.** No internal commentary, commercial figures, blame, or remarks about people.
  Write "we" for the delivery team and "you" for the client.
- **Every statement about their site has a status**, from the facts or a check you ran:

  | Status | Use when |
  |:--------------------|:-------------------------------------------------------|
  | **In place** | seen: in the repository, on the live site, in the configuration, or measured |
  | **Not set up** | the platform supports it, but it isn't configured or built on this site |
  | **Not in scope** | agreed out of scope, with a source (plan, SOW, decision) |
  | **Not checked** | couldn't be verified; say what checking needs (access, a sign-in) |

  Never upgrade a status because a deck or a brief says so.
- **Each item has one home.** Statuses are in What was delivered, and in the status lines of the
  answers to the client's questions. A defect or limitation of what was delivered is in Known
  issues. Work that isn't done yet is in Next steps. Other sections point to the home ("see Next
  steps 2") rather than repeat it.
- **Platform and site stay apart.** "The platform can" needs a platform documentation link. "Your
  site has" needs a fact. Write both when they differ.
- **Links go on words:** `[the go-live checklist](https://www.aem.live/docs/go-live-checklist)`,
  which the PDF underlines. Bare URLs appear only in At a glance's table and in References, which
  lists every link the document uses.
- **Measured numbers carry their method:** tool, date, device, runs, host. Explain what a number
  doesn't mean. For example, a low SEO score on an `aem.live` host is that host's `noindex`.
- **Names:** "AEM Edge Delivery Services" (or "Edge Delivery Services"), never the acronym, and
  "Document Authoring (da.live)". Use product names as the current platform documentation does.
  That goes for a quoted client question too: quote it as they wrote it, with "EDS" written out.
- **Known issues are useful, not embarrassing.** State each with its impact and a recommendation.
- **PDF tables:** pipe tables with left-aligned `:---` separators. The number of dashes sets each
  column's width. Give every table a real header row: the PDF template bolds the first row.

## Dates

- The front matter's `date` is the day the handover is issued. Gather the facts that day, for the
  first issue and for every reissue (SKILL.md, step 1), so the document's claims hold on its date.
- At a glance says what the checks cover: "All checks were made on <the date> against the live
  site and the `main` branch." Lab scores can come from an earlier run; their method line gives
  the date they were measured.
- If the site changed after our work ended (pages or code from others), At a glance says what
  changed since, and What was delivered still counts only what we delivered. The facts list the
  pages others published first, when `.migration/team.json` says who's on our team.

## Skeleton

```markdown
---
title: "<Client> on AEM Edge Delivery Services"
subtitle: "Handover"
date: "<Month D, YYYY: the day it's issued>"
---

# At a glance

<Three or four sentences: what was built, how much of it is live, what the team can do with it
now, and the most important next step.>

| Item | Where |
|:------------------|:----------------------------------------------------------|
| Live site | <URL> (<N> pages published) |
| Preview | <URL> |
| Authoring | Document Authoring: <da.live URL> |
| Code | <repository>, branch `main` |
| Production domain | <domain, or "Not set up yet: the aem.live host serves the site"> |

Status key: **In place** (seen on the site), **Not set up** (the platform supports it; this site
doesn't have it yet), **Not in scope** (agreed out), **Not checked** (couldn't be verified). All
checks were made on <the issue date> against the live site and the `main` branch.

# What was delivered

| Area | Status | Notes |
|:---------------------|:--------------|:-----------------------------------------------|
| Pages | In place | <N> published; largest sections ... |
| Templates and blocks | In place | <n> templates; <n> project blocks |
| Header and footer | ... | ... |
| <each feature in scope: search, forms, regional content, lists> | ... | ... |
| Redirects for pages not migrated | ... | ... |
| Analytics and consent | ... | ... |
| Accessibility | ... | <measured scores; the checks that exist> |
| Performance | ... | <median lab scores: see Lab scores> |
| Testing and CI | ... | <what the CI workflows run, what apps report on pull requests, what a merge requires> |

## Lab scores

<One line with the method (tool and version, date, settings, host, median of how many runs), the
table (page, device, performance, accessibility, best practices, SEO, LCP, CLS), then what the
numbers don't mean (the noindex behind an aem.live host's SEO score) and what held them down.>

# Known issues and limitations

| Issue | Impact | Recommendation |
|:---------------------------|:---------------------------|:---------------------------|

# Next steps

## Before go-live

1. **<What>** (<who: your team, the delivery team, the platform vendor>): <one to three sentences
   on what it takes on this site>.

## After go-live

1. **<What>** (<who>): <...>.

# For authors

- **Where you work:** <links>; access comes from <role or person>.
- **Publishing:** saving changes nothing on the site. Preview, check, then publish; fragments and
  sheets publish separately. Before publishing a shared document (<home, nav, footer, metadata>),
  compare its preview with live.
- **<Each feature or rule of this site's own>:** <one line each, such as regional content or a sheet
  authors edit>.
- **Redirects** (when the site has a redirects sheet): ask for a redirect before retiring or moving
  a page; and when a new page takes the path of a redirect row, ask for the sheet to be regenerated
  and published with it, since a redirect wins over a page at the same path.
- **Who changes what:** authors <...>; developers <...>.
- **The basics:** <the project's author guide, or the platform's authoring documentation>.

# For site administrators

- **Access:** roles and how to add a person; who holds which role (counts, not names).
- **Publishing operations:** bulk preview and publish, unpublish, cache, and the redirects routine.
- **Configuration:** where it lives (site configuration, Document Authoring config), and who can
  change it.

# For developers

- **Repository and local work:** clone, `npm install`, `aem up` at http://localhost:3000.
- **Structure:** blocks, templates, scripts, styles; the conventions that matter (CSS scoping,
  where third-party scripts go).
- **Branches and releases:** branch previews, merge to `main` is the release, rollback by revert.
- **CI and tests:** <what runs on push; what exists but doesn't run in CI>.
- **Tooling:** <tools/ folders and when they're used>.
- **Further reading:** <the project's developer guide or AGENTS.md, if present>.

# References

- <Every documentation link used in the document, the go-live checklist among them>
- <The project's own guides, if any>

# Appendix: Your questions

<Only when the client sent questions. One sentence on how to read the answers: each says what the
platform can do, then what your site has today, with each status in bold.>

## <The question's topic, in the client's words>

*<The question, as the client wrote it, with product acronyms written out>*

<The answer, at most 200 words, with a documentation link on the words of each platform statement.
One table if a comparison is the answer. Where a main section covers this site's detail (Lab
scores, For authors, Next steps), point to it instead of repeating it.>

**On your site today:** <item>: **<Status>**; <item>: **<Status>**, <evidence in a few words>.

**To go further:** <only when a status isn't In place: the next step that covers it ("Next steps
3"), or, when none does, what it would take, in one sentence>.
```

## The answers-only document

When the client sends questions before the handover, answer them on their own (SKILL.md,
"Questions before the handover"). Same writing rules, same limits per answer, no contents page:

```markdown
---
title: "<Client>: answers to your questions"
subtitle: "<Where they came from: the working session of <date>, or an email of <date>>"
date: "<Month D, YYYY: the day it's issued>"
---

<Two or three sentences: which questions these are, that each answer says what the platform can do
and then what your site has today, and when the checks were made. Then the status key.>

# Your questions

## <The question's topic, in the client's words>

*<The question, as the client wrote it, with product acronyms written out>*

<The answer, at most 200 words, as in the handover's appendix; the lab scores table goes in the
performance answer here, since there's no What was delivered.>

**On your site today:** <item>: **<Status>**; ...

**To go further:** <what it would take, in one sentence, when a status isn't In place>.
```

## Notes on the sections

- **What was delivered:** cover each area the plan or SOW promised (ask for it, or use the intake
  plan), plus the ones every site needs: redirects, analytics, accessibility, performance, CI.
  Something promised but not built is "Not set up", with the reason in the notes. The lab scores
  and their method go here, in Lab scores, whether or not the client asked about performance.
- **Known issues:** defects and limitations of what was delivered, from the facts (CI gaps, layout
  shift or contrast audits, missing scripts), the project's notes (AGENTS.md, PROJECT-LOG.md,
  BACKLOG.md, issue trackers), and what you saw while checking. Each needs an impact and a
  recommendation. Something not built yet, such as a production domain, consent and tags, or the
  cutover, is a next step, not a known issue.
- **Next steps:** at most eight, ordered by what unblocks the most, each saying who would do it.
  While the site isn't on its production domain, group them: "Before go-live" first, then "After
  go-live"; once it is, one list. The go-live steps carry this site's detail: the production
  domain and CDN, where the redirects and the old site's files point after the switch, the sitemap
  and robots on the production host, consent before tags. The cutover step names the platform's
  go-live checklist, with a link on its name, and References lists it; it gets no step or bullet of
  its own. It covers the generic steps this list doesn't, such as
  the CDN's HTTPS redirect, push invalidation, telling the platform vendor's on-call team the
  go-live date, and the checks after launch (checked 2026-12-15). A next step can point to a known
  issue ("fix the issues above") but doesn't repeat it.
- **Authors, administrators, developers:** a page or less each, in bullets. For authors, only what
  an author on this site needs and can't get from the platform documentation: where they work and
  how they get access, the publishing rules, this site's own features and rules, the redirect rules
  when the site has a redirects sheet, and who changes what. The basics of Document Authoring come from the long guides (the aem-project-management
  handover-author, handover-admin and handover-developer skills) or the platform documentation:
  link them, or offer to generate them.
- **Appendix: Your questions:** only when the client sent questions. Every question they sent, in
  this round and earlier (the answers documents in `project-guides/`), in their wording and
  order, with each answer checked again on the handover's date. No questions, no appendix: don't
  write questions for them.
