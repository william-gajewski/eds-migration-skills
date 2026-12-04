---
name: import-lint
description: Authenticate to Document Authoring (da.live), select an accessible project, and audit imported pages for missing DA page links, missing block implementations, absolute URLs, unloadable images, and missing image alt text. Use after importing pages to check their health, find broken links or images, or review block markup before publishing.
---

# Import lint

This skill checks imported DA content without changing it. It needs Node 18 or later, a
Document Authoring sign-in, pandoc and typst 0.12 or later to generate the PDF report.

## 1. Sign in

Every invocation requires a fresh sign-in. First clear the auth helper's cached token so this run
cannot silently reuse a previous login:

```bash
npx -y github:adobe-rnd/da-auth-helper logout
```

Then start the sign-in flow at [https://da.live/#](https://da.live/#) and ask the user to sign in
there. Wait for confirmation before continuing; do not direct the user to an Adobe login URL as the
starting point.

After confirmation, generate the API token with the helper. It opens Adobe IMS sign-in for its
underlying OAuth token flow; explain this if the user sees it. Discard stdout so the token is never
shown or copied:

```bash
npx -y github:adobe-rnd/da-auth-helper token > /dev/null
```

Never print, log, paste, or save the token in the project. If sign-in fails, stop and report the
error rather than asking the user to paste a token.

## 2. Choose a project

On every invocation, list the organizations and DA sites available to the newly signed-in account:

```bash
node <skill>/scripts/projects.mjs
```

Show the returned project list and ask the user which `org/site` to check, even if they selected a
project in an earlier run. Never reuse a previous selection or choose implicitly. The list operation
validates the token with DA. If it gets a 401, stop and ask the user to sign in again. If it gets a
403, report that project listing failed and ask the user to provide the exact `org/site` they can
access. Do not start an audit until the user chooses a site for this run.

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
edit documents. It writes `report.md`, `report.csv`, `report-detailed.csv`, and optionally `report.pdf`
under `~/.import-lint/<org>-<site>/`; use `--out <report.md>` to choose another path.
If pandoc or typst is unavailable, the command reports the PDF error and keeps the Markdown and CSV reports.

The reports include clickable Document Authoring edit links for each affected page. The Markdown
report summarizes findings by type. The pivot CSV groups findings by page (recommended for author review).
The detailed CSV lists every finding with its URL and suggested action (useful for developers). The PDF
groups findings by page and recommends an author/developer action for each. Absolute URLs are warnings,
not automatically broken links; confirm whether each is intentional before changing it.

After the audit completes, the script automatically registers all three report files as artifacts:
the Markdown summary, the pivot CSV (for quick page-by-page review), and the detailed CSV (for
comprehensive developer review).
