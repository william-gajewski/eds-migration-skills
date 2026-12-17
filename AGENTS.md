# Working on eds-migration-skills

Rules for anyone changing this repository, people and coding agents alike (Claude Code reads this
file through `CLAUDE.md`). What the skills do and how to install them: [README.md](README.md). How
the skills, their scripts and the shared code fit together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What this is

- A Claude Code plugin marketplace, `wgajewski-skills` (`.claude-plugin/marketplace.json`), with one
  plugin, `adobe-eds-skills/`: skills for migrating a site to AEM Edge Delivery Services with
  Document Authoring (da.live).
- The skills, in the order a project uses them: `migration-kickoff`, `project-intake`,
  `team-availability`, `source-parity`, `import-lint`, `safe-publish`, `legacy-redirects`,
  `review-rounds`, `progress-report`, `project-outtake`.
- `plugin.json` sets no `version`, so every commit on `main` is a release. Teammates with
  auto-update get it within a session or two. Work on a branch, and merge only what's ready.

## Layout

```text
.claude-plugin/marketplace.json     the marketplace
adobe-eds-skills/
  .claude-plugin/plugin.json        the plugin; "skills": ["./"] makes every folder with a SKILL.md a skill
  <skill>/SKILL.md                  frontmatter (name, description) and the workflow
  <skill>/references/*.md           detail the SKILL.md says when to read
  <skill>/scripts/*.mjs             the skill's scripts; scripts/lib/ for its own helpers
  <skill>/evals/<case>/             test cases in claude plugin eval's format
  migration-kickoff/templates/      the starter kit, copied into client repositories
  shared/script/                    arguments, isMain, pool, user agents, the token, paced fetches
  shared/urls/                      paths, URL lists, what a path is, Git Bash's rewritten paths
  shared/eds/                       which site, audit log, live checks, GitHub, the document parser
  shared/pdf/                       the PDF renderer, template, brands and fonts
docs/ARCHITECTURE.md                how it fits together
```

## What may be in the skills

- No client, partner or people names, in skills, references, scripts, tests, evals or docs. What
  may stay: platform product names (AEM, Edge Delivery Services, Document Authoring); vendor labels
  in detection code; the plugin's name and its author credit; our own brand (the kit in
  `shared/pdf/brands/`, the Adobe Drago Team credit, and `merkle` as the brand's name where the
  skills pick it).
- No client documents, plans, handovers, tokens or configuration dumps. Test cases that need a
  client's site or documents live outside the repository, by convention in
  `~/.claude/skill-workspaces/<skill>-workspace/private-evals/`. `private/`, `*-workspace/` and
  `**/evals/results/` are ignored.
- Examples use made-up hosts, such as `www.acme.example`, `www.legacy.example` and
  `main--www--acme.aem.live`.
- In client-facing text the skills write "Edge Delivery Services", not "EDS", and "Document
  Authoring (da.live)".

## SKILL.md

