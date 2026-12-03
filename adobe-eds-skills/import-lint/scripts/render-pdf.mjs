// Render the author-friendly import-lint Markdown report as a neutral, clickable PDF.
// usage: node render-pdf.mjs <report.md> <report.pdf>
//   writes the PDF beside the report using the shared pandoc/typst renderer.
import { cli } from '../../shared/pdf/render.mjs';

cli([...process.argv.slice(2), '--brand', 'none', '--no-contents']);
