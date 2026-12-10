# shared/script

The plumbing every skill script uses, kept in one place so it can't drift between skills. No
packages; Node 18 or later.

`script.mjs`:

- `parseArgs(argv, { repeat, flags })`: `--key value`, `--key=value` and a bare `--flag`; the rest
  is positional. A repeated key keeps its last value, or collects an array with `repeat`. Keys in
  `flags` never take a value. legacy-redirects, source-parity and apply-starter collect repeats
  (`--list`, `--url`, `--legacy`); the others keep the last value. A bare flag takes the next word
  as its value unless that word starts with `--`, so put positionals first, or list the key in
  `flags`.
- `isMain(import.meta.url)`: whether the module is the script node was started with, also when it
  was started through a symlink or junction.
- `pool(items, size, fn)`: `fn(item, index)`, at most `size` at a time, results in the items' order.
  After an error no new item starts.
- `run(main)`: an error prints as one line and exits with code 1.
- `DESKTOP_UA`, `MOBILE_UA`: the browser the requests present themselves as, Chrome 158 (the stable
  version on 2026-12-02) in the reduced form Chrome sends. Bump the version in `script.mjs` when it
  gets old. Not for Jira: review-rounds sends its own `JIRA_UA`, because Jira Cloud refuses a POST
  sent with a browser's user agent.

`token.mjs`:

- `loadToken({ optional, admin, dir })`: the sign-in token, from `DA_TOKEN`, the file
  `DA_TOKEN_FILE` names, `~/.aem/da-token.json` (da-auth-helper) or `.hlx/.da-token.json` in `dir`
  (aem content). With `admin`, also `~/.aem/ims-token.json`, the admin API login of
  aem-project-management's auth, which works on admin.hlx.page only, as an `x-auth-token` header.
  A token that expires within two minutes (`EXPIRY_MARGIN`) is passed over, and so is a file that
  can't be read. Without a token: `null` with `optional`, else an error that says how to sign in and
  never contains a token.
- `SIGN_IN`: the sign-in command, with its output sent to `/dev/null`.

The starter kit's checks (`migration-kickoff/templates/checks/`) are copied into client projects,
where this folder doesn't exist, so they keep their own `parseArgs` and `pool`, and send
Playwright's own user agent.

Tests: `node --test adobe-eds-skills/shared/script/*.test.mjs`.
