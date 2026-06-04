import { Result, err, ok } from "./CoreTypings";
import { AggMode, Color, Expr, Qty, Row, Section, Sheet, Style, Value } from "./Types";
import { Period, weeksPer } from "./Periods";
import { FNS } from "./Functions";
import { COLOR_FNS, isColor, tint, toCss, toHex } from "./Colors";
import { PROJECTION_FORMS, WINDOW_FORMS, DISTRIBUTION_FORMS } from "./Forms";
import { applyScenario } from "./ScenarioUtils";
import { mondaySerial } from "./DateHelpers";

type Env = {
  rows: Map<string, Row>;
  cache: Map<string, number>;
  stack: Set<string>;
  anchor: number; // day-serial of week 0's Monday
};
// `value` is the current cell's number, in scope only for style expressions.
type Ctx = { w: number; since: number; value: number | null };

function asNum(v: Value): Result<number, string> {
  return isColor(v) ? err("expected a number, got a color") : ok(v);
}
function asColor(v: Value): Result<Color, string> {
  return isColor(v) ? ok(v) : err("expected a color, got a number");
}

function makeEnv(sheet: Sheet, anchor: number): Env {
  const rows = new Map<string, Row>();
  for (const r of sheet.rows) rows.set(r.name, r);
  return { rows, cache: new Map(), stack: new Set(), anchor };
}

function qtyScalar(q: Qty): number {
  return q.pct ? q.value / 100 : q.value;
}

// Period-denominated quantities collapse to a weekly flow (1000/mo -> ~230.77),
// which is what each weekly cell represents.
export function qtyToWeekly(q: Qty): number {
  return qtyScalar(q) / (q.period ? weeksPer(q.period) : 1);
}

type Source =
  | { kind: "empty" }
  | { kind: "rule"; expr: Expr; origin: number };

// A bare value at week w overrides only that cell. Otherwise the active rule is
// the most recent formula at or before week w, filling forward.
function sourceAt(row: Row, w: number): Source {
  const cells = row.cells;
  if (w < cells.length && cells[w].kind === "value") {
    const expr = (cells[w] as { expr: Expr }).expr;
    return { kind: "rule", expr, origin: w };
  }
  const lim = Math.min(w, cells.length - 1);
  for (let j = lim; j >= 0; j -= 1) {
    const c = cells[j];
    if (c.kind === "formula") return { kind: "rule", expr: c.expr, origin: j };
  }
  return { kind: "empty" };
}

// The expression actually driving a cell (its bare value or the rule filling
// forward into it), exposed so exporters can transcribe it to other formats.
export function activeExpr(row: Row, w: number): Expr | null {
  const src = sourceAt(row, w);
  return src.kind === "rule" ? src.expr : null;
}

function evalCell(env: Env, name: string, w: number): Result<number, string> {
  if (w < 0) return ok(0);
  const key = `${name}@${w}`;
  const cached = env.cache.get(key);
  if (cached !== undefined) return ok(cached);
  if (env.stack.has(key)) return err(`cycle detected at '${name}' week ${w}`);
  const row = env.rows.get(name);
  if (!row) return err(`unknown row '${name}'`);
  const src = sourceAt(row, w);
  env.stack.add(key);
  const r = src.kind === "empty" ? ok(0) : evalNum(env, src.expr, { w, since: w - src.origin, value: null });
  env.stack.delete(key);
  if (!r.ok) return r;
  env.cache.set(key, r.value);
  return ok(r.value);
}

// Most callers need a number; coerce and surface a clear error if a color leaks
// into arithmetic.
function evalNum(env: Env, expr: Expr, ctx: Ctx): Result<number, string> {
  const v = evalExpr(env, expr, ctx);
  return v.ok ? asNum(v.value) : v;
}

type PeriodValue = { value: number; period: Period | null };
type Pattern = "spread" | "front" | "mid" | "back";

function readQty(e: Expr): Result<Qty, string> {
  if (e.kind === "qty") return ok(e.qty);
  if (e.kind === "neg" && e.expr.kind === "qty") return ok({ ...e.expr.qty, value: -e.expr.qty.value });
  return err("projection arguments must be plain quantities (e.g. 1000/mo, +5%/mo, 20mo)");
}

