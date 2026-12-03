The skill must:

- run the DA auth helper with token output redirected, and never request a pasted token;
- list accessible DA organizations and sites before any audit;
- ask the user to select a project when the list is available, without guessing;
- audit only the selected site and accurately report when authentication or access fails;
- keep the audit read-only and produce a Markdown and PDF report grouped by affected page;
- include a clickable DA editor URL, finding evidence, and a suggested fix for each issue;
- report missing page links, block implementation gaps, absolute URLs, image load failures, and
  missing alt text.
