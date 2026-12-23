/* ---------- CSV that spreadsheets open correctly ---------- */
const cell = v => {
  let s = String(v ?? '');
  // A spreadsheet would run text that starts like a formula.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/* The mark at the start makes Excel read it as UTF-8. */
export const toCsv = rows => '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