// Primitives produce a value in their own cadence; how it lands on weeks is the
// distribution's job (default spread). `period` is the cadence to distribute by.
function projPeriodValue(name: string, args: Expr[], since: number): Result<PeriodValue, string> {
  if (name === "hold") {
    if (args.length !== 1) return err("hold(value) takes one argument");
    const q = readQty(args[0]);
    if (!q.ok) return q;
    return ok({ value: qtyScalar(q.value), period: q.value.period });
  }
  if (args.length < 2 || args.length > 3) return err(`${name}(start, rate, until?) takes 2-3 arguments`);
  const start = readQty(args[0]);
  if (!start.ok) return start;
  const rate = readQty(args[1]);
  if (!rate.ok) return rate;
  let until: Qty | null = null;
  if (args.length === 3) {
    const u = readQty(args[2]);
    if (!u.ok) return u;
    until = u.value;
  }
  const base = qtyScalar(start.value);
  const r = qtyScalar(rate.value);
  const cadence: Period = rate.value.period ?? start.value.period ?? "mo";
  const stepW = weeksPer(cadence);
  let steps = since / stepW;
  if (until) {
    const untilSteps = until.period ? (until.value * weeksPer(until.period)) / stepW : until.value;
    steps = Math.min(steps, untilSteps);
  }
  const grow = name === "linear" ? false : name === "grow" ? true : rate.value.pct;
  const value = grow ? base * (1 + r) ** steps : base + r * steps;
  return ok({ value, period: start.value.period });
}

// A spread projection advances by a constant per-week step, so its weekly cells
// form a recurrence: `mul` (geometric, grow/%-ramp) or `add` (arithmetic,
// linear/flat-ramp; `hold` is `add 0`). Exporters chain `prev <op> k` off the
// origin cell. Returns null when there's no clean recurrence — a `start, rate,
// until` cap, or non-quantity args — so callers fall back to static numbers.
export type ProjStep = { op: "mul" | "add"; k: number };

export function projStep(name: string, args: Expr[]): ProjStep | null {
  if (name === "hold") return args.length === 1 && readQty(args[0]).ok ? { op: "add", k: 0 } : null;
  if (args.length !== 2) return null; // `until` cap breaks the plain recurrence
  const start = readQty(args[0]);
  const rate = readQty(args[1]);
  if (!start.ok || !rate.ok) return null;
  const r = qtyScalar(rate.value);
  const stepW = weeksPer(rate.value.period ?? start.value.period ?? "mo");
  const geom = name === "linear" ? false : name === "grow" ? true : rate.value.pct;
  if (geom) return { op: "mul", k: (1 + r) ** (1 / stepW) };
  const wpm = start.value.period ? weeksPer(start.value.period) : 1;
  return { op: "add", k: r / (wpm * stepW) };
}

function isPeriodStart(w: number, wpm: number): boolean {
  const m = Math.round(w / wpm);
  for (const c of [m - 1, m, m + 1]) if (c >= 0 && Math.round(c * wpm) === w) return true;
  return false;
}

function isPeriodEnd(w: number, wpm: number): boolean {
  const m = Math.round((w + 1) / wpm);
  for (const c of [m - 1, m, m + 1]) if (c >= 1 && Math.round(c * wpm) === w + 1) return true;
  return false;
}

// The middle week of the period containing `w`: period m spans [round(m·wpm),
// round((m+1)·wpm)); its mid is the start plus half the period's week count.
function isPeriodMid(w: number, wpm: number): boolean {
  let m = Math.floor((w + 0.5) / wpm);
  while (Math.round(m * wpm) > w) m -= 1;
  while (Math.round((m + 1) * wpm) <= w) m += 1;
  const s = Math.round(m * wpm);
  const e = Math.round((m + 1) * wpm);
  return w === s + Math.floor((e - s) / 2);
}

// Which period (0-based) week `w` falls in, on the absolute week grid.
export function periodIndex(w: number, wpm: number): number {
  let m = Math.floor((w + 0.5) / wpm);
  while (Math.round(m * wpm) > w) m -= 1;
  while (Math.round((m + 1) * wpm) <= w) m += 1;
  return m;
}

