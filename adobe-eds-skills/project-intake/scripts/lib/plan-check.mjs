// What a work plan's text shouldn't say, from references/plan-template.md: a point left open outside
// the lists that ask it ("as decided", "as the open scope questions settle", "to confirm", an
// assumption, a deliverable "if it moves"), a row of what we need from the client that is also a
// numbered question, and a verdict on whether the work fits the dated weeks. render-pdf.mjs prints
// this check after it renders; it warns and never blocks.
//
// The text is read as the client sees it: front matter, HTML comments, headings and fenced code are
// left out, and a sentence wrapped over several lines is read whole. Open points belong in the
// sections titled "Open scope questions", "Questions" and "What we need from ...". A verdict belongs
// in none.

// where a line leaves its point to a question, or to later
const LEFT_OPEN = [
  /\bquestions? \d+/i,
  /\b(?:as|in|by|per|from) (?:in )?(?:the )?open (?:scope )?questions?\b/i,
  /\b(?:open|scope|first|next) questions? (?:above |below )?(?:settles?|decides?|sets?|adds?|answers?|confirms?)\b/i,
  /\bscope answers?\b/i,
  // "as agreed with the client's IT team" says who agreed, so it's a fact
  /\bas (?:decided|agreed|settled|answered)\b(?=\s*(?:[.,;:|()]|$))/i,
  // "we ask IT to confirm the address" is something we do
  /\bto confirm\b(?=\s*(?:[.,;:|)]|$))/i,
  /\bto be (?:confirmed|decided|determined|settled)\b/i,
  /\bTB[CD]\b/,
  /\bassum(?:e|es|ed|ing|ptions?)\b/i,
];
// a phase whose deliverables wait for an answer: "on the new site, if it moves; otherwise linked"
const CONDITIONAL = [
  /\b(?:if|whether|either|otherwise|unless|depending)\b/i,
  /\bor (?:linked|kept|left|moved|rebuilt|embedded|connected|replaced)\b/i,
];
const NUMBERED = [/\bquestions? \d+/i];
const VERDICT = [
  /\bfit(?:s|ting)?\b[^.;|]{0,80}\b(?:weeks?|dates?|dated|timeline|schedule)\b/i,
  /\b(?:weeks?|dates?|timeline|schedule)\b[^.;|]{0,80}\bfit(?:s|ting)?\b/i,
  /\bweeks?\b[^.;|]{0,40}\benough\b/i,
];

const WHY = {
  open: 'leaves a point open in the body: say what the plan works with, and ask the point once, in its list',
  twice: 'is also a question: keep it in one list',
  verdict: 'says whether the work fits: that goes in your reply',
};

const sectionOf = (title) => {
  if (/^(?:open )?(?:scope )?questions\b/i.test(title)) return 'questions';
  if (/^what we need\b/i.test(title)) return 'needs';
  return /^project plan\b/i.test(title) ? 'plan' : 'body';
};

// The text's paragraphs, list items and table rows, each with its section and the lines it's on.
// What the client doesn't see is blanked first, so the line numbers stay the file's.
function blocks(text) {
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  const lines = text.replace(/\r\n/g, '\n')
    .replace(/^\s*---\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?=\n|$)/, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .split('\n');
  const out = [];
  let section = 'body';
  let level = 0;
  let current = null;
  let fence = null;
  lines.forEach((line, i) => {
    const mark = (line.match(/^\s*(`{3}|~{3})/) || [])[1];
    const heading = !fence && !mark && line.match(/^(#{1,6})[ \t]+(.*?)[ \t#]*$/);
    if (mark && !fence) fence = mark;
    else if (mark === fence) fence = null;
    // a heading inside a list's section ("### For IT") stays in it
    if (heading && (sectionOf(heading[2]) !== 'body' || heading[1].length <= level || section === 'plan')) {
      section = sectionOf(heading[2]);
      level = heading[1].length;
    }
    if (mark || fence || heading || !line.trim()) {
      current = null;
      return;
    }
    if (!current || /^\s*(?:\||[-*+][ \t]|\d+[.)][ \t])/.test(line)) {
      current = { section, text: '', starts: [] };
      out.push(current);
    }
    current.starts.push({ at: current.text.length, line: i + 1 });
    current.text += `${line.trim().replace(/\s+/g, ' ')} `;
  });
  return out;
}

// the match with a few words on each side
function quote(text, at, length) {
  const from = at > 45 ? text.indexOf(' ', at - 45) + 1 : 0;
  const end = at + length + 30;
  const to = end < text.length ? Math.max(text.lastIndexOf(' ', end), at + length) : text.length;
  return `${from > 0 ? '...' : ''}${text.slice(from, to).trim()}${to < text.length ? '...' : ''}`;
}

// [{ line, quote, why }], in the plan's order; at most one of each kind for a paragraph, item or row
export function planCheck(text) {
  return blocks(text).flatMap((b) => {
    const first = (patterns) => patterns.map((p) => b.text.match(p)).filter(Boolean)
      .sort((x, y) => x.index - y.index)[0];
    const row = b.section === 'plan' && b.text.startsWith('|');
    return [
      ['body', 'plan'].includes(b.section) && [first(row ? [...LEFT_OPEN, ...CONDITIONAL] : LEFT_OPEN), WHY.open],
      b.section === 'needs' && [first(NUMBERED), WHY.twice],
      [first(VERDICT), WHY.verdict],
    ].filter((x) => x && x[0]).map(([m, why]) => ({
      line: b.starts.findLast((s) => s.at <= m.index).line, quote: quote(b.text, m.index, m[0].length), why,
    }));
  });
}

// the lines render-pdf.mjs prints; the count comes last, where a cut-off output still shows it
export function planReport(found) {
  if (!found.length) return 'check: no point left open in the body, and no verdict on the weeks';
  return [
    ...found.map((f) => `warning: line ${f.line}, "${f.quote}" ${f.why}`),
    `check: ${found.length} ${found.length === 1 ? 'thing' : 'things'} to fix in the plan, then render again`,
  ].join('\n');
}
