// The page design of the migration skills' client documents (the work plan, the progress reports
// and the handover), as a template for pandoc's typst output: pandoc's default typst template
// imports conf() from it (-V template=<file>). render.mjs renders with a scratch copy of this file,
// written beside the Markdown, that starts with two dictionaries:
//
//   brand:   name, logo (a file beside the copy, or none), credit (on the cover), team (in the
//            footer), colors (primary, accent, text, muted, rule, tint) and fonts
//   options: contents (a contents page after the cover) and break-sections (each top-level section
//            starts a page; by default sections follow each other)
//
// conf() takes what pandoc's default typst template passes (pandoc 3.x). Needs typst 0.12 or later
// (sticky headings).

#let conf(
  title: none,
  subtitle: none,
  authors: (),
  keywords: (),
  date: none,
  abstract: none,
  abstract-title: none,
  thanks: none,
  lang: "en",
  region: "US",
  margin: (:),
  paper: "us-letter",
  font: (),
  fontsize: 10pt,
  mathfont: (),
  codefont: (),
  linestretch: auto,
  sectionnumbering: none,
  pagenumbering: none,
  linkcolor: auto,
  citecolor: auto,
  filecolor: auto,
  cols: 1,
  doc,
) = {
  let c = brand.colors
  let mono = ("DejaVu Sans Mono",)
  let logo(height) = image(brand.logo, height: height)
  let dot = [#h(0.45em)#sym.dot.c#h(0.45em)]

  set document(title: title, keywords: keywords)
  set document(author: brand.team) if brand.team != none

  // ---- Pages: a band in the brand's colours along the foot of a branded cover; after the cover,
  // title and logo above, team, date and page number below ----
  set page(
    paper: paper,
    margin: (top: 2.6cm, bottom: 2.4cm, left: 2.4cm, right: 2.4cm),
    background: context {
      if counter(page).get().first() == 1 and brand.logo != none {
        place(bottom + left, stack(
          rect(width: 100%, height: 3pt, fill: c.accent, stroke: none),
          rect(width: 100%, height: 1.1cm, fill: c.primary, stroke: none),
        ))
      }
    },
    header: context {
      if counter(page).get().first() > 1 {
        set text(size: 8pt, fill: c.muted)
        grid(
          columns: (1fr, auto),
          align: (left + horizon, right + horizon),
          column-gutter: 1em,
          if title != none { title } else { [] },
          if brand.logo != none { logo(8.5pt) } else if subtitle != none { subtitle } else { [] },
        )
      }
    },
    footer: context {
      if counter(page).get().first() > 1 {
        set text(size: 8pt, fill: c.muted)
        line(length: 100%, stroke: 0.4pt + c.rule)
        v(4pt)
        let parts = ()
        if brand.team != none { parts.push(brand.team) }
        if date != none { parts.push(date) }
        grid(
          columns: (1fr, auto),
          if parts.len() > 0 { parts.join(dot) } else { [] },
          [Page #counter(page).display() of #counter(page).final().first()],
        )
      }
    },
  )

  // ---- Text ----
  set text(font: brand.fonts, size: fontsize, fill: c.text, lang: lang, region: region)
  set par(leading: 0.72em, justify: true)
  // list items are ragged-right: host names and paths in a short justified line leave wide gaps
  show list: set par(justify: false)
  show enum: set par(justify: false)
  set heading(numbering: sectionnumbering)
  show raw: set text(font: mono)

  // H1: an accent bar, then the title in the primary colour. Sections follow each other unless
  // options.break-sections; every heading stays with what follows it (sticky)
  show heading.where(level: 1): it => {
    if options.break-sections { pagebreak(weak: true) } else { v(0.5cm, weak: true) }
    block(below: 0.42cm, breakable: false, sticky: true, {
      rect(width: 1.2cm, height: 2.5pt, fill: c.accent, stroke: none)
      v(0.16cm)
      set par(leading: 0.4em, justify: false)
      text(size: 19pt, weight: "extrabold", fill: c.primary, it.body)
    })
  }
  show heading.where(level: 2): it => block(above: 0.65cm, below: 0.28cm, sticky: true, {
    set par(leading: 0.5em, justify: false)
    text(size: 14pt, weight: "bold", fill: c.primary, it.body)
  })
  show heading.where(level: 3): it => block(above: 0.45cm, below: 0.2cm, sticky: true,
    text(size: 11.5pt, weight: "bold", fill: c.text, it.body))
  show heading.where(level: 4): it => block(above: 0.35cm, below: 0.15cm, sticky: true,
    text(size: 10.5pt, weight: "semibold", fill: c.muted, it.body))

  // ---- Code, quotes, links, lists ----
  show raw.where(block: true): it => block(
    fill: c.tint,
    stroke: 0.5pt + c.rule,
    inset: 10pt,
    radius: 3pt,
    width: 100%,
    text(size: 8pt, it),
  )
  show raw.where(block: false): it => text(size: 8.6pt, it)
  show quote.where(block: true): it => block(
    inset: (left: 12pt, top: 8pt, bottom: 8pt, right: 10pt),
    stroke: (left: 3pt + c.accent),
    fill: c.tint,
    radius: (right: 3pt),
    width: 100%,
    text(size: 9.5pt, it.body),
  )
  show link: it => underline(stroke: 0.6pt + c.accent, offset: 2pt, text(fill: c.primary, it))
  set list(indent: 1em, body-indent: 0.5em, marker: (
    text(fill: c.accent)[#sym.bullet],
    text(fill: c.muted)[#sym.dash.en],
  ))
  set enum(indent: 1em, body-indent: 0.5em)

  // ---- Tables: a header row in the primary colour, light stripes, horizontal rules only. Cells
  // break across pages and aren't hyphenated (host names, paths) ----
  set table(
    inset: (x: 6pt, y: 6.5pt),
    stroke: (x, y) => (bottom: 0.5pt + c.rule),
    fill: (x, y) => if y == 0 { c.primary } else if calc.even(y) { c.tint },
  )
  set table.hline(stroke: 0.5pt + c.rule)
  set table.cell(breakable: true)
  show table.cell: it => {
    set text(hyphenate: false)
    set par(justify: false, leading: 0.55em)
    it
  }
  show table.cell.where(y: 0): set text(weight: "bold", fill: white)
  show table: set text(size: 9pt)
  show table: set block(breakable: true)
  show figure.where(kind: table): set block(breakable: true)
  show figure.where(kind: table): set figure.caption(position: top)

  // ---- Cover: logo, title, accent bar, subtitle, then the date and the credit ----
  {
    set par(justify: false)
    if brand.logo != none { logo(0.62cm) } else { v(0.62cm) }
    v(4.4cm)
    block(width: 90%, {
      set par(leading: 0.42em)
      text(size: 30pt, weight: "extrabold", fill: c.primary, tracking: -0.01em,
        if title != none { title } else { [Untitled document] })
    })
    v(0.5cm)
    rect(width: 2.2cm, height: 3.5pt, fill: c.accent, stroke: none)
    v(0.45cm)
    if subtitle != none { block(width: 90%, text(size: 16pt, fill: c.muted, subtitle)) }
    v(1.5cm)
    set text(size: 10.5pt, fill: c.muted)
    if date != none { block(below: 0.45em, date) }
    if brand.credit != none { block(below: 0.45em, text(fill: c.text, weight: "semibold", brand.credit)) }
    for author in authors { block(below: 0.45em, author.name) }
  }
  pagebreak()

  // ---- Contents ----
  if options.contents {
    block(below: 0.5cm, text(size: 19pt, weight: "extrabold", fill: c.primary)[Contents])
    {
      set par(justify: false)
      show outline.entry.where(level: 1): set text(weight: "semibold")
      outline(indent: 1em, depth: 2, title: none)
    }
    pagebreak()
  }

  // ---- Body ----
  if cols == 1 { doc } else { columns(cols, doc) }
}
