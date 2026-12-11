---
name: import-lint
description: Check pages imported into Document Authoring (da.live) before they're previewed, on an AEM Edge Delivery Services migration. It finds the images preview would turn into about:error, images and files still on the legacy site, links to our own pages written as full URLs or the legacy way, linked pages that aren't in DA, blocks with no code and images without alt text, and writes one report grouped by fix with a DA edit link for each page (Markdown and PDF). Read-only. Use it after every Experience Modernization Agent (EMA) or page-import batch, before previewing or publishing imported pages, and whenever someone asks to check, lint or QA an import, find broken links or images in DA, or why images show about:error, even if they only say "check the batch".
---

# Import lint

The Experience Modernization Agent's critique compares how each migrated template looks with the
source. It leaves links, images and whether authors can work with the pages to the team, and links
to pages it didn't migrate still point at the source site. This skill checks the imported documents
in Document Authoring before anyone previews them: what will break at preview, what still depends on
the legacy site, which links to fix, which linked pages aren't migrated, and which blocks have no
code. It reads; it never changes, previews or publishes anything. The report is grouped by fix, so
one broken image used on forty pages is one line.

Run it on each EMA or page-import batch as it lands, and on the whole site before a publishing run
or cutover.

## What you need

- The project's repository as the current folder. `.migration/project.json` (or `fstab.yaml`) names
  the DA site; `.migration/redirects.config.json` (legacy-redirects) names the legacy origins, the
  renamed URLs and the redirects sheet (`/redirects.json` in DA by default); `blocks/` on
  origin/main is the code. Without the config, links to the legacy site count as external; without a
  repository, block code isn't checked.
- A Document Authoring sign-in: `npx -y github:adobe-rnd/da-auth-helper token > /dev/null`, a
  browser login cached for about a day and shared with the other skills. Don't sign out first: that
  signs every DA tool out.
- Node 18 or later. For the PDF, pandoc and typst 0.12 or later (the machine check reports them);
  without them the Markdown report is complete on its own.

## Workflow

### 1. Pick the scope

- **A batch:** `--path <folder>` (repeatable) for the folders the batch went into, or
  `--pages <file or list>` with the batch's pages. Our paths, DA document paths and legacy URLs all
  work; the redirects config maps legacy URLs to our pages.
- **The whole site:** no scope flag.
- **Before upload:** `--from <folder>` reads import HTML from a local folder instead of DA. Adobe's
  page-import saves each page as `<path>.plain.html` under the project, so for its output run
  `--from .` from the project's root, with `--path` for the batch; any other folder of `.html`
  documents works too. Images aren't fetched then, and pages outside the folder count as not in DA
  unless you're signed in. The folder's own `redirects.json`, if it has one, stands in for DA's
  sheet.

`--exclude <folder>` (repeatable) leaves a folder out of any scope, such as authoring guides; links
to its pages still count as links to pages that exist. `drafts/`, the block library's folder and
folders that start with "." are skipped unless the scope asks for them. Write paths without a
leading slash: Git Bash rewrites `/products` into a Windows path.

### 2. Run it

```bash
node <skill>/scripts/check.mjs --path products --path solutions
```

It lists the site in DA, reads the redirects sheet and each document in scope, and fetches each
image once the way preview would: an answer within 5 s, with image bytes, an SVG under 40 KB. A
link to a page that isn't in DA but whose path has a row in the sheet already redirects: it isn't
listed, only counted in the summary. It writes
`~/.import-lint/<org>-<site>/<time>/report.md` and its PDF (`--out <file.md>` to choose). A batch
takes under a minute; a 500-page site takes several. If Document Authoring fails to answer, it stops
and writes nothing: run it again, or narrow the scope.

### 3. Read the report and hand out the fixes

| Section | Who | What to do |
|:--|:--|:--|
| Images that break at preview | authors, in DA | replace or re-upload the image before previewing: preview turns these into about:error |
| Images and files still on the legacy site | authors | upload them to DA and change the URL before the legacy site goes |
| Links written as full URLs | authors, in DA | change to the path shown |
| Links written the legacy way | authors, in DA | change to the path shown: Edge Delivery Services matches paths exactly |
| Linked pages that aren't in DA | the delivery lead | decide: migrate the page, or let legacy-redirects send the link to the legacy page once published |
| Linked files that aren't in DA | authors | upload the file, or change the link |
| Blocks without code | developers | build the block, or authors switch the page to one that exists |
| Images without alt text | authors, in DA | add alt text, or an empty one for decorative images |

### 4. After the fixes

Run it again on the same scope. Then preview with safe-publish, and after publishing, run
legacy-redirects for the links to pages that aren't migrated.

### 5. Report

Tell the person the scope and how many documents were checked; for each section, the count, who
fixes it and what they do (the table above); the entries on the most pages; the not-in-DA targets
that need a decision; and where the report and PDF are. Fix nothing in DA from this skill unless
asked.

## Judgment calls

- **Not migrated isn't broken.** A link to a legacy page outside the scope still works through
  legacy-redirects; the question is whether the page belongs in scope. A target linked from many
  pages is worth raising. One with a row in the redirects sheet isn't listed at all, but only an
  exact row counts: delivery matches paths exactly, so a row for `/x` doesn't cover `/x.html`.
- **Mangled file links.** A target like `/docs/brochure-pdf` is a file link the import renamed as a
  page. Check the legacy page for the original file.
- **Slow or failing images.** The check runs from your network and preview from Adobe's. Open a
  failing image in a browser before blaming the image.
- **Block code is origin/main's.** A block on an unmerged branch shows as without code until it's
  merged.
- **Out of scope here:** external links (Adobe's link-rot-scanner, after publishing), alt text
  quality (image-seo, the kit's axe check), rendered pages (the kit's smoke check) and SEO parity
  (source-parity).