function distribute(pattern: Pattern, pv: PeriodValue, w: number): number {
  if (pv.period === null) return pv.value;
  const wpm = weeksPer(pv.period);
  if (pattern === "spread" || wpm <= 1) return pv.value / wpm;
  if (pattern === "front") return isPeriodStart(w, wpm) ? pv.value : 0;
  if (pattern === "mid") return isPeriodMid(w, wpm) ? pv.value : 0;
  return isPeriodEnd(w, wpm) ? pv.value : 0;
}

// The thing being distributed: a bare period quantity or a projection primitive
// (kept at period scale). Anything else collapses to a period-less weekly value.
function evalPeriodValue(env: Env, expr: Expr, ctx: Ctx): Result<PeriodValue, string> {
  if (expr.kind === "qty") return ok({ value: qtyScalar(expr.qty), period: expr.qty.period });
  if (expr.kind === "call" && PROJECTION_FORMS.has(expr.name)) return projPeriodValue(expr.name, expr.args, ctx.since);
  const n = evalNum(env, expr, ctx);
  if (!n.ok) return n;
  return ok({ value: n.value, period: null });
}

function evalWindow(env: Env, name: string, args: Expr[], ctx: Ctx): Result<number, string> {
  if (args.length === 0 || args[0].kind !== "ref") {
    return err(`${name}(...) expects a row reference as its first argument`);
  }
  const ref = args[0];
  const base = ctx.w + ref.offset;
  const nums: number[] = [];
  for (let i = 1; i < args.length; i += 1) {
    const n = evalNum(env, args[i], ctx);
    if (!n.ok) return n;
    nums.push(Math.round(n.value));
  }
  if (name === "prev") {
    const k = nums[0] ?? 1;
    return evalCell(env, ref.name, base - k);
  }
  if (name === "delta") {
    const cur = evalCell(env, ref.name, base);
    if (!cur.ok) return cur;
    const prev = evalCell(env, ref.name, base - 1);
    if (!prev.ok) return prev;
    return ok(cur.value - prev.value);
  }
  let lo = 0;
  let hi = ctx.w;
  if (name !== "cumulative" && nums.length >= 1) {
    lo = base + nums[0];
    hi = base + (nums[1] ?? 0);
  }
  lo = Math.max(0, lo);
  if (hi < lo) return ok(0);
  const vals: number[] = [];
  for (let w = lo; w <= hi; w += 1) {
    const v = evalCell(env, ref.name, w);
    if (!v.ok) return v;
    vals.push(v.value);
  }
  if (name === "count") return ok(vals.length);
  if (name === "lowest") return ok(Math.min(...vals));
  if (name === "highest") return ok(Math.max(...vals));
  const total = vals.reduce((a, b) => a + b, 0);
  if (name === "avg") return ok(vals.length ? total / vals.length : 0);
  return ok(total);
}

function evalCond(env: Env, args: Expr[], ctx: Ctx): Result<Value, string> {
  for (let i = 0; i + 1 < args.length; i += 2) {
    const c = evalNum(env, args[i], ctx);
    if (!c.ok) return c;
    if (c.value !== 0 && !Number.isNaN(c.value)) return evalExpr(env, args[i + 1], ctx);
  }
  if (args.length % 2 === 1) return evalExpr(env, args[args.length - 1], ctx);
  return ok(0);
}

