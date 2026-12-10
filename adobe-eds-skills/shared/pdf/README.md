# PDF renderer, template and brands

The client documents of project-intake (the work plan), progress-report (the progress reports),
project-outtake (the handover) and review-rounds (the reply to a review round) are rendered here,
and so are team-availability's internal note and import-lint's author report. Each of those skills
has a `scripts/render-pdf.mjs` that calls `render.mjs`, so their commands didn't change. This folder
has no SKILL.md, so it isn't a skill.

| File | What it is |
|:--|:--|
| `render.mjs` | the renderer: pandoc turns the Markdown into typst with the template, and typst writes the PDF. It also checks the kit for the machine check (`checkKit`) |
| `render.test.mjs` | its tests; the one that runs pandoc is skipped where pandoc isn't installed |
| `template.typ` | the page design: cover, header and footer, headings, tables, lists, code. It follows pandoc's typst template interface (`conf()`) |
| `brands/<name>/brand.json` | a brand: its name, logo, cover credit, footer team name, colours and fonts |
| `fonts/` | the fonts every brand can use, with their licences |

It needs pandoc and typst 0.12 or later. It was tested with pandoc 3.12.1 and typst 0.15.1.

## A gap between pandoc and typst

pandoc's typst writer escapes a list marker at the start of a paragraph, but not at the start of a
table cell, a list item, a footnote, a definition or a link's text. There typst reads `1. `,
`- `, `+ `, `= ` or `/ ` as a list, a heading or a term: a table cell "1. Mobilize" turned into a
numbered list and wrapped onto two lines (pandoc 3.12.1, typst 0.15.1, checked 2026-12-02).
Escaping the Markdown (`1\. Mobilize`) doesn't help, because pandoc writes the same typst. So
`render.mjs` has pandoc read the Markdown into its JSON form, escapes those markers there
(`escapeMarkers`), and has pandoc write the typst from that. Write the Markdown as usual.

## Which brand a document gets

The first of these that's set:

1. `--brand <name>` on the command line;
2. `brand:` in the document's front matter;
3. `"brand"` in the project's `.migration/project.json`, found from the Markdown's folder up to the
   repository's root (migration-kickoff writes it);
4. `merkle`, the default (`DEFAULT_BRAND` in `render.mjs`).

`none` has no logo, no credit and neutral colours. Use it for an engagement that runs under the
platform vendor's name, or wherever we don't present as our own company. In front matter or
`--brand`, `false`, `no`, `off`, `null` and `~` also mean `none`. The renderer prints the brand it
used, and where that came from, after the PDF's path.

## brand.json

```json
{
  "name": "Merkle",
  "logo": "logo.svg",
  "credit": "Prepared by the Adobe Drago Team",
  "team": "Adobe Drago Team",
  "colors": { "primary": "#12295D", "accent": "#F23A1D", "text": "#323232",
              "muted": "#60607D", "rule": "#D6D6DF", "tint": "#F2F2F4" },
  "fonts": ["Figtree"]
}
```

- `logo`: an SVG (preferred), PNG or JPEG next to `brand.json`, for a white background. It sits at
  the top of the cover and in every later page's header. `null` for none.
- `credit`: the line under the date on the cover. `team`: the name in every later page's footer,
  and the PDF's author. `null` leaves them out.
- `colors`, all six as `#RRGGBB`:
  - `primary`: the title, headings and table header rows;
  - `accent`: the bars above the title and the top-level headings, the bullets, link underlines and
    the cover band;
  - `text`: the body text;
  - `muted`: the subtitle, header and footer;
  - `rule`: lines;
  - `tint`: table stripes and code blocks.

  `text` and `muted` need 4.5:1 contrast on white. Don't use `accent` for text unless it has
  that contrast too.
- `fonts`: the family for all text, first choice first. typst looks in `fonts/` and in the brand's
  own `fonts/` folder, if it has one. A family that isn't there falls back to typst's embedded
  fonts, so the machine check reports it. Code is set in DejaVu Sans Mono, which typst embeds.

To add a brand, add a folder with a `brand.json` and its logo. Run
`node ../../migration-kickoff/scripts/check-machine.mjs` to check it, then render a document with
`--brand <name> --png` and look at the page images.

## Fonts and licences

Only fonts whose licence allows redistribution go in `fonts/`, because every install of the plugin
copies them. Figtree 2.0.3 (SIL Open Font License 1.1, `fonts/figtree/OFL.txt`) comes from
github.com/erikdkennedy/figtree. A commercial typeface, Proxima Nova for one, can't be committed
here.
