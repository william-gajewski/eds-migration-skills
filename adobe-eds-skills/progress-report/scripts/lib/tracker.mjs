// PROGRESS.md, the progress tracker project-intake writes (its references/progress-template.md): the
// tables under its "## " headings. A heading with "milestone" in it holds the client's milestones,
// one with "waiting" what the client owes, and any other is a phase with its deliverables. A row
// needs a Status column; the status is the cell's first words ("Pending: promised for Nov 6" is
// pending), and one that isn't in STATUSES is listed in `problems` with its line.

export const STATUSES = [
  'not started', 'in progress', 'in review', 'done', 'blocked', 'dropped', // deliverables and milestones
  'open', 'pending', 'resolved', // what the client owes
  'received', 'not needed', // the same, in trackers written before 2026-12-22: both are resolved
];

export const stripComments = (t) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');

export function parseTracker(text) {
  const sections = [];
  const problems = [];
  let cur = null;
  let header = null;
  stripComments(text).split('\n').forEach((line, i) => {
    const h = line.match(/^##\s+(.+?)\s*#*\s*$/);
    if (h) {
      const title = h[1].trim();
      let kind = 'phase';
      if (/milestone/i.test(title)) kind = 'milestones';
      else if (/waiting/i.test(title)) kind = 'waiting';
      cur = { title, kind, rows: [] };
      sections.push(cur);
      header = null;
      return;
    }
    if (!/^\s*\|/.test(line)) { header = null; return; }
    if (!cur) return;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
    if (cells.every((c) => /^:?-+:?$/.test(c))) return;
    if (!header) { header = cells.map((c) => c.toLowerCase()); return; }
    const row = {};
    header.forEach((k, j) => { row[k] = cells[j] ?? ''; });
    if (!('status' in row)) return;
    const raw = row.status;
    const norm = raw.toLowerCase().replace(/[*_`]/g, '').trim();
    const status = STATUSES.find((s) => norm === s || norm.startsWith(`${s} `) || norm.startsWith(`${s}:`) || norm.startsWith(`${s},`)) || norm;
    if (!STATUSES.includes(status)) problems.push(`line ${i + 1}: "${raw}" isn't a status this skill knows (${STATUSES.join(', ')})`);
    cur.rows.push({
      item: cells[0], status, raw, updated: row.updated || '', target: row.target || '', needs: row.needs || row['needed for'] || '', evidence: row.evidence || row.notes || row.source || '', asked: row.asked || '', from: row['from (role)'] || row.from || '',
    });
  });
  return { sections: sections.filter((s) => s.rows.length), problems };
}