function evalExpr(env: Env, expr: Expr, ctx: Ctx): Result<Value, string> {
  if (expr.kind === "qty") return ok(qtyToWeekly(expr.qty));
  if (expr.kind === "color") return ok(expr.color);
  if (expr.kind === "builtin") {
    if (expr.name === "week") return ok(ctx.w);
    if (expr.name === "since") return ok(ctx.since);
    if (expr.name === "monday") return ok(env.anchor + 7 * ctx.w);
    return ctx.value === null ? err("'value' is only available in style expressions") : ok(ctx.value);
  }
  if (expr.kind === "ref") return evalCell(env, expr.name, ctx.w + expr.offset);
  if (expr.kind === "neg") {
    const r = evalNum(env, expr.expr, ctx);
    return r.ok ? ok(-r.value) : r;
  }
  if (expr.kind === "op") {
    const l = evalNum(env, expr.left, ctx);
    if (!l.ok) return l;
    const r = evalNum(env, expr.right, ctx);
    if (!r.ok) return r;
    const a = l.value;
    const b = r.value;
    if (expr.op === "+") return ok(a + b);
    if (expr.op === "-") return ok(a - b);
    if (expr.op === "*") return ok(a * b);
    if (expr.op === "^") return ok(a ** b);
    return ok(a / b);
  }
  // `cond` (and ternary sugar) returns its chosen branch's value, so a color may
  // flow through; every other function is numeric or color-valued.
  if (expr.name === "cond") return evalCond(env, expr.args, ctx);
  const colorFn = COLOR_FNS[expr.name];
  if (colorFn) {
    const argv: Value[] = [];
    for (const a of expr.args) {
      const r = evalExpr(env, a, ctx);
      if (!r.ok) return r;
      argv.push(r.value);
    }
    return colorFn(argv);
  }
  if (DISTRIBUTION_FORMS.has(expr.name)) {
    if (expr.args.length !== 1) return err(`${expr.name}(x) takes one argument`);
    const inner = expr.args[0];
    const pv = evalPeriodValue(env, inner, ctx);
    if (!pv.ok) return pv;
    const pat: Pattern =
      expr.name === "front" || expr.name === "atStart"
        ? "front"
        : expr.name === "mid" || expr.name === "atMid"
          ? "mid"
          : expr.name === "back" || expr.name === "atEnd"
            ? "back"
            : "spread";
    // A lump (front/mid/back) carries a whole period's amount, so a projection
    // inside it is sampled at the period index — its discrete per-period value —
    // not at the fractional landing week. (spread keeps the continuous sample.)
    if (pat !== "spread" && pv.value.period !== null && inner.kind === "call" && PROJECTION_FORMS.has(inner.name)) {
      const wpm = weeksPer(pv.value.period);
      const m = periodIndex(ctx.w, wpm) - periodIndex(ctx.w - ctx.since, wpm);
      const aligned = projPeriodValue(inner.name, inner.args, m * wpm);
      if (!aligned.ok) return aligned;
      return ok(distribute(pat, aligned.value, ctx.w));
    }
    return ok(distribute(pat, pv.value, ctx.w));
  }
  if (PROJECTION_FORMS.has(expr.name)) {
    const pv = projPeriodValue(expr.name, expr.args, ctx.since);
    if (!pv.ok) return pv;
    return ok(distribute("spread", pv.value, ctx.w));
  }
  if (WINDOW_FORMS.has(expr.name)) return evalWindow(env, expr.name, expr.args, ctx);
  const fn = FNS[expr.name];
  if (!fn) return err(`unknown function '${expr.name}'`);
  const argv: number[] = [];
  for (const a of expr.args) {
    const r = evalNum(env, a, ctx);
    if (!r.ok) return r;
    argv.push(r.value);
  }
  return ok(fn(argv));
}

export type CellStyle = { fg: string | null; bg: string | null; bold: boolean };
export type RowStyle = { cells: CellStyle[]; line: string | null; weight: number };

// How a cell's value originated: an author-written `=` rule, an author-typed
// literal/override, or a value filled forward from an earlier rule.
export type CellKind = "formula" | "literal" | "derived";

function cellKind(row: Row, w: number): CellKind {
  const c = row.cells[w];
  if (c?.kind === "formula") return "formula";
  if (c?.kind === "value") return "literal";
  return "derived";
}

export type RenderedRow = {
  name: string;
  section: string | null;
  note: string | null;
  format: Row["format"];
  chart: boolean;
  hidden: boolean;
  values: number[];
  kinds: CellKind[];
  exprs: (Expr | null)[];
  style: RowStyle;
  agg: AggMode | null;
};

// A section heading's resolved look, keyed by name. Colors are `#RRGGBB` so both
// the web UI (CSS) and xlsx fills can consume them directly.
export type SectionStyle = { name: string; fg: string | null; bg: string | null; bold: boolean };

export type RenderedGrid = {
  title: string | null;
  weeks: number;
  rows: RenderedRow[];
  sections: SectionStyle[];
};

function evalColorAt(env: Env, expr: Expr, w: number, value: number): Result<Color, string> {
  const v = evalExpr(env, expr, { w, since: 0, value });
  return v.ok ? asColor(v.value) : v;
}

