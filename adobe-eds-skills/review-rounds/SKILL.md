---
name: review-rounds
description: Turn client review feedback on a site migrated to AEM Edge Delivery Services (Document Authoring) into triaged work and Jira tickets, one round at a time. It reads the client's email, annotated PDFs and screenshots, records each point once in the client's words with its page and block, and merges repeats across reviewers and rounds. Each point is sorted by who fixes it and where (DA content, block code with every page using the block, styles, shared fragments) or why not (same on the current site, ruled out by a recorded decision, a platform limit, a question). Points needing the same change become one ticket in the team's Jira Cloud: drafted for review, filed with --apply, updated rather than duplicated in later rounds, and closed only with evidence from preview or live. Each round ends with a reply to the client. Use it whenever client feedback, UAT or review comments, a punch list or a bug list arrives, or someone asks to file tickets from feedback, even if they only say "the client sent comments".
---

# Review rounds

The client's review of the preview is where a four-week migration slips: comments arrive as an
email with screenshots, half of them repeat or describe how the current site already works, and
the rest scatter into chat threads nobody closes. This skill takes a round of feedback from the
client's words to Jira tickets the team works from, and back to a reply that answers every point.

Claude reads the feedback and makes the calls; the scripts keep the record, read the site, file
the tickets and check the fixes.

## What you need

- Node 18 or later. No packages to install.
- For Jira: an API token for the team's Jira Cloud, in `~/.jira/credentials.json` as
  `{ "email": "...", "token": "..." }`, or in `JIRA_EMAIL` and `JIRA_API_TOKEN`. A token with scopes
  needs `read:jira-work`, `write:jira-work` and `read:jira-user`. Never paste a token into the chat;
  the scripts never print one. A plan can be made without it (`--offline`).
- The project's site in `.migration/project.json` (the starter kit writes it), to read pages.
  With legacy-redirects' config, a legacy URL in a comment maps to our page.
- Run the scripts from the project's root, by absolute path (`<skill>/scripts/...`).

## Set up once per project

```bash
node <skill>/scripts/setup.mjs --site https://<team>.atlassian.net --project WEB \
  [--type Task] [--code-type Bug] [--label client-review] [--epic WEB-12]
```

It checks the sign-in (a token with scopes goes through Atlassian's gateway; setup finds which),
the project and its issue types, and the fields Jira requires that the tickets don't fill. Give
those a value in `.migration/jira.json`'s `"fields"` (see `references/jira.md`). It writes
`.migration/jira.json` (no secrets), adds `review-rounds/` to `.hlxignore` and
`review-rounds/*/inputs/` to `.gitignore`. Commit both. The settings' `namespace` (the site's name
unless `--namespace` says otherwise) goes in every fix's label; when several repositories file into
one Jira project, each needs its own. `--force` writes the settings again and keeps what isn't
passed, the namespace above all.

## Each round

### 1. Start it

```bash
node <skill>/scripts/round.mjs --new --from "email of Dec 2" --received 2026-12-02
```

Put what the client sent in `review-rounds/round-NN/inputs/`: the email (saved as text, or pasted
into a `.md`), the PDFs and the screenshots. That folder stays out of git.

### 2. Read the feedback and write the items

Read every input: the email, each PDF's annotations and the screenshots' markings. Write one entry
per point in `review-rounds/round-NN/items.json` (format in `references/rounds.md`):

- **One point per item.** Split a paragraph that raises three things into three items.
- **`quote`: the client's words, as they wrote them.** A point made only by a mark on a
  screenshot gets a short description in the client's terms ("circled: the logo, too small").
  Never improve or merge their wording; it's what the reply answers.
