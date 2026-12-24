/* ---------- working days: Monday to Friday, except the workspace's holidays. The server schedules with them too. ---------- */
const DAY = 864e5;
const at = date => Date.parse(date) / DAY + 3; // day 0 is a Monday
const weekday = date => ((at(date) % 7) + 7) % 7;
const isWeekend = date => weekday(date) > 4;

/* `off` is a Set of holiday dates. */
export const isWorkday = (date, off) => !isWeekend(date) && !off.has(date);
/* The number of a date when only working days count. A day off counts as the working day before it, or as the one after it for a start. */
export function workdayNo(date, off, isStart) {
  let n = Math.floor(at(date) / 7) * 5 + Math.min(weekday(date), 4);
  for (const h of off) if (h <= date && !isWeekend(h)) n--;
  return isStart && !isWorkday(date, off) ? n + 1 : n;
}
/* The date `n` working days after `date`. */
export function addWorkdays(date, n, off) {
  let ms = Date.parse(date);
  let day = date;
  while (n > 0) {
    ms += DAY;
    day = new Date(ms).toISOString().slice(0, 10);
    if (isWorkday(day, off)) n--;
  }
  return day;
}
