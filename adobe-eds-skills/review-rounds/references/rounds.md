# The files of a review round

## Contents

1. The folder
2. items.json
3. fixes.json
4. The record: .migration/review-log.json
5. What the scripts write

## 1. The folder

```text
review-rounds/
  round-01/
    inputs/          the client's email, PDFs and screenshots (in .gitignore)
    items.json       one entry per point the client made (Claude writes it; items.mjs annotates it)
    fixes.json       the changes that answer them (Claude writes it)
    items.md         items.mjs: a table of the items, and the blocks on each page
    plan.md, plan.json    tickets.mjs: the tickets to create or update; after --apply, what was filed
    reply.md, reply.pdf   reply.mjs and render-pdf.mjs: the answer to the client
    summary.json     reply.mjs: the round's counts
  verify-2026-12-09.md   verify.mjs: the fixes checked that day, and what --apply did in Jira
  verify-2026-12-09-2.md a later run that day, once a report records changes in Jira
.migration/review-log.json   every round's items and fixes, and each fix's ticket
.migration/jira.json         the Jira settings (setup.mjs)
```

Commit everything but `inputs/`. `review-rounds/` is in `.hlxignore`, so Edge Delivery Services
doesn't serve it.

## 2. items.json

```json
{
  "round": 2,
  "received": "2026-12-02",
  "from": "email of Dec 2",
  "items": [
    {
      "quote": "The hero image is cut off on my phone",
      "page": "https://main--www--acme.aem.page/about-us",
      "width": 390,
      "screenshot": "inputs/about-phone.png",
      "source": "email, second bullet",
      "target": "Our story",

      "id": "R2-01", "path": "/about-us", "key": "3f9c0a7d12", "pageStatus": 200,
      "located": { "block": "hero", "section": 1 },

      "class": "block", "fix": "F2-01",
      "note": "Reproduced at 390: the subject's head is cropped. Same block on /careers."
    }
  ]
}
```

What Claude writes from the feedback:

| Field | |
|:--|:--|
| `quote` | the client's words, as written. For a mark on a screenshot with no words: a short description in their terms ("circled: the logo, too small"). Required. |
| `page` | the URL or path they gave: preview, live, the production domain or the legacy site. Leave it out for a point about the whole site. |
| `width` | the size or device they mention, in pixels (a phone: 390; a tablet: 768) |
| `screenshot` | the file in `inputs/`, relative to the round's folder; attached to the ticket as `round-NN-<file>` |
| `source` | where the point is in the inputs |
| `target` | a text on the page the point is about, so items.mjs can find the block |
| `block` | the block, when the point names one and no text finds it (an image-only block); items.mjs checks it's on the page |
| `reporter` | who raised it, if the round has several reviewers |

What items.mjs adds: `id` (`R<round>-<nn>`, kept on later runs), `path` (our path; a legacy URL
goes through legacy-redirects' config), `key` (the page and the words: the same point gets the
same key), `duplicateOf` (an earlier item of this round with the same key), `seenIn` (an earlier
round's item with the same key, and its fix), `pageStatus`, and `located` (where `target` is).

What Claude adds in the triage: `class`, `fix` (ticket classes), `answer` (every other class: the
line the client reads), `decided` (out of scope: the PROJECT-LOG "Decided:" line), `evidence` (as
is: the source-parity report or what was compared), and `note` (the reasoning, for the team; the
client doesn't see it).

## 3. fixes.json

```json
{
  "fixes": [
    {
      "id": "F2-01",
      "class": "block",
      "block": "hero",
      "title": "Hero image crops the subject on phones",
      "change": "Keep the focal point in view below 600px: object-position from the image's focal point, not center.",
      "pages": [],
      "check": { "type": "look", "page": "/about-us", "width": 390, "what": "the whole subject is in view" },
      "priority": "High"
    }
  ]
}
```

| Field | |
|:--|:--|
| `id` | `F<round>-<nn>`, unique. An earlier round's fix isn't listed again: its new items just point at it. |
| `class` | `content`, `block`, `styles` or `fragment` |
| `title` | the ticket's summary, after the settings' `summaryPrefix` |
| `change` | what to do, specifically enough for whoever picks the ticket up |
| `block` | a block fix's block; tickets.mjs lists every published page that uses it |
| `pages` | other paths the change affects, when that isn't a block |
| `check` | how verify.mjs proves it: `{ "type": "text", "page", "contains" }` or `"absent"`, read from the page's content; else `{ "type": "look", "page", "width", "what" }`, which a person does |

## 4. The record: .migration/review-log.json

tickets.mjs `--apply` writes it, and verify.mjs `--apply` adds each check:

```json
{
  "items": {
    "R2-01": { "round": 2, "key": "3f9c0a7d12", "class": "block", "fix": "F2-01", "path": "/about-us", "quote": "The hero image is cut off on my phone", "ticket": "WEB-141" }
  },
  "fixes": {
    "F2-01": {
      "ticket": "WEB-141", "round": 2, "rounds": [2, 3], "class": "block", "title": "...", "block": "hero",
      "check": { "type": "look", "page": "/about-us", "width": 390 },
      "items": ["R2-01", "R2-04", "R3-02"],
      "verified": { "at": "2026-12-09T15:02:00Z", "result": "pass", "how": "a person checked it", "evidence": "parity/about-us/ours-390-fold.png", "items": ["R2-01", "R2-04"] }
    }
  }
}
```

It's how a later round adds to a ticket instead of filing a new one, and how the reply knows a
point is fixed. Commit it with the round. `verified.items` are the items the check covered: here
R3-02 came after it, so the reply doesn't call R3-02 fixed, and verify.mjs checks F2-01 again once
its ticket is closed.

## 5. What the scripts write

- **plan.json**: per fix, the action (`create`, `update` or `none`), the ticket, the fields a new
  ticket gets, the comment an update adds, the transition that reopens a closed ticket the client
  raised again (`reopen`), the attachments, and the pages that use the block.
  `--apply` writes it and plan.md again, with `applied` and the new tickets' keys.
- **summary.json**: the round, when it came and from where, the items by class, the fixes and how
  many have a ticket, how many are fixed and open, and the items waiting on the client. The
  progress report doesn't read it yet.
