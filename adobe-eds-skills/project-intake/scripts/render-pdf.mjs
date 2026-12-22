// Render a Markdown document to PDF, with the brand's logo, colours and team credit. The renderer,
// its template, the brands and the fonts are shared by the migration skills: see
// ../../shared/pdf/README.md. After it renders, it prints the work plan's check
// (lib/plan-check.mjs): a warning for each line that leaves a point open outside the lists that ask
// it, or says whether the work fits the weeks, and last how many there are. The warnings never stop
// the render.
//
// usage: node render-pdf.mjs <file.md> [<file.pdf>] [--brand <name>] [--paper us-letter|a4]
//          [--no-contents] [--break-sections] [--png]
//   writes the PDF beside the Markdown (or to <file.pdf>), and with --png page images to
//   <name>-pages/
import fs from 'node:fs';
import { cli, FLAGS } from '../../shared/pdf/render.mjs';
import { parseArgs } from '../../shared/script/script.mjs';
import { planCheck, planReport } from './lib/plan-check.mjs';

const argv = process.argv.slice(2);
cli(argv);
const [md] = parseArgs(argv, { flags: FLAGS }).pos;
console.log(planReport(planCheck(fs.readFileSync(md, 'utf8'))));
