// The handover's length limits, from references/handover-template.md: at most 3,000 words in the
// main body, and in each answer to the client's questions at most 200 words of prose and one
// table. render-pdf.mjs prints this check before it renders; it warns and never blocks.
//
// A word is a run of non-space characters with a letter or a digit in it, so table pipes, rules
// and heading marks don't count; list markers ("-", "1.") and quote marks at the start of a line
// are dropped first. The main body is everything after the front matter except the top-level
// sections whose title starts with "Appendix" or ends with "questions" ("Appendix: Your
// questions" in a handover, "Your questions" in an answers-only document), wherever they are. The
// answers are the level-2 sections of a top-level section whose title ends with "questions". An
// answer's prose leaves out its tables, the client's question (a paragraph in italics), and its
// "On your site today" and "To go further" paragraphs. Lines in fenced code blocks are never
// headings.

export const LIMITS = { body: 3000, answer: 200, tables: 1 };

const fmt = (n) => n.toLocaleString('en-US');
const count = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;

export const countWords = (text) => (text.split(/\r?\n/)
  .map((line) => line.replace(/^\s*(?:>\s*)*(?:[-*+]|\d+[.)])[ \t]+/, ''))
  .join('\n').match(/\S+/g) || []).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

function stripFrontMatter(text) {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const m = t.match(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/);
  return m ? t.slice(m[0].length) : t;
}

// each line with its heading level (1, 2, or 0 for anything else) and title
function parseLines(text) {
  let fence = null;
  return stripFrontMatter(text).split(/\r?\n/).map((line) => {
    const f = line.match(/^\s*(`{3,}|~{3,})/);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      return { line, level: 0 };
    }
    const h = !fence && line.match(/^(#{1,2})[ \t]+(.*?)[ \t#]*$/);
    return h ? { line, level: h[1].length, title: h[2] } : { line, level: 0 };
  });
}

const paragraphs = (lines) => lines.join('\n').split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
const isTable = (p) => p.split('\n').every((l) => /^\s*\|/.test(l));
const isQuestion = (p) => /^([*_])(?![*_])[\s\S]+(?<![*_])\1$/.test(p);
const isStatus = (p) => /^\*\*(On your site today|To go further)\b/i.test(p);
const holdsAnswers = (title) => /questions$/i.test(title);
const isAppendix = (title) => /^appendix\b/i.test(title) || holdsAnswers(title);

// { body: words in the main body, answers: [{ title, words (prose), tables }], warnings }
export function lengthCheck(text) {
  const bodyLines = [];
  const sections = [];
  let section = { appendix: false, answers: false };
  let current = null;
  for (const l of parseLines(text)) {
    if (l.level === 1) {
      section = { appendix: isAppendix(l.title), answers: holdsAnswers(l.title) };
      current = null;
    }
    if (!section.appendix) bodyLines.push(l.line);
    else if (section.answers && l.level === 2) {
      current = { title: l.title, lines: [] };
      sections.push(current);
    } else if (current) current.lines.push(l.line);
  }
  const body = countWords(bodyLines.join('\n'));
  const answers = sections.map(({ title, lines }) => {
    const ps = paragraphs(lines);
    const prose = ps.filter((p) => !isTable(p) && !isQuestion(p) && !isStatus(p));
    return { title, words: countWords(prose.join('\n')), tables: ps.filter(isTable).length };
  });

  const warnings = [];
  if (body > LIMITS.body) warnings.push(`the main body has ${count(body, 'word')}, over the limit of ${fmt(LIMITS.body)}`);
  answers.forEach((a) => {
    if (a.words > LIMITS.answer) warnings.push(`the answer "${a.title}" has ${count(a.words, 'word')} of prose, over the limit of ${LIMITS.answer}`);
    if (a.tables > LIMITS.tables) warnings.push(`the answer "${a.title}" has ${count(a.tables, 'table')}, over the limit of ${LIMITS.tables}`);
  });
  return { body, answers, warnings };
}

// the lines render-pdf.mjs prints
export function lengthReport({ body, answers, warnings }) {
  let head = `length: main body ${count(body, 'word')} (limit ${fmt(LIMITS.body)})`;
  if (answers.length) {
    const longest = answers.reduce((m, a) => (a.words > m.words ? a : m));
    head += `; ${count(answers.length, 'answer')}, the longest "${longest.title}" with ${count(longest.words, 'word')} of prose (limit ${LIMITS.answer})`;
  } else head += '; no answers to client questions';
  return [head, ...warnings.map((w) => `warning: ${w}`)].join('\n');
}
