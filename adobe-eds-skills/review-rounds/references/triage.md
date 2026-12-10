# Triage: what each point is, and who fixes it

## Contents

1. The order to decide in
2. The classes
3. Grouping items into fixes
4. Cases that come up

## 1. The order to decide in

For each item, in this order:

1. **Can we see it?** Open the page on preview at the client's width (a phone at 390, a tablet at
   768, else 1280), with the screenshot beside it. If the point can't be seen, it's
   `not-reproduced`, unless the item is unclear, which makes it a `question`.
2. **Does the current site do the same?** Open the legacy page at the same width. If it looks the
   same, measure it with the source-parity skill (`sweep.mjs` for the page, `probe.mjs` for the
   element) before calling it `as-is`: a migration copies the current site, so matching it is the
   brief, unless the client now wants it changed (then it's a change request: see 4).
3. **Is it in scope?** Look for a PROJECT-LOG "Decided:" line that rules it out (copy changes after
   launch, a feature for a later phase). With one, it's `out-of-scope`; quote the line in `decided`.
   Without one, don't decide scope alone: make it a `question` for the person to raise, and say so.
4. **Can the platform do it?** If not as asked (a page-specific script, server logic), it's
   `platform`. Say what we can do instead in `answer`.
5. **Where does the fix go?** One of the ticket classes below.

## 2. The classes

| Class | The fix | Who | The client reads |
|:--|:--|:--|:--|
| `content` | the page's document in DA: text, images, links, the page's metadata | an author, ours or theirs | "We'll fix this." Then "Fixed." |
| `block` | a block's JavaScript or CSS; every page that uses it changes | a developer | the same |
| `styles` | site-wide styles: fonts, colours, spacing, breakpoints | a developer | the same |
| `fragment` | a document every page loads: nav, footer, the metadata or placeholders sheet | an author, published through safe-publish | the same |
| `as-is` | none | | `answer`: the current site does the same, measured at which width |
| `out-of-scope` | none | | `answer`: why, and the decision with its date |
| `platform` | none | | `answer`: what the platform can't do, and what we can do instead |
| `question` | none, yet | | `answer`: the question, with what we need (page, device, a screenshot) |
| `not-reproduced` | none, yet | | `answer`: what we checked, and what would help us see it |

Telling the ticket classes apart:

- **content or block?** If the same problem shows on every page that uses the block, it's the
  block. If it's this page's text, image or link, it's content. A block that looks wrong because of
  how one page's content is structured (a missing row, an image of the wrong shape) is content.
- **block or styles?** If it changes one block's look, block. If it's a token every block uses
  (body font, heading sizes, the brand colour), styles.
- **fragment:** the nav and footer, anything in the bulk metadata sheet, and placeholders. A fix
  there reaches every page at once, so it goes out through the safe-publish skill.

## 3. Grouping items into fixes

- Items that need the same change share one fix, and so one ticket: the same block's problem
  reported on five pages, or two reviewers on the same point.
- A content fix covers one page (one DA document) per round. Several points on the same page can
  share it when one author edits them together.
- A point raised again in a later round goes on the earlier fix (`"fix": "F2-03"`). items.mjs marks
  it `seenIn`. tickets.mjs then comments on the existing ticket.
- `duplicateOf` within a round: give the repeat the same class and fix as the first.
- Keep a fix to one change someone can do and check. "Fix the hero" is two fixes if it's the crop
  on phones and the heading size on desktop.

## 4. Cases that come up

- **"It should look like the old site"** where ours differs: a ticket class, with the source-parity
  measurement in the fix's `change` (the source's value and breakpoint).
- **"Can it look like X instead?"** where ours matches the current site: a change request. It's
  in scope only if a decision says so. Otherwise it's a `question` for the person, who decides
  with the client. The reply says it's being considered, not that it's coming.
- **A screenshot without a page:** find the page from what's on it. If you can't, make it a
  `question`.
- **"Everywhere":** check a few page types. If it's true across them, it's `styles` or `fragment`.
- **Words like "urgent", "blocker" or "before launch":** set the fix's `priority` (Highest, High),
  and keep the client's word in the quote.
- **A point that's really several:** split it into items in step 2, not here.
- **Pages the client can't reach:** if the client sent a preview URL we haven't shared or that
  404s, say so in `answer` (a `question`), with the right link.
