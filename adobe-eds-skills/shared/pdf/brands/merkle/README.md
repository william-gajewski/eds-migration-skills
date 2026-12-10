# Merkle brand

The default brand of the client documents. They show Merkle's logo and colours, and credit the
Adobe Drago Team: "Prepared by the Adobe Drago Team" on the cover, and the team's name in every
later page's footer.

## Where it comes from

Merkle's brand guidelines aren't public, so this kit was built from merkle.com on 2026-11-29. Swap
in the files from Merkle's brand portal when we have them: replace `logo.svg` and edit
`brand.json`. No code changes are needed.

| Item | Source |
|:--|:--|
| `logo.svg` | the site header's full logo for light backgrounds, `https://assets.merkle.com/is/content/merkle/merkle-full-logo-lt-1` (SVG, 142 x 18) |
| `primary` #12295D, `accent` #F23A1D | the two colours in that logo |
| `text` #323232, `muted` #60607D, `rule` #D6D6DF, `tint` #F2F2F4 | colours in the site's stylesheets |
| Figtree | stands in for Proxima Nova, the site's typeface, which is commercial and can't be committed |

The site's stylesheets mostly use #040E4B and #DD3039, not the logo's colours. Check the palette
against the official guidelines.

## Not included

- The "a dentsu company" endorsement shown in the site's footer
  (`https://assets.merkle.com/is/content/merkle/dentsucompany`). Add it only if the guidelines ask
  for it on documents.
- Since 12 May 2026, dentsu serves its local Australian and New Zealand clients as dentsu, not
  Merkle. Merkle continues there only for global and regional clients. For local clients in those
  countries, render with another brand or `none`.