- **`page`**: the URL or path they name, as given. **`width`**, when they say the device or size.
  **`screenshot`**: its file in `inputs/`. **`source`**: where it was ("email, third bullet", "PDF
  p. 2, note 4").
- **`target`**: a text on the page the point is about (a heading, a button's label), so the
  script can find the block.

Don't triage yet.

### 3. Annotate them

```bash
node <skill>/scripts/items.mjs
```

It numbers the items (`R<round>-<nn>`), turns each page into our path, marks a point made twice
(`duplicateOf`) or raised in an earlier round (`seenIn`, with that item's fix), and reads each page
on preview to list its blocks and find where each `target` is. Read `items.md`, and fix what its
last section lists.

### 4. Triage

Give each item a `class` (`references/triage.md` says how to decide, and what evidence each needs):

| Class | Means | Ticket |
|:--|:--|:--|
| `content` | the page's content in DA | yes |
| `block` | a block's code or CSS, on every page that uses it | yes |
| `styles` | site-wide styles: fonts, colours, spacing | yes |
| `fragment` | a shared document: nav, footer, the metadata sheet | yes |
| `as-is` | the current site does the same (measured, not assumed) | no |
| `out-of-scope` | a recorded decision rules it out | no |
| `platform` | the platform can't do it as asked | no |
| `question` | we need the client to say more | no |
| `not-reproduced` | we can't see it on preview at that size | no |

Look before deciding: open the page on preview at the client's width. For `as-is`, measure the
current site with the `source-parity` skill and put the report in `evidence`. For `out-of-scope`,
quote the PROJECT-LOG "Decided:" line in `decided`. Every item without a ticket gets `answer`, the
line the client will read.

Then group the ticket items into fixes in `fixes.json`: items that need the same change share one
fix (one block's problem reported on five pages is one fix). Each fix has an `id` (`F<round>-<nn>`),
`class`, `title` (the ticket's summary), `change` (what to do), `block` for a block fix, and a
`check`: `{ "type": "text", "page", "contains" | "absent" }` when a text proves it, else
`{ "type": "look", "page", "width", "what" }`. An item that repeats an earlier round's point goes
on that fix (`"fix": "F2-03"`), not a new one.

### 5. Plan the tickets, then file them

```bash
node <skill>/scripts/tickets.mjs            # the plan: plan.md and plan.json
node <skill>/scripts/tickets.mjs --apply    # file it, once the person has read the plan
```

The plan shows each ticket to create or update: issue type, summary, labels, the description with
the client's words, the pages that use the block (from the live query index), and the screenshots
to attach. Go through it with the person, then `--apply`. It records each ticket in
`.migration/review-log.json` and writes the plan again with the tickets' keys; commit both. A run
again, or a later round, updates the fix's ticket with only what it lacks (a comment with the new
points, the round's label, the round's screenshots) and never files it twice, also after a run that
stopped part-way. A closed ticket the client raises again is reopened first (the settings'
`reopen` transition, else the first back to To Do); the plan says which.

If the triage is incomplete, the plan stops and lists what to fix. If Jira requires a field the
tickets don't fill, `--apply` refuses until `.migration/jira.json` gives it.

### 6. Reply to the client

```bash
node <skill>/scripts/reply.mjs
node <skill>/scripts/render-pdf.mjs review-rounds/round-NN/reply.md
```

`reply.md` answers every point, numbered as the client sent them, and lists what we need from
them. Edit the wording, put the client's name in the title, then render it; the person sends it.
It names tickets only if the client can open them (`clientSeesJira`).

### 7. Check a fix before calling it fixed

```bash
node <skill>/scripts/verify.mjs
```

For every fix whose ticket the team has closed, a text check reads the page on preview (`--host
live` after publishing). A look needs a person: capture the page with source-parity's
`capture.mjs` or `interact.mjs` at the width, look, then pass
`--result F1-02=pass --evidence F1-02=<screenshot>`. With `--apply` it comments the evidence on
each ticket and reopens the closed ones that failed. Run `reply.mjs` again: verified points read
"Fixed", with a link to check. A point the client raises again after its fix passed isn't fixed by
that check: the fix is checked again once its ticket is closed.

### 8. Keep the project's record

Add a PROJECT-LOG "Found:" line for a defect that matters beyond the round, and a "Waiting on:"
line for each question to the client. Each round's `summary.json` holds its counts.

## Rules

- The client's words are the record: quote them, don't paraphrase them.
- One ticket per fix. No ticket for `as-is`, `out-of-scope`, `platform`, `question` or
  `not-reproduced`: those are answered in the reply.
- Nothing is written to Jira without `--apply`, after the person has read the plan.
- A change to a shared fragment goes out through `safe-publish`.
- Don't tell the client a point is fixed until `verify.mjs` passed it.

## What this skill doesn't do

It doesn't change content or code, publish, or send the reply. It reads feedback from emails,
PDFs and screenshots, not from tickets the client files in Jira. It works with Jira Cloud, not
Data Center. The progress report doesn't read the rounds yet.

## More detail

- `references/rounds.md`: the files of a round and the record, field by field.
- `references/triage.md`: how to decide each class, the evidence each needs, and how to group fixes.
- `references/jira.md`: the token, the settings, what a ticket holds, how it's kept from
  duplicating, and what Jira's errors mean.
