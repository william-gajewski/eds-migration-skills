# shared/urls

Paths and URL lists for a migration to Edge Delivery Services, used by `legacy-redirects`
(`renamed.mjs`, `build.mjs`) and `source-parity` (`seo.mjs`). No packages; Node 18 or later.

- `docPath`, `servedPath`, `edsPath`: the path the import gives a legacy URL (`/About_Us.html` is
  `/about-us`, `/News/` is the folder page `/news/`), from Experience Modernization Agent's stated
  rule and the platform's document names.
- `isPagePath`, `docFile`, `isPageUrl`: whether a path can be a page here, the DA document behind
  it, and pages versus files.
- `readRows`, `pick`, `extractUrls`: tables in whatever form they arrive (CSV, TSV, JSON, a DA
  sheet, a Markdown table from a chat) and the URLs in any text.
- `readRenamed`, `renamedIndex`, `sortSources`, `ourPathFor`, `legacyUrlFor`: our path for a
  legacy URL and back, through legacy-redirects' `sources` and renamed-URL file.

Delivery matches paths exactly (checked on an aem.live site, 2026-12-01): `/x.html`, `/X` and `/x/`
answer 404 where `/x` is a page. Keep paths as written when comparing them; `decodePath` only
decodes.

Tests: `node --test adobe-eds-skills/shared/urls/urls.test.mjs`.
