# Jira: the sign-in, the settings and the tickets

## Contents

1. The sign-in
2. The settings: .migration/jira.json
3. What a ticket holds
4. Never twice: the record and the labels
5. Checking fixes: comments and reopening
6. Limits and errors

## 1. The sign-in

Jira Cloud's REST API, with an API token. Data Center and Server aren't supported.

1. Create a token at id.atlassian.com, Security, API tokens. **Create API token with scopes**
   (app Jira) needs `read:jira-work` (projects, issue types, searches), `write:jira-work` (create,
   edit, comment, attach, transition) and `read:jira-user`. A classic token (no scopes) also works.
   Give it an expiry that fits the project.
2. Save it where the scripts look, in this order:
   - `JIRA_EMAIL` and `JIRA_API_TOKEN` (for CI);
   - the file `JIRA_CREDENTIALS_FILE` names;
   - `~/.jira/credentials.json`: `{ "email": "<the Atlassian account's email>", "token": "<the token>" }`.
3. Never paste a token into a chat or a file in the repository. The scripts send it only to the
   Jira site or Atlassian's gateway, and never print it.

A classic token works on the site (`https://<team>.atlassian.net/rest/api/3/...`). A token with
scopes works only through Atlassian's gateway (`https://api.atlassian.com/ex/jira/<cloudId>/rest/api/3/...`,
checked 2026-12-03). setup.mjs tries the site, then the gateway with the site's cloud ID
(`<site>/_edge/tenant_info`), and records the one that answered as `"api"`.

## 2. The settings: .migration/jira.json

setup.mjs writes it. It holds no secrets; commit it. `setup.mjs --force` writes it again and keeps
what isn't passed (the namespace, `fields`, `components` and the rest); edit the file to remove a
value.

```json
{
  "site": "https://acme.atlassian.net",
  "api": "https://acme.atlassian.net",
  "project": "WEB",
  "namespace": "www",
  "issueTypes": { "default": "Task", "block": "Bug", "styles": "Bug", "fragment": "Bug" },
  "labels": ["client-review"],
  "summaryPrefix": "[Review] ",
  "epic": "WEB-12",
  "components": { "block": "Frontend" },
  "fields": { "customfield_10020": { "value": "Web" } },
  "reopen": "Reopen",
  "clientSeesJira": false
}
```

| Key | |
|:--|:--|
| `site`, `api` | the Jira site, and where its API answers for this token |
| `project` | the project key |
| `namespace` | in each fix's label, `rr-<namespace>-<fix id>`. Every repository filing into the Jira project needs its own: two with the same, or none, share labels, and one would find and update the other's tickets. setup.mjs sets the site's name unless `--namespace` says otherwise, and keeps it after that. Don't change it once tickets are filed. |
| `issueTypes` | the issue type per class, with `default` for the rest |
| `labels` | added to every ticket |
| `summaryPrefix` | before every ticket's summary |
| `epic` | the parent of every ticket (an epic, or any issue the project allows as parent) |
| `components` | a component per class, by name |
| `fields` | values for fields Jira requires that the tickets don't fill. setup.mjs and the plan list them by ID. The value's shape follows the field: `{ "value": "..." }` for a select, `[{ "value": "..." }]` for a multi-select, `{ "accountId": "..." }` for a user. Where Priority is required, each fix gives its own `priority` instead. |
| `reopen` | the transition that reopens a ticket: when its fix failed its check (verify.mjs), and when the client raised a closed ticket's point again (tickets.mjs). Default: the first transition to a To Do status. |
| `clientSeesJira` | whether the client can open the tickets, so the reply may name them |

## 3. What a ticket holds

- **Summary:** `summaryPrefix` and the fix's `title`.
- **Description** (Atlassian Document Format):
  - What the client said: each item's quote, its id, page link, width, source and screenshot name.
  - What to change: the fix's `change`.
  - Where: the block, the pages it was reported on, and, for a block fix, every published page
    that uses the block (from the live query index), to check after the change.
  - How we check it: the fix's `check`, in words.
  - A last line: the round and the fix it was filed from.
