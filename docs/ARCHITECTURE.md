# How the skills fit together

For anyone changing the skills: what each skill reads and writes, the code they share, the services
they call and where their output goes. The rules for changing them are in
[AGENTS.md](../AGENTS.md); installing and updating are in [README.md](../README.md).

## The plugin

Claude Code loads the plugin `adobe-eds-skills` from the marketplace in `.claude-plugin/`. Its
`plugin.json` declares `"skills": ["./"]`, so every folder of `adobe-eds-skills/` with a `SKILL.md`
is a skill, and `shared/` (which has none) is not. A skill's frontmatter `description` is what
Claude matches a request against. Its body is the workflow Claude follows; that workflow runs the
skill's scripts by absolute path, from the root of the project being migrated.

A skill folder:

| Path | Holds |
|:--|:--|
| `SKILL.md` | the frontmatter (`name`, `description`) and the workflow, in steps |
| `references/` | detail the workflow points to: templates for documents, methods, config formats |
| `scripts/` | Node ES modules with no packages; `scripts/lib/` for the skill's own helpers |
| `evals/<case>/` | test cases in `claude plugin eval`'s format: `case.yaml`, `prompt.md`, `graders/`, `files/` |
| `templates/` | `migration-kickoff` only: the starter kit it copies into a project's repository |

## A project's life, and what passes between the skills

Apart from migration-kickoff, which runs project-intake and other skills' scripts on day 1, the
skills don't call each other. They hand work on through files in the project's repository (and a
few outside it), so each one can also run alone. One script uses another skill's code:
`project-intake/scripts/schedule.mjs` dates the plan's weeks and calls with team-availability's
`check()`, so the plan and the availability note count the same days.