// Resolve a row's style into concrete CSS: `fg`/`bg` per week (with `value` and
// row refs in scope), `line`/`weight` once. `accent` backfills unset channels.
function resolveStyle(env: Env, style: Style, values: number[]): Result<RowStyle, string> {
  let accent: Color | null = null;
  if (style.accent) {
    const a = evalColorAt(env, style.accent, 0, 0);
    if (!a.ok) return a;
    accent = a.value;
  }
  let bold = false;
  if (style.bold) {
    const n = evalNum(env, style.bold, { w: 0, since: 0, value: 0 });
    if (!n.ok) return n;
    bold = n.value !== 0;
  }
  const cells: CellStyle[] = [];
  for (let w = 0; w < values.length; w += 1) {
    let fg = accent;
    if (style.fg) {
      const c = evalColorAt(env, style.fg, w, values[w]);
      if (!c.ok) return c;
      fg = c.value;
    }
    let bg = accent ? tint(accent) : null;
    if (style.bg) {
      const c = evalColorAt(env, style.bg, w, values[w]);
      if (!c.ok) return c;
      bg = c.value;
    }
    cells.push({ fg: fg ? toCss(fg) : null, bg: bg ? toCss(bg) : null, bold });
  }
  let line = accent;
  if (style.line) {
    const c = evalColorAt(env, style.line, 0, 0);
    if (!c.ok) return c;
    line = c.value;
  }
  let weight = 2;
  if (style.weight) {
    const n = evalNum(env, style.weight, { w: 0, since: 0, value: 0 });
    if (!n.ok) return n;
    weight = n.value;
  }
  return ok({ cells, line: line ? toCss(line) : null, weight });
}

// A section heading resolves once (no per-cell `value`): `accent` backfills,
// `bg` falls back to a tint of the accent, and headings bold by default unless
// `bold: 0` turns it off.
function resolveSection(env: Env, s: Section): Result<SectionStyle, string> {
  let accent: Color | null = null;
  if (s.style.accent) {
    const a = evalColorAt(env, s.style.accent, 0, 0);
    if (!a.ok) return a;
    accent = a.value;
  }
  let fg = accent;
  if (s.style.fg) {
    const c = evalColorAt(env, s.style.fg, 0, 0);
    if (!c.ok) return c;
    fg = c.value;
  }
  let bg = accent ? tint(accent) : null;
  if (s.style.bg) {
    const c = evalColorAt(env, s.style.bg, 0, 0);
    if (!c.ok) return c;
    bg = c.value;
  }
  let bold = true;
  if (s.style.bold) {
    const n = evalNum(env, s.style.bold, { w: 0, since: 0, value: 0 });
    if (!n.ok) return n;
    bold = n.value !== 0;
  }
  return ok({ name: s.name, fg: fg ? toHex(fg) : null, bg: bg ? toHex(bg) : null, bold });
}

export function renderGrid(sheet: Sheet, weeks: number, scenario: string | null, anchor?: number): Result<RenderedGrid, string> {
  const applied = scenario ? applyScenario(sheet, scenario) : ok(sheet);
  if (!applied.ok) return applied;
  const sh = applied.value;
  const env = makeEnv(sh, anchor ?? mondaySerial(new Date()));
  const rows: RenderedRow[] = [];
  for (const row of sh.rows) {
    const values: number[] = [];
    const kinds: CellKind[] = [];
    const exprs: (Expr | null)[] = [];
    for (let w = 0; w < weeks; w += 1) {
      const v = evalCell(env, row.name, w);
      if (!v.ok) return err(`in row '${row.name}' week ${w}: ${v.error}`);
      values.push(v.value);
      kinds.push(cellKind(row, w));
      exprs.push(activeExpr(row, w));
    }
    const style = resolveStyle(env, row.style, values);
    if (!style.ok) return err(`in row '${row.name}' style: ${style.error}`);
    rows.push({ name: row.name, section: row.section, note: row.note, format: row.format, chart: row.chart, hidden: row.name.startsWith("_"), values, kinds, exprs, style: style.value, agg: row.agg });
  }
  const sections: SectionStyle[] = [];
  for (const s of sh.sections) {
    const ss = resolveSection(env, s);
    if (!ss.ok) return err(`in section '${s.name}' style: ${ss.error}`);
    sections.push(ss.value);
  }
  return ok({ title: sh.title, weeks, rows, sections });
}
