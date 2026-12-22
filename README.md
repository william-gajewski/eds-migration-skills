# eds-migration-skills

Claude Code plugins by the Adobe Drago Team, published as a plugin marketplace named `wgajewski-skills`.

| Plugin | For |
|:--|:--|
| `adobe-eds-skills` | Migrating a site to AEM Edge Delivery Services with Document Authoring (da.live) |

## adobe-eds-skills

| Skill | Use it to |
|:--|:--|
| `migration-kickoff` | start a project: check the machine, plan with `project-intake`, add the starter kit to the repository (a short AGENTS.md, a dated project log, LF line endings, smoke, accessibility and Lighthouse checks) and record the legacy site's breakpoints, screenshots and scores on day 1 |
| `project-intake` | turn a client's documents and a quick survey of their site into the client-facing work plan the project kicks off with (purpose, team, scope, open questions, named phases with their dates, risks, meeting cadence; a PDF to send, and the Markdown with its sources to keep), separate internal notes for the commercial context, and a progress tracker (`PROGRESS.md`) for the repository |
| `team-availability` | after `project-intake`, check the plan's team against the roster and OOO dates: conflicts by project week, people proposed for open roles, meeting times outside working hours, in a concise internal PDF report kept out of the repository |
| `source-parity` | measure how closely a migrated page matches the original at each screen width, and find what to change; across many pages, compare what search engines read (title, description, canonical, robots, hreflang, Open Graph, JSON-LD, H1) with the legacy pages |
| `import-lint` | after each import batch, before preview: check the imported documents in DA (or a local folder of import HTML) for images that will break at preview, images and files still on the legacy site, links to fix, linked pages that aren't migrated and blocks without code, in one report grouped by fix with DA edit links (Markdown and PDF) |
| `safe-publish` | preview, publish or restore after checking DA, preview and live, and who saved what, with a backup first |
| `legacy-redirects` | build, check and upload the redirects sheet without hiding pages that have been migrated; keep legacy URLs the import renamed (`/About_Us.html` is `/about-us`) working, and check the sheet as it will behave after cutover |
| `review-rounds` | turn each round of the client's review feedback (email, annotated PDFs, screenshots) into triaged items, one Jira ticket per fix (planned, then filed with `--apply`, never twice), checks of each fix on preview or live, and a reply that answers every point |
| `progress-report` | write the client's progress report for the week (or any span) before the call: what our team merged and published, from git and the site's audit log, checked on live, with the milestones from `PROGRESS.md` (Markdown and PDF, plus talking points) |
| `project-outtake` | write one client-facing handover, with the answers to the client's questions in an appendix, or just the answers when they come before the handover; every claim checked against the repo, the live site, the configuration and Lighthouse on the day it's issued |

Claude picks a skill when a request matches its description. To call one directly, type
`/adobe-eds-skills:<skill>`, for example `/adobe-eds-skills:project-intake`.

`node adobe-eds-skills/migration-kickoff/scripts/check-machine.mjs` checks what the skills need. It
only reads, and prints the fix for each problem. After an install from GitHub, run it from the
marketplace's copy in `~/.claude/plugins/marketplaces/wgajewski-skills/`. The skills need:

- Node 20 or later (Playwright; the skills' own scripts need 18). The lint in Adobe's boilerplate
  needs more: its stylelint 18 (since 2026-11-07) asks for 22.22.2 or later on Node 22, 24.15 or
  later on 24, or 26 and later, and the boilerplate's CI runs Node 24. The machine check fails below
  20 and warns outside the lint's range.
- `source-parity`: Playwright with Chromium (`npm i --no-save playwright`, then `npx playwright install chromium`).
- `project-outtake`: Chrome, for local Lighthouse runs.
- `review-rounds`, to file tickets: an API token for the team's Jira Cloud, in `~/.jira/credentials.json` as `{ "email": "...", "token": "..." }` or in `JIRA_EMAIL` and `JIRA_API_TOKEN`. A token with scopes needs `read:jira-work`, `write:jira-work` and `read:jira-user`. Plans work without one.
- PDFs from `project-intake`, `team-availability`, `import-lint`, `project-outtake`, `progress-report` and `review-rounds`: pandoc and typst 0.12 or later. Without them you get the Markdown only. The template, the brands and the fonts come with the plugin, in `adobe-eds-skills/shared/pdf/`. The documents carry Merkle's logo and colours and credit the Adobe Drago Team, unless a project's `.migration/project.json` or a document's front matter says `brand: none` (see [its README](adobe-eds-skills/shared/pdf/README.md)); import-lint writes a neutral PDF with clickable DA edit links.
- `import-lint`, `safe-publish`, `legacy-redirects`, `progress-report` and some `project-outtake` checks: a Document Authoring sign-in (`npx -y github:adobe-rnd/da-auth-helper token`). `progress-report` reads the site's audit log, which needs the site's `author` role or higher (`basic_author` can't read it).

## Install

The repository is private: ask its owner to add you as a collaborator, and accept the invitation
GitHub emails you.

1. **Give git a credential that works without a prompt.** Claude Code has no GitHub login of its
   own: it clones and updates through your git, and the background updates can't answer a prompt.
   The GitHub CLI is the simplest way:

   ```bash
   winget install GitHub.cli        # macOS: brew install gh
   gh auth login
   gh auth setup-git
   ```

   Git Credential Manager (part of Git for Windows) works too, once it holds a login, and so does
   an SSH key loaded in ssh-agent. A `GITHUB_TOKEN` or `GH_TOKEN` variable on its own doesn't.

2. **Add the marketplace and install the plugin.** Use the full HTTPS address: the
   `owner/repo` shorthand tries SSH first, so it behaves differently from machine to machine.

   ```bash
   claude plugin marketplace add https://github.com/william-gajewski/eds-migration-skills.git
   claude plugin install adobe-eds-skills@wgajewski-skills
   ```

   Inside a session, `/plugin marketplace add <the same URL>` and
   `/plugin install adobe-eds-skills@wgajewski-skills` do the same.

3. **Turn on auto-update.** It's off by default for marketplaces that aren't Anthropic's. In a
   session, run `/plugin`, open **Marketplaces**, choose `wgajewski-skills` and select
   **Enable auto-update**.

   If the menu has no **Enable auto-update**, Claude Code's own updates are switched off on your
   machine (`DISABLE_AUTOUPDATER`, `DISABLE_UPDATES`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` or
   `"autoUpdates": false`), and that stops plugin updates too. Add
   `"FORCE_AUTOUPDATE_PLUGINS": "1"` to the `env` block of `~/.claude/settings.json`, restart Claude
   Code and look again. The machine check names the switch and where it's set.

4. **Check.** `claude plugin list` shows the plugin with a 12-character commit id as its version.
   The machine check (above) also reports whether auto-update is on.

### Updates

- The plugin sets no `version`, so its version is the commit id: every commit pushed to `main` is
  an update.
- With auto-update on, Claude Code checks within about ten minutes of a session's first message.
  When it finds one it says "Plugin updated", and the new version loads after `/reload-plugins` or
  at the next launch.
- To update now, refresh the marketplace, then the plugin (the first alone only refreshes the
  catalog), and start a new session:

  ```bash
  claude plugin marketplace update wgajewski-skills
  claude plugin update adobe-eds-skills@wgajewski-skills
  ```

- A background update that fails says nothing (usually a credential that wanted a prompt). If your
  version stops moving, run the two commands above, which show the error.
- The VS Code extension's plugin dialog has no auto-update switch. Turn it on once from the CLI's
  `/plugin` (the setting is shared), or use the marketplace's refresh icon there.

### Moving from a zip copy

If you installed from a zip of this repository, remove that marketplace first. The new one has the
same name, and removing a marketplace also uninstalls its plugins:

```bash
claude plugin marketplace remove wgajewski-skills
```

Then delete the unzipped folder (`~/claude-plugins/agent-skills`) and follow the steps above.

## Work on the skills

Add the marketplace from your clone instead of from GitHub. Claude Code then loads the plugin from
the clone itself, and an edit takes effect at the next session or after `/reload-plugins`. Both
marketplaces are called `wgajewski-skills`, so remove the GitHub one first:

```bash
git clone https://github.com/william-gajewski/eds-migration-skills.git
claude plugin marketplace remove wgajewski-skills
claude plugin marketplace add <path to your clone>
claude plugin install adobe-eds-skills@wgajewski-skills
```

- Every collaborator can push to `main`, and every commit there reaches everyone with auto-update
  within a session or two. Work on a branch and merge only what's ready.
- Every folder in `adobe-eds-skills/` with a `SKILL.md` is a skill (the manifest scans the plugin
  folder itself, `"skills": ["./"]`). `adobe-eds-skills/shared/` has no `SKILL.md`: it holds what
  several skills use, such as the PDF renderer, template, brands and fonts, the path and URL
  helpers (`shared/urls/`) of `legacy-redirects`, `source-parity` and `review-rounds`, and every
  script's arguments, sign-in token and request pool (`shared/script/`).
- After changing a manifest, run `claude plugin validate .` and `claude plugin validate ./adobe-eds-skills`.
  Both pass with one warning, the missing `version`, which is intended (the commit id is the
  version). The plugin folder's check also lists what a submission to the public plugin directory
  would need (a LICENSE, an icon); that doesn't apply here and doesn't change the result.
- `project-intake`, `project-outtake`, `progress-report`, `legacy-redirects`, `source-parity`,
  `review-rounds`, `team-availability` and `import-lint` have test cases in their `evals/`
  folders, in the format `claude plugin eval` reads: a fictional client's email, a handover of a
  public site, a fictional project's week (a script builds its git history in a throwaway
  repository; its audit log is an export, and aem.live's own site stands in for its pages), a
  fictional site's renamed URLs (offline), aem.live's own pages compared across its two hosts, a
  made-up client's review round and closed tickets about aem.live's pages (planned offline: no
  case writes to Jira, and no case has Jira settings, so none can send a sign-in), fictional
  intake plans with their rosters (three checked by hand, without Bash, and one across a clock
  change with the script and the PDF), and a products batch as page-import leaves it, checked
  before upload (import-lint, offline). The other test cases ran against a client's live site, so
  they're kept outside the repository. Keep eval workspaces (outputs, grading) outside it too;
  `*-workspace/` and `evals/results/` folders are ignored.
- Every case but team-availability's `staffing-availability-check` grants Bash, and
  `claude plugin eval` refuses that on Windows (Claude Code 2.1.318: "the Windows sandbox is not
  active on this session"). Run the suite on macOS or Linux, or run a case by hand and grade it
  against its graders.
- Run team-availability's `clock-change-and-pdf` and import-lint's `batch-before-upload` with
  `--judge-model sonnet`. The default judge, haiku, failed correct notes and replies on their llm
  graders in about one vote in three; sonnet's verdicts matched a reading by hand, and it still
  failed a note with a planted holiday (checked 2026-12-09).
- Scripts have `node:test` tests next to them (`*.test.mjs`), run offline against stand-ins for
  the sites and APIs: `node --test "adobe-eds-skills/**/*.test.mjs"`. The quotes leave the pattern
  to Node, which expands it from Node 21; on Node 20, list the files.
- `AGENTS.md` (which `CLAUDE.md` loads) has the rules for working on this repository with an
  agent, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) how the skills, their scripts and the
  shared code fit together.

## Keep client material out

This repository holds skills, not client work. Don't name clients, partners or people in the
skills, and don't commit client documents, plans, handovers, tokens or configuration dumps. Test
cases built on a client's site or documents are kept outside the repository; a folder named
`private/` is ignored if you need one next to a skill.

The one exception is our own brand: the brand kit in `adobe-eds-skills/shared/pdf/brands/` (Merkle's
logo and colours) and the team credit it puts on documents (the Adobe Drago Team), with the brand's
name where the skills pick it (`merkle`).