| Skill | Reads | Writes |
|:--|:--|:--|
| `migration-kickoff` | the client's documents, the legacy site, the machine | runs `project-intake`; the kit (below), `.migration/redirects.config.json` through legacy-redirects' `init.mjs`, and `parity/baseline/` (the legacy site's breakpoints, screenshots and Lighthouse scores) through source-parity's scripts and the kit's checks |
| `project-intake` | the client's documents; the client's site (`survey.mjs`) | in `intake/<client>/` or a folder the person names: the work plan (the PDF for the client; the Markdown, whose comments name the sources, for us), internal notes, `PROGRESS.md`, the survey |
| `team-availability` | the intake plan (Team, Project plan, Meeting cadence, its brand); the roster and its availability (OOO) data | beside the plan, only outside the repository (`<projects>/<client>/intake/`): the check's input, `<client>-availability.json`, and the internal note (Markdown and PDF) |
| `source-parity` | our page and the legacy page; for SEO, `.migration/redirects.config.json` and the renamed-URL file | reports in `parity/<page>/` and `parity/seo/` |
| `import-lint` | `.migration/project.json`, `.migration/redirects.config.json` and the renamed file (legacy origins), `blocks/` on origin/main; DA's documents and files and the redirects sheet (or a local folder of import HTML, `--from`); each image once, the way preview fetches it | a report grouped by fix (Markdown and PDF) in `~/.import-lint/<org>-<site>/<time>/`, or `--out`; nothing in DA |
| `safe-publish` | DA, preview and live for one document; the project's site | backups and the reviewed preview's record in `~/.safe-publish/<org>-<site>/`; DA, preview and live, with `--preview`/`--publish` |
| `legacy-redirects` | `.migration/redirects.config.json`, `.migration/renamed.json`, the query index, pages, fragments, sheets, DA, the legacy site | the config and the renamed file in `.migration/`; builds, reports and backups in `~/.legacy-redirects/<org>-<site>/`; the redirects sheet in DA and preview, with `--apply` |
| `review-rounds` | the client's feedback (an email, annotated PDFs, screenshots) in `review-rounds/round-NN/inputs/`, `PROJECT-LOG.md` (decisions), `.migration/project.json`, `.migration/jira.json`, `.migration/redirects.config.json` (legacy URLs), pages on preview and live, the live query index (pages using a block), Jira | per round in `review-rounds/round-NN/`: `items.json` and `fixes.json` (annotated), `items.md`, `plan.md`/`plan.json`, `reply.md` and its PDF, `summary.json`; `review-rounds/verify-<date>.md`; `.migration/jira.json` (setup); with `--apply`, the tickets, comments and reopenings in Jira and the record in `.migration/review-log.json` |
| `progress-report` | git, the audit log, `PROGRESS.md`, `PROJECT-LOG.md`, `AGENTS.md` (day 1), `.migration/team.json`, earlier reports | `status-reports/<end date>.md` and its PDF; `PROGRESS.md` brought up to date; `activity.md` and `activity.json` in the system temp folder |
| `project-outtake` | the repository, `PROJECT-LOG.md`, `AGENTS.md` (day 1), `.migration/team.json`, live, the audit log, the site's configuration, Lighthouse, the client's questions and earlier answers documents | the handover in `project-guides/`, or an answers document (`<client>-answers-<date>.md`) for questions that come before it, with `facts.mjs`'s `facts.json` and `facts.md` in `project-guides/handover-facts/` |

The files in the project that several skills share:

| File | Written by | Read by |
|:--|:--|:--|
| `AGENTS.md` (the project section) | migration-kickoff (`apply-starter.mjs`) | every agent session on the project; progress-report and project-outtake's `facts.mjs` (day 1, where the audit log starts) |
| `PROJECT-LOG.md` | migration-kickoff, then the team | progress-report (decisions and findings), project-outtake and review-rounds ("Decided" lines) |
| `PROGRESS.md` | project-intake, copied in by `apply-starter.mjs --progress` | progress-report, which keeps it up to date |
| `.migration/project.json` | migration-kickoff: `type`, `brand`, and `sites.<site>` with `previewOrg` and `previewSite` | the scripts that find the site (safe-publish, legacy-redirects, progress-report, project-outtake, the kit's checks); the PDF renderer (`brand`) |
| `.migration/team.json` | migration-kickoff (`--team`): `{ "team": ["@ours.example"] }` | progress-report, to tell our work from the client's and other teams'; project-outtake's `facts.mjs`, for the pages others published first |
| `.migration/redirects.config.json` | legacy-redirects `init.mjs` | legacy-redirects; source-parity `seo.mjs` (legacy URL for each of our paths) |
| `.migration/renamed.json` | legacy-redirects `renamed.mjs`: `{ "rows": [{ source, destination, legacy, from }] }` | legacy-redirects `build.mjs`; source-parity `seo.mjs`; review-rounds (a legacy URL in a comment) |
| `.migration/jira.json` | review-rounds `setup.mjs`: the Jira site, the API base the token works with, the project, the namespace in its fix labels (so repositories sharing a Jira project don't find each other's tickets), issue types, labels, parent, fields; no secrets | review-rounds |
| `.migration/review-log.json` | review-rounds `tickets.mjs --apply` and `verify.mjs --apply`: every round's items, and each fix's ticket and check | review-rounds |
| `.hlxignore` | migration-kickoff | Edge Delivery Services, which serves every committed file it doesn't list: it keeps `test/`, `*.md`, `project-guides/` and `status-reports/` off the site, and review-rounds adds `review-rounds/` |

The starter kit (`migration-kickoff/templates/`, applied by `apply-starter.mjs`, which only adds
what's missing): the project section of `AGENTS.md`, `CLAUDE.md` (`see @AGENTS.md`),
`PROJECT-LOG.md`, `.gitattributes`, `.editorconfig`, `.vscode/settings.json`, ignore rules,
`.migration/project.json` and `team.json`, and `test/checks/` (smoke, axe and Lighthouse checks
with their npm scripts). The checks are copied into the client's repository, so they import
nothing from the plugin.

## Shared code

| Module | For | Used by |
|:--|:--|:--|
| `shared/script/script.mjs` | `parseArgs`, `isMain`, `pool`, `run`, `DESKTOP_UA`, `MOBILE_UA` | every skill's scripts, some through their `scripts/lib/` |
| `shared/script/token.mjs` | `loadToken`, `SIGN_IN`, `EXPIRY_MARGIN` | import-lint, legacy-redirects, safe-publish, progress-report, project-outtake, check-machine |
| `shared/script/fetch.mjs` | `pacedFetch`: a schedule per host (the admin APIs 8 requests a second, aem.live and aem.page 100, other hosts 10), a 429 or a 503 that says (429) waited out, nothing else retried; `limiter` (one schedule for every host), `sleep` | project-outtake (`facts.mjs`, `check-urls.mjs`), progress-report (`activity.mjs`), shared/eds, legacy-redirects (`adminFetch` and `siteFetch` are limiters) |
| `shared/eds/log.mjs` | the audit log: `readLog` (paged; the token to admin.hlx.page only), `pathActions` (each path's previews and publishes, a bulk entry only where a path has none of its own, `/x/index` as `/x/`), `liveAt`, `firstPublished`, `waitingOnPreview` (a preview no publish or delete came after), `published` (what the log or the query index says is published, with its kind), `whoFrom` (ours or others by the team list) | progress-report (`activity.mjs`), project-outtake (`facts.mjs`, pages live) |
| `shared/eds/github.mjs` | the repository on GitHub, read-only: `githubToken`, `githubReader` (api.github.com only; stops below 10 calls left), `repoFacts` (visibility, protection and rulesets, AEM Code Sync's Lighthouse check on the last merged pull requests, CI runs on `main` and on pull requests), `summarizeRuns`, `psiOf` | project-outtake (`facts.mjs`), progress-report (visibility) |
| `shared/eds/document.mjs` | `parseDocument`: a document's sections, blocks, links and images, each with its block (Document Authoring source, `.plain.html` or a rendered page); `NOT_BLOCKS` | import-lint (`lib/lint.mjs` re-exports it), project-outtake (`facts.mjs`, the scan of live pages) |
| `shared/eds/site.mjs` | `siteOf` (the site from the flags, `.migration/project.json`, `fstab.yaml` or the git remote, and which), `siteCheck` (a warning, never a switch, when the live index's newest page is over 60 days older than the last commit or the repository's notes name another site's host), `namedSites`, `NOTES`; `prodHostOf` (the production domain from `--prod`, the site configuration or AGENTS.md's "Production domain:") | progress-report (`activity.mjs`, with the admin API's log), project-outtake (`facts.mjs`) |
| `shared/eds/live.mjs` | `checkPath`: whether the live or preview host serves a path now, past the cache (live, redirected and where, not found, protected), and with `{ head: true }` its title, description and template (`headFacts`, read up to `</head>`), with `{ body: true }` the page itself; `acceptsOrigin`: one CORS preflight, whether a form's endpoint would take a post from the site (nothing submitted) | progress-report (`activity.mjs`), project-outtake (`facts.mjs`) |
| `shared/urls/urls.mjs` | the path the import gives a legacy URL, page paths, URL lists and tables in any format, our path for a legacy URL and back, a `/path` argument Git Bash rewrote undone (`unmangle`), what a path on our site is (`kindOf`: page, fragment with modal pages among them, sheet, file, draft, library) and its section (`sectionOf`) | legacy-redirects (`build`, `renamed`), source-parity (`seo`), review-rounds (our path for a page a comment names), import-lint (where a link goes, and how delivery would match it), safe-publish and project-outtake's `check-urls.mjs` (`unmangle`), progress-report and project-outtake (`kindOf`, `sectionOf`) |
| `shared/pdf/render.mjs` | Markdown to PDF through pandoc and typst, with the brand kit; escapes list markers pandoc's typst writer leaves bare (`escapeMarkers`) | the `render-pdf.mjs` of project-intake, team-availability, import-lint, progress-report, project-outtake and review-rounds (each calls `cli()`; project-outtake's and project-intake's also read `FLAGS`, to find the Markdown they check); apply-starter and check-machine (brands) |

Each skill's `scripts/lib/` adds what only it needs: `legacy-redirects/scripts/lib/site.mjs` (the
redirects config, rate-limited fetches, the site), `safe-publish/scripts/lib/eds.mjs` (the DA and
admin APIs, content summaries), `source-parity/scripts/lib/common.mjs` (Playwright, opening a page
as a phone or a desktop) and `head.mjs` (what search engines read),
`review-rounds/scripts/lib/jira.mjs` (the Jira sign-in, the settings, a REST client and Atlassian
Document Format) and `rounds.mjs` (rounds, items, the record, a page's blocks and the pages that
use a block), `import-lint/scripts/lib/site.mjs` (the site, its legacy origins, the blocks on
origin/main, a paced read-only DA client) and `lint.mjs` (a document's links, images and blocks,
what each will do on Edge Delivery Services, and the report),
`project-intake/scripts/lib/plan-check.mjs` (what a work plan's text shouldn't say: a point left open
in the body, a verdict on the weeks; its `render-pdf.mjs` prints the check after rendering),
`progress-report/scripts/lib/tracker.mjs` (reads `PROGRESS.md`: its phases, milestones and what the
client owes, with the statuses it knows), `project-outtake/scripts/lib/length.mjs` (the handover's
length limits, which its `render-pdf.mjs` checks before rendering) and `pages.mjs` (what `facts.mjs`
says about the site's pages, templates, blocks, forms and linked files, and which pages Lighthouse
measures), and
`migration-kickoff/scripts/lib/node-version.mjs` (the Node versions the tools need).
`review-rounds/scripts/lib/testing.mjs` holds its tests' stand-ins.

The sign-in token: `loadToken` takes `DA_TOKEN`, then the file `DA_TOKEN_FILE` names, then
`~/.aem/da-token.json` (da-auth-helper), then `.hlx/.da-token.json` (aem content). progress-report
and project-outtake also accept `~/.aem/ims-token.json`, the admin API login of
aem-project-management's auth, which they retry as an `x-auth-token` header on admin.hlx.page. A
token that expires within two minutes is passed over. No script prints one.

## The services they call

| Service | What for | Who |
|:--|:--|:--|
| `admin.da.live` (`list`, `source`, `versionlist`, `versionsource`, `config`) | DA documents, files and sheets: list, read, back up, upload, history; the DA config | import-lint, safe-publish, legacy-redirects, project-outtake |
| `admin.hlx.page` (`status`, `preview`, `live`, `index`, `log`, `config`) | what preview and live serve, previewing and publishing, re-indexing, the audit log, the site's configuration | safe-publish, legacy-redirects, progress-report, project-outtake |
| `*.aem.page`, `*.aem.live` (pages, `.plain.html`, `query-index.json`, sheets) | the rendered site, its links and published pages | every skill but project-intake, team-availability and import-lint |
| the legacy site | pages, sitemaps, CSS, whether a legacy URL still answers | project-intake, source-parity, legacy-redirects |
| any image host a document names | whether preview could take the image: image bytes within 5 s, an SVG under 40 KB | import-lint |
| PageSpeed Insights, or Lighthouse 12 run locally | lab scores | project-outtake, the kit's Lighthouse check |
| GitHub's REST API (`api.github.com/repos/<owner>/<repo>`: the repository, `branches`, `rules/branches`, `pulls`, `commits/<sha>/check-runs`, `actions/runs`), read-only; anonymous for a public repository (60 calls an hour per IP), else a token from `GITHUB_TOKEN`, `GH_TOKEN` or `gh` | the repository's visibility, protection on `main`, AEM Code Sync's Lighthouse check on pull requests, the CI runs | project-outtake (`facts.mjs`), progress-report (visibility) |
| Jira Cloud's REST API v3 (`<team>.atlassian.net`, or `api.atlassian.com/ex/jira/<cloudId>` for a token with scopes) | the project's issue types and required fields, searches by label and key, creating, editing, commenting, attaching, transitioning | review-rounds |

Limits (aem.live's docs/limits): the admin API allows 10 requests a second per project, aem.live
and aem.page 200 a second per IP and host. `pacedFetch` (`shared/script/fetch.mjs`) spaces calls at
8 and 100 a second, any other host at 10, and waits out a 429; GitHub's reader also stops when
fewer than 10 of its hourly calls are left. A redirects row wins over a page at the same path, on
preview and on live, and delivery matches paths exactly (`/x.html`, `/X` and `/x/` are other paths
than `/x`).

Every request names itself with `DESKTOP_UA` or `MOBILE_UA` except those to Jira, which send
`JIRA_UA` (`review-rounds`): Jira Cloud answers a POST sent with a browser's user agent with 403
"XSRF check failed", whatever `X-Atlassian-Token` says (checked 2026-12-03).

## Where output goes

- Into the project's repository, to commit: the kit, `.migration/`, `PROGRESS.md`,
  `PROJECT-LOG.md`, `status-reports/`, `project-guides/`, `review-rounds/` (but not each round's
  `inputs/`, the client's own files, which review-rounds' setup adds to `.gitignore`).
- Into the project's folder but ignored by git (the kit's ignore rules): `parity/`, `intake/`,
  `import-work/`, `drafts/`, `content/` (a local mirror of DA, for preview only),
  `test/checks/results/`, `.env`, and rendered PDFs' page images.
- Outside the repository: `~/.safe-publish/`, `~/.legacy-redirects/` and `~/.import-lint/`
  (backups, builds and reports, per site), the system temp folder (progress-report's activity,
  Lighthouse scratch files). Windows deletes temp files after about six days, so nothing that has
  to last goes there. The intake folder next to the clone (`<projects>/<client>/intake/`), where
  migration-kickoff has project-intake write the plan, and team-availability writes its note and
  the check's input: they name people and their absences, so they never go in the repository.

## Tests

- `*.test.mjs` next to the code, for `node --test`: offline, with `globalThis.fetch` replaced by a
  stand-in that answers for the site, DA, the admin API and the legacy site
  (`legacy-redirects/scripts/build.test.mjs` shows the pattern), and a throwaway home folder
  for the token. One test runs a local tool: `shared/pdf/render.test.mjs` converts a document with
  pandoc where it's installed, and skips that test where it isn't.
- `evals/<case>/` in eight skills: a fictional client's email (project-intake), a handover of a
  public site (project-outtake), a fictional project's week built by a script (progress-report),
  a fictional site's renamed URLs (legacy-redirects), aem.live's own pages compared across its
  two hosts (source-parity), a made-up client's review round and closed tickets about aem.live's
  pages (review-rounds), planned offline with no Jira writes, fictional intake plans with
  their rosters (team-availability): three checked by hand in a case without Bash, which
  `claude plugin eval` can run on Windows, and one across a clock change with the script and the
  PDF, and a products batch as page-import leaves it, checked offline before upload
  (import-lint). Cases that ran against a client's site are kept outside the repository.
- `team-availability/scripts/check.test.mjs` and `project-intake/scripts/schedule.test.mjs` have no
  stand-ins: their time zones and clock changes come from Node's own Intl data.

## Adding a skill

1. A folder in `adobe-eds-skills/` named like the skill, with `SKILL.md`: `name` and a description
   under 1024 characters without `<` or `>`, then the workflow.
2. Scripts in its `scripts/`, using `shared/script/` and `shared/urls/` rather than copies, each
   with a header comment and `usage:` line.
3. `node:test` cases for the scripts, and eval cases in `evals/` that use no client's material.
4. A row in README.md's table, the skill in `plugin.json`'s description and keywords if it changes
   what the plugin is for, and its files in the tables above.
5. The checks in AGENTS.md's "Before handing over a change".
