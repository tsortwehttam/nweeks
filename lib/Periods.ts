export const PERIODS = ["day", "wk", "mo", "qtr", "yr"] as const;
export type Period = (typeof PERIODS)[number];

// One model = one weekly grid. Every other cadence is expressed as a count of
// weeks so monthly/quarterly/annual thinking maps cleanly onto weeks.
// A year is held at exactly 52 weeks, so a month is 52/12 weeks (~4.333).
export const WEEKS_PER: Record<Period, number> = {
  day: 1 / 7,
  wk: 1,
  mo: 52 / 12,
  qtr: 13,
  yr: 52,
};

const ALIASES: Record<string, Period> = {
  d: "day",
  day: "day",
  days: "day",
  w: "wk",
  wk: "wk",
  wks: "wk",
  week: "wk",
  weeks: "wk",
  mo: "mo",
  mos: "mo",
  month: "mo",
  months: "mo",
  q: "qtr",
  qtr: "qtr",
  quarter: "qtr",
  quarters: "qtr",
  y: "yr",
  yr: "yr",
  yrs: "yr",
  year: "yr",
  years: "yr",
};

export function resolvePeriod(word: string): Period | null {
  return ALIASES[word.toLowerCase()] ?? null;
}

export function weeksPer(period: Period): number {
  return WEEKS_PER[period];
}