- Frontmatter: `name` (kebab-case, the folder's name) and `description`, at most 1024 characters
  with no `<` or `>` (the skill listing escapes them). The description decides when the skill
  fires: what it does, then when to use it, with the phrases people use.
- The body is the workflow, in steps; detail goes to `references/`, with a line on when to read it.
  The longest SKILL.md is about 220 lines; keep them there.
- Scripts are called by absolute path, `<skill>/scripts/x.mjs`, from the project's root. Another
  skill's scripts are `<skill>/../<other>/scripts/`.
- A platform fact that can change (a version, a limit, how a host behaves) carries the date it was
  checked.

## Scripts

- Plain Node ES modules (`.mjs`) with no packages: they run from the plugin's folder, where nothing
  is installed. Playwright is the one exception, loaded from the project (`source-parity`, the kit's
  checks). The scripts themselves need Node 18. The machine check fails below Node 20 (Playwright)
  and warns outside the range the boilerplate's lint supports
  (`migration-kickoff/scripts/lib/node-version.mjs`).
- Use `shared/script/` for arguments (`parseArgs`), `isMain`, `pool`, `run`, the user agents, the
  token (`loadToken`) and paced requests (`pacedFetch` and `limiter` in `fetch.mjs`); `shared/urls/`
  for paths and URL lists; `shared/pdf/` for PDFs. Import them by relative path. A skill's
  `scripts/lib/` may re-export them with its own conventions.
- `migration-kickoff/templates/` is copied into client repositories, where the plugin isn't: nothing
  there may import from outside `templates/`.
- Each script starts with a comment: what it does, a `usage:` line with every flag it reads, and
  what it writes. Change the comment with the flags.
- A script that tests import guards its main with `isMain(import.meta.url)` and runs it through
  `run()`, so an error is one line and exit code 1.
- Never print, log or write a token. The sign-in is `npx -y github:adobe-rnd/da-auth-helper token >
  /dev/null` (`SIGN_IN` in `shared/script/token.mjs`). review-rounds' Jira token comes from
  `JIRA_EMAIL` and `JIRA_API_TOKEN` or `~/.jira/credentials.json`, and is sent only to a
  `*.atlassian.net` site or Atlassian's API gateway (`checkHosts` in its `lib/jira.mjs`). A GitHub
  token comes from `GITHUB_TOKEN`, `GH_TOKEN` or `gh auth token` and goes to api.github.com only
  (`shared/eds/github.mjs`); without one, public repositories are read anonymously.
- Read-only unless asked: a write (a DA upload, a preview, a publish, a Jira ticket) needs an
  explicit flag (upload.mjs `--apply`, publish.mjs `--preview` and `--publish`, tickets.mjs and
  verify.mjs `--apply`), backs up what it overwrites, and checks the result afterwards. Without the
  flag the script says what it would do.
- Stay under the platform's rate limits (aem.live's docs/limits, checked 2026-12-16): the admin API
  allows 10 requests a second per project, aem.live and aem.page 200 a second per IP and host.
  Send requests through `pacedFetch` (`shared/script/fetch.mjs`): it spaces them per host (the
  admin APIs 8 a second, aem.live and aem.page 100, any other host 10) and waits out a 429, or a
  503 that says (429), for `x-retry-after`. It retries nothing else. A skill's instructions for
  checks the agent scripts itself say the same: project-outtake's `check-urls.mjs`, or at most 4
  requests at a time to a host.
- legacy-redirects' build stops and writes nothing when requests failed. Don't add retries for
  failed DA or legacy-site requests (declined 2026-12-01).
- Requests carry a generic browser user agent (`DESKTOP_UA`), never a person's handle or email.
  Requests to Jira carry `JIRA_UA` (review-rounds' `lib/jira.mjs`) instead: Jira Cloud's XSRF check
  refuses a POST sent with a browser's user agent (checked 2026-12-03).
- Git Bash on Windows rewrites arguments that start with `/` into Windows paths. Scripts that take
  site paths detect it, then undo it (`unmangle` in `shared/urls/`) or stop and say to set
  `MSYS_NO_PATHCONV=1` or drop the leading slash; a new one should too.

## Before handing over a change

```bash
node --test "adobe-eds-skills/**/*.test.mjs"   # offline, stand-ins for every site and API; Node 21+ for the pattern
for f in $(git ls-files '*.mjs'); do node --check "$f"; done
claude plugin validate . && claude plugin validate ./adobe-eds-skills
node adobe-eds-skills/migration-kickoff/scripts/check-machine.mjs
```

- A behaviour change gets a `node:test` case that fails without it.
- A change to what a skill does also gets eval cases, and a re-run of the evals it can affect, in
  the repository and the private ones. Plan them when proposing the change, not after.
- In-repo cases are in `<skill>/evals/<case>/` (`case.yaml`, `prompt.md`, `graders/*.md`,
  `files/`). Every case but team-availability's `staffing-availability-check` grants Bash, which
  `claude plugin eval` refuses on Windows (Claude Code 2.1.318): run the suite on macOS or Linux,
  or run the case by hand and grade it against its graders.
- After a manifest change, both validations pass with one warning, the missing `version`.
- Line endings are LF (`.gitattributes`); `git ls-files --eol` shows any that aren't.
- README.md and `plugin.json` are edited by most branches: merge `main` into a branch before
  merging the branch.
