---
name: import-lint
description: Authenticate to Document Authoring (da.live), select an accessible project, and audit imported pages for missing DA page links, missing block implementations, absolute URLs, unloadable images, and missing image alt text. Use after importing pages to check their health, find broken links or images, or review block markup before publishing.
---

# Import lint

This skill checks imported DA content without changing it. It needs Node 18 or later, a
Document Authoring sign-in, pandoc and typst 0.12 or later to generate the PDF report.

## 1. Sign in

Run the DA sign-in helper. It opens Adobe IMS in the browser when no valid cached token exists.
The helper caches the token in `~/.aem/da-token.json`; discard its stdout so the token is never
shown or copied:

```bash
npx -y github:adobe-rnd/da-auth-helper token > /dev/null
```

Never print, log, paste, or save the token in the project. If sign-in fails, stop and report the
error rather than asking the user to paste a token.

## 2. Choose a project

List the organizations and DA sites available to the signed-in account:

```bash
node <skill>/scripts/projects.mjs
```

Show the returned project list and ask the user which `org/site` to check. Do not select one
implicitly when several are available. The list operation validates the token with DA; if it gets
a 401 or 403, ask the user to sign in again or confirm their access.

## 3. Run the audit

Use the exact `org` and `site` the user chose:

```bash
node <skill>/scripts/check.mjs --org <org> --site <site>
```

The audit reads the DA tree and HTML sources, then checks:

- Internal page links against the equivalent DA `.html` document, including DA content URLs and
  legacy origins listed in `.migration/redirects.config.json`.
- Block markup against block folders in the current project's `blocks/` directory, when present.
- Absolute HTTP(S) URLs in links and image sources, for review.
- Image URL responses and missing image `alt` text.

It follows DA list pagination, stays below the DA admin API request limit, and stops on request
failures rather than treating them as passing checks. It does not upload, preview, publish, or
edit documents. It writes both `report.md` and `report.pdf` under `~/.import-lint/<org>-<site>/`;
use `--out <report.md>` to choose another path.
If pandoc or typst is unavailable, the command reports the PDF error and keeps the Markdown report.

The PDF groups findings by page, includes a clickable Document Authoring edit link for each affected
page, quotes the broken URL or block name, and recommends an author/developer action. Summarize
which pages need attention and where to find the PDF. Absolute URLs are warnings, not automatically
broken links; confirm whether each is intentional before changing it.
