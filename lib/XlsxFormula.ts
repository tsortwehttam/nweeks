import { AggMode, Expr } from "./Types";
import { qtyToWeekly } from "./Evaluator";
import { WINDOW_FORMS } from "./Forms";

// Where each named row and the first week column live in the emitted sheet, so a
// row reference can be turned into an A1 address. `sheet`, when set, qualifies
// every address (`Weekly!B2`) so one sheet can reference another's cells.
export type Layout = {
  rowOf: Map<string, number>; // row name -> 1-based Excel row
  firstCol: number; // 1-based Excel column of week 0
  sheet?: string;
};

function colLetter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

function lit(n: number): string | null {
  return Number.isFinite(n) ? String(n) : null;
}

function qualify(L: Layout, addr: string): string {
  return L.sheet ? `${L.sheet}!${addr}` : addr;
}

function cell(L: Layout, name: string, w: number): string | null {
  const r = L.rowOf.get(name);
  if (r === undefined || w < 0) return null;
  return qualify(L, colLetter(L.firstCol + w) + r);
}

// The A1 address of a row's week-`w` cell, for callers building formulas that
// reference other cells (e.g. a projection chaining off the prior week).
export function cellRef(L: Layout, name: string, w: number): string | null {
  return cell(L, name, w);
}

function range(L: Layout, name: string, lo: number, hi: number): string | null {
  const r = L.rowOf.get(name);
  if (r === undefined) return null;
  return qualify(L, `${colLetter(L.firstCol + lo) + r}:${colLetter(L.firstCol + hi) + r}`);
}

// Collapse a row's week span `[lo,hi]` into one cell per the `agg` rule, as a
// live formula. `first`/`last` pick an endpoint; the rest fold a range. Used for
// the weekly Total column and the cross-sheet Monthly rollup.
export function aggFormula(mode: AggMode, L: Layout, name: string, lo: number, hi: number): string | null {
  if (mode === "first") return cell(L, name, lo);
  if (mode === "last") return cell(L, name, hi);
  const rng = range(L, name, lo, hi);
  if (rng === null) return null;
  const fn = mode === "avg" ? "AVERAGE" : mode === "min" ? "MIN" : mode === "max" ? "MAX" : "SUM";
  return `${fn}(${rng})`;
}

// Constant-fold a window argument (offsets like -1, 0, 4) to a number; bails on
// anything referencing a row, since a range needs a fixed span.
function constNum(e: Expr): number | null {
  if (e.kind === "qty") return qtyToWeekly(e.qty);
  if (e.kind === "neg") {
    const v = constNum(e.expr);
    return v === null ? null : -v;
  }
  if (e.kind === "op") {
    const a = constNum(e.left);
    const b = constNum(e.right);
    if (a === null || b === null) return null;
    return e.op === "+" ? a + b : e.op === "-" ? a - b : e.op === "*" ? a * b : e.op === "/" ? a / b : a ** b;
  }
  return null;
}

function mapArgs(es: Expr[], w: number, L: Layout): string[] | null {
  const out: string[] = [];
  for (const e of es) {
    const f = toFormula(e, w, L);
    if (f === null) return null;
    out.push(f);
  }
  return out;
}

// Nest a flat (cond, val, cond, val, ..., default?) list into Excel IFs.
function condFormula(a: string[]): string {
  const pairs = Math.floor(a.length / 2);
  let out = a.length % 2 === 1 ? a[a.length - 1] : "0";
  for (let p = pairs - 1; p >= 0; p -= 1) out = `IF((${a[2 * p]})<>0,${a[2 * p + 1]},${out})`;
  return out;
}

