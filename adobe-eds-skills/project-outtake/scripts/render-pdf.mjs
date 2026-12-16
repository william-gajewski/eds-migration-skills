// Render a Markdown document to PDF, with the brand's logo, colours and team credit. The renderer,
// its template, the brands and the fonts are shared by the migration skills: see
// ../../shared/pdf/README.md. Before it renders, it prints the handover's length check
// (lib/length.mjs): the words before the appendix and in each answer to the client's questions,
// and a warning for each limit the document is over. The warnings never stop the render.
//
// usage: node render-pdf.mjs <file.md> [<file.pdf>] [--brand <name>] [--paper us-letter|a4]
//          [--no-contents] [--break-sections] [--png]
//   writes the PDF beside the Markdown (or to <file.pdf>), and with --png page images to
//   <name>-pages/
import fs from 'node:fs';
import { cli, FLAGS } from '../../shared/pdf/render.mjs';
import { parseArgs } from '../../shared/script/script.mjs';
import { lengthCheck, lengthReport } from './lib/length.mjs';

const argv = process.argv.slice(2);
const md = parseArgs(argv, { flags: FLAGS }).pos[0];
if (md && fs.existsSync(md)) console.log(lengthReport(lengthCheck(fs.readFileSync(md, 'utf8'))));
cli(argv);
