/**
 * Today's date as YYYY-MM-DD in the viewer's own time zone.
 *
 * Use this instead of `new Date().toISOString().slice(0, 10)`: toISOString() gives the UTC date, which
 * is a day behind (east of UTC, such as Lagos) or ahead (west of UTC) for part of every day.
 */
export function todayISO(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