- **Labels:** the settings' labels, `review-rounds`, `review-round-<n>`, the fix's own
  `rr-<namespace>-<fix id>` (as `rr-www-f2-01`) and `rr-<class>`.
- **Parent, components and other fields:** from the settings.
- **Attachments:** the screenshots of the fix's items, named with the round and their path in
  `inputs/` (`inputs/image001.png` of round 2 goes up as `round-02-image001.png`), so two rounds'
  files never share a name.

## 4. Never twice: the record and the labels

Before creating a fix's ticket, tickets.mjs looks for it:

1. in `.migration/review-log.json`, which `--apply` writes as soon as each ticket is created;
2. else in Jira, by its label (`project = WEB AND labels = "rr-www-f2-01"`), in case the record
   wasn't committed. The plan says "found by its label", and `--apply` puts it back in the record.

A fix with a ticket gets an update instead, with only what the ticket lacks. tickets.mjs reads the
ticket first: an item counts as filed when the description or a comment names it (its line starts
`R2-03:`), a screenshot when a file of its name is attached, the round when its label is there.
Then it adds a comment with the items not filed, the round's label and the screenshots not there.
With nothing missing the ticket is left alone. So `--apply` can run again after a failure (a
refused upload, a lost connection) or a fix to the triage without saying anything twice. Don't
rename a fix's `id`, or change the `namespace`, once it has a ticket: the label is how it's found.

When the ticket is closed and the round raises new points on it, `--apply` reopens it (the `reopen`
transition), then adds the comment. Reopening first means that if it fails, the next run still sees
the points as new and tries again. An update with no new point, such as finishing an upload, leaves
the status alone, and so does a run after the team has closed the ticket again. The transition is
looked up while planning: without one, the plan lists it and `--apply` writes nothing.

A team-managed board with a backlog shows new tickets in the backlog, not its columns, until
someone moves them (checked 2026-12-08).

## 5. Checking fixes: comments and reopening

verify.mjs reads the tickets' statuses (or a file, `--statuses`), and checks each fix whose ticket
is closed (status category Done). With `--apply`:

- a pass gets a comment with how it was checked, and the evidence attached;
- a fail gets the same comment, and the `reopen` transition. The transition is looked up for every
  failed fix before anything is written: without one, the run stops with nothing changed, and says
  to set `reopen`. A fix a person failed (`--result F1-02=fail`) while its ticket is still open
  only gets the comment: its ticket stays where the team has it.

A `--result`, `--evidence` or `--note` for a fix with no ticket in the record stops the run.

The record keeps each result, with the items the check covered. A fix that passed isn't checked
again unless `--all` asks, or the client raised it again since: an item added after the check isn't
covered, so the fix is checked again once its ticket is closed, and the reply doesn't call that
item fixed.

The day's report is `review-rounds/verify-<date>.md`, and it ends with what `--apply` did in Jira.
A report with that record is kept: a later run that day writes `verify-<date>-2.md`.

## 6. Limits and errors

Jira Cloud limits bursts per endpoint (100 a second for POST) and writes per issue (20 in 2
seconds), checked 2026-12-03. Points-based quotas apply to apps, not API tokens. The scripts write
one ticket at a time, and on a 429 wait for `Retry-After` and try again (three times).

| Error | Usually |
|:--|:--|
| 401 | the token expired or was revoked; or it has scopes and the settings' `api` is the site: run setup.mjs again |
| 403 | the account lacks a permission in the project: Browse, Create, Edit, Transition, Add comments, Create attachments |
| 403 "XSRF check failed" | the request carried a browser's user agent. Jira refuses such a POST whatever `X-Atlassian-Token` says, so the scripts send `JIRA_UA`, which names the tool (checked 2026-12-03). |
| 400 on create | a required field without a value (put it in `fields`), a field not on the create screen, a component or label the project refuses, or a parent that isn't allowed |
| 404 | the project key, the issue or the transition isn't there, or the account can't see it |
| no answer (`ENOTFOUND`, `ECONNRESET`) | the network, a proxy or VPN, or a site name that doesn't exist |
