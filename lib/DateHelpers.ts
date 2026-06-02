// Dates flow through the engine as integer day-serials (days since 1970-01-01,
// UTC) so week math is plain `+7`. A serial round-trips a local calendar date
// via `Date.UTC(y, m, d)`, sidestepping timezone drift.

const MS_DAY = 86400000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function toSerial(d: Date): number {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_DAY);
}

export function fromSerial(serial: number): Date {
  return new Date(serial * MS_DAY);
}

// Monday of the week containing `d` (ISO weeks: Mon..Sun).
export function mondaySerial(d: Date): number {
  const dow = (d.getDay() + 6) % 7;
  return toSerial(d) - dow;
}

// "Jun 1" — month abbrev + day-of-month.
export function fmtDate(serial: number): string {
  if (!Number.isFinite(serial)) return "";
  const d = fromSerial(Math.round(serial));
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