// Window aggregations whose first argument is a row reference. Mirrors the
// evaluator's clamping so empty windows fold to 0 just as it does.
function windowFormula(name: string, es: Expr[], w: number, L: Layout): string | null {
  const ref = es[0];
  if (!ref || ref.kind !== "ref") return null;
  const base = w + ref.offset;
  const nums: number[] = [];
  for (let i = 1; i < es.length; i += 1) {
    const n = constNum(es[i]);
    if (n === null) return null;
    nums.push(Math.round(n));
  }
  if (name === "prev") return cell(L, ref.name, base - (nums[0] ?? 1)) ?? "0";
  if (name === "delta") {
    const cur = cell(L, ref.name, base);
    const prv = base - 1 < 0 ? "0" : cell(L, ref.name, base - 1);
    return cur === null || prv === null ? null : `(${cur}-${prv})`;
  }
  let lo = 0;
  let hi = w;
  if (name !== "cumulative" && nums.length >= 1) {
    lo = base + nums[0];
    hi = base + (nums[1] ?? 0);
  }
  lo = Math.max(0, lo);
  if (hi < lo) return "0";
  const rng = range(L, ref.name, lo, hi);
  if (rng === null) return null;
  if (name === "count") return `COUNT(${rng})`;
  if (name === "lowest") return `MIN(${rng})`;
  if (name === "highest") return `MAX(${rng})`;
  if (name === "avg") return `AVERAGE(${rng})`;
  return `SUM(${rng})`; // sum, cumulative
}

function callFormula(name: string, es: Expr[], w: number, L: Layout): string | null {
  if (WINDOW_FORMS.has(name)) return windowFormula(name, es, w, L);
  const a = mapArgs(es, w, L);
  if (a === null) return null;
  switch (name) {
    case "min":
      return `MIN(${a.join(",")})`;
    case "max":
      return `MAX(${a.join(",")})`;
    case "abs":
      return `ABS(${a[0]})`;
    case "sqrt":
      return `SQRT(${a[0]})`;
    case "exp":
      return `EXP(${a[0]})`;
    case "sign":
      return `SIGN(${a[0]})`;
    case "floor":
      return `FLOOR.MATH(${a[0]})`;
    case "ceil":
      return `CEILING.MATH(${a[0]})`;
    case "round":
      return `ROUND(${a[0]},${a[1] ?? "0"})`;
    case "pow":
      return `POWER(${a[0]},${a[1]})`;
    case "log":
      return a[1] === undefined ? `LN(${a[0]})` : `(LN(${a[0]})/LN(${a[1]}))`;
    case "mod":
      return `(${a[0]}-${a[1]}*TRUNC(${a[0]}/${a[1]}))`;
    case "clamp":
      return `MIN(MAX(${a[0]},${a[1]}),${a[2]})`;
    case "eq":
      return `((${a[0]})=(${a[1]}))*1`;
    case "neq":
      return `((${a[0]})<>(${a[1]}))*1`;
    case "gt":
      return `((${a[0]})>(${a[1]}))*1`;
    case "gte":
      return `((${a[0]})>=(${a[1]}))*1`;
    case "lt":
      return `((${a[0]})<(${a[1]}))*1`;
    case "lte":
      return `((${a[0]})<=(${a[1]}))*1`;
    case "not":
      return `((${a[0]})=0)*1`;
    case "cond":
      return condFormula(a);
    default:
      return null;
  }
}

// Transcribe an expression to an Excel formula body (no leading `=`) for the
// cell at week `w`. Returns null for anything without a clean Excel analog
// (projections, distributions, seeded randomness, builtins), so callers can
// fall back to the statically computed number.
export function toFormula(e: Expr, w: number, L: Layout): string | null {
  if (e.kind === "qty") return lit(qtyToWeekly(e.qty));
  if (e.kind === "ref") {
    const at = w + e.offset;
    return at < 0 ? "0" : cell(L, e.name, at); // weeks before the start read as 0
  }
  if (e.kind === "neg") {
    const x = toFormula(e.expr, w, L);
    return x === null ? null : `-(${x})`;
  }
  if (e.kind === "op") {
    const l = toFormula(e.left, w, L);
    const r = toFormula(e.right, w, L);
    return l === null || r === null ? null : `(${l}${e.op}${r})`;
  }
  if (e.kind === "call") return callFormula(e.name, e.args, w, L);
  // `week` is the 0-based column offset from week 0; the rest (since/value/
  // monday) have no static Excel analog, so callers fall back to the number.
  if (e.kind === "builtin") return e.name === "week" ? `(COLUMN()-${L.firstCol})` : null;
  return null; // color
}

// Whether an expression depends on other cells/functions — i.e. is worth a live
// formula. Pure constants stay plain numbers.
export function hasRef(e: Expr): boolean {
  if (e.kind === "ref" || e.kind === "builtin" || e.kind === "call") return true;
  if (e.kind === "neg") return hasRef(e.expr);
  if (e.kind === "op") return hasRef(e.left) || hasRef(e.right);
  return false;
}
