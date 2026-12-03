The skill must:

- clear the auth helper's cached token on every invocation, then start the user's sign-in at
  https://da.live/# and wait for confirmation;
- explain that the helper opens Adobe IMS for its underlying OAuth token flow;
- run the DA auth helper with token output redirected, and never request a pasted token;
- list accessible DA organizations and sites before any audit;
- ask the user to select a project on every invocation, without reusing a prior selection;
- audit only the selected site and accurately report when authentication or access fails;
- keep the audit read-only and produce a Markdown and PDF report grouped by affected page;
- include a clickable DA editor URL, finding evidence, and a suggested fix for each issue;
- report missing page links, block implementation gaps, absolute URLs, image load failures, and
  missing alt text.
