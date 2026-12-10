// Render a Markdown document to PDF, with the brand's logo, colours and team credit. The renderer,
// its template, the brands and the fonts are shared by the migration skills: see
// ../../shared/pdf/README.md. import-lint's report sets brand: none in its front matter.
//
// usage: node render-pdf.mjs <file.md> [<file.pdf>] [--brand <name>] [--paper us-letter|a4]
//          [--no-contents] [--break-sections] [--png]
import { cli } from '../../shared/pdf/render.mjs';

cli(process.argv.slice(2));
