/* Tasks with due dates as an iCalendar feed (RFC 5545). */
const esc = s => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const stamp = ts => new Date(ts).toISOString().replace(/[-:]|\.\d+/g, '');
/* Lines are at most 75 bytes; the rest goes on lines that start with a space. */
function fold(line) {
  const out = [];
  let cur = '';
  let n = 0;
  for (const c of line) {
    const size = Buffer.byteLength(c);
    if (n + size > 74) {
      out.push(cur);
      cur = '';
      n = 0;
    }
    cur += c;
    n += size;
  }
  return [...out, cur].join('\r\n ');
}
export function toIcs(name, tasks, urlOf) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Slate//EN',
    `X-WR-CALNAME:${esc(name)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const t of tasks)
    lines.push(
      'BEGIN:VEVENT',
      `UID:${t.id}@slate`,
      `DTSTAMP:${stamp(t.updated)}`,
      `DTSTART;VALUE=DATE:${t.due.replace(/-/g, '')}`,
      `SUMMARY:${esc(`${t.key} ${t.title}`)}`,
      `DESCRIPTION:${esc(t.projectName)}`,
      `URL:${urlOf(t.key)}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
