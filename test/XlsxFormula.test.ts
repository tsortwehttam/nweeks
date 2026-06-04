import assert from "node:assert/strict";
import { render } from "../lib/Nweeks";
import { toXlsx, toXlsxMonthly } from "../lib/Render";
import type { Cell as XlsxCell, SheetData } from "write-excel-file/browser";

function findRow(data: SheetData, name: string): XlsxCell[] {
  const i = data.findIndex((row) => row[0] && (row[0] as { value?: unknown }).value === name);
  assert.ok(i > 0, `row ${name} missing`);
  return data[i];
}

// Pull the formula body of a cell, or `null` if it was emitted as a static
// value. Column A is the label, so week 0 is index 1.
function formulaCell(c: XlsxCell): string | null {
  const cell = c as (Exclude<XlsxCell, null> & { type?: unknown; value?: unknown }) | null;
  return cell && cell.type === "Formula" ? String(cell.value) : null;
}

// Pull the formula body of a named row's week-`w` cell, or `null` if static.
function formulaAt(src: string, name: string, w: number, weeks = 6): string | null {
  const r = render(src, weeks, null);
  assert.ok(r.ok, r.ok ? "" : r.error);
  const data = toXlsx(r.value);
  // header: Row + weeks + Total
  assert.equal(data[0].length, weeks + 2);
  return formulaCell(findRow(data, name)[w + 1]);
}

function valueAt(src: string, name: string, w: number, weeks = 6): unknown {
  const r = render(src, weeks, null);
  assert.ok(r.ok, r.ok ? "" : r.error);
  const c = findRow(toXlsx(r.value), name)[w + 1] as { value?: unknown } | null;
  return c ? c.value : null;
}

// cross-row arithmetic becomes a live formula referencing the input cells
assert.equal(formulaAt("P | 2\nQ | 3\nR | = P * Q", "R", 0), "(B2*B3)");
assert.equal(formulaAt("P | 2\nQ | 3\nR | = P * Q", "R", 3), "(E2*E3)");

// self temporal reference: running balance refers to the prior column
assert.equal(formulaAt("Flow | 10\nBal | = 100 + Flow | = Bal[-1] + Flow", "Bal", 0), "(100+B2)");
assert.equal(formulaAt("Flow | 10\nBal | = 100 + Flow | = Bal[-1] + Flow", "Bal", 2), "(C3+D2)");

// out-of-range reference (week before the start) folds to 0
assert.equal(formulaAt("Flow | 10\nBal | = Bal[-1] + Flow", "Bal", 0), "(0+B2)");

// pure constants stay plain numbers, not formulas
assert.equal(formulaAt("X | = 5 + 3", "X", 0), null);
assert.equal(valueAt("X | = 5 + 3", "X", 0), 8);

// window aggregations map to ranges, clamped like the evaluator
assert.equal(formulaAt("F | 10\nC | = cumulative(F)", "C", 0), "SUM(B2:B2)");
assert.equal(formulaAt("F | 10\nC | = cumulative(F)", "C", 2), "SUM(B2:D2)");
assert.equal(formulaAt("F | 10\nS | = sum(F, -1, 0)", "S", 0), "SUM(B2:B2)");
assert.equal(formulaAt("F | 10\nS | = sum(F, -1, 0)", "S", 2), "SUM(C2:D2)");
assert.equal(formulaAt("F | 10\nP | = prev(F)", "P", 2), "C2");
assert.equal(formulaAt("F | 10\nD | = delta(F)", "D", 2), "(D2-C2)");
assert.equal(formulaAt("F | 10\nA | = avg(F)", "A", 1), "AVERAGE(B2:C2)");
assert.equal(formulaAt("F | 10\nM | = lowest(F)", "M", 1), "MIN(B2:C2)");

// scalar math + comparison + ternary desugar to Excel equivalents
assert.equal(formulaAt("P | 2\nX | = round(P, 1)", "X", 0), "ROUND(B2,1)");
assert.equal(formulaAt("P | 2\nX | = clamp(P, 0, 5)", "X", 0), "MIN(MAX(B2,0),5)");
assert.equal(formulaAt("P | 2\nX | = P > 3 ? 10 : 20", "X", 0), "IF((((B2)>(3))*1)<>0,10,20)");

// references to a hidden row (excluded from the sheet) fall back to a value
assert.equal(formulaAt("_H | 7\nX | = _H * 2", "X", 0), null);
assert.equal(valueAt("_H | 7\nX | = _H * 2", "X", 0), 14);

// spread projections chain off the prior week as a live recurrence; the span's
// first week stays a static anchor (per-week factor for /wk cadence is clean)
assert.equal(formulaAt("X | = grow(100, +10%/wk)", "X", 0), null); // anchor
assert.equal(valueAt("X | = grow(100, +10%/wk)", "X", 0), 100);
assert.equal(formulaAt("X | = grow(100, +10%/wk)", "X", 1), "(B2*1.1)");
assert.equal(formulaAt("X | = grow(100, +10%/wk)", "X", 3), "(D2*1.1)");
assert.equal(formulaAt("X | = linear(0, 2/wk)", "X", 1), "(B2+2)");
assert.equal(formulaAt("X | = hold(5)", "X", 2), "C2");

// the until-capped form has no clean recurrence, so it stays a static number
assert.equal(formulaAt("X | = grow(100, +10%/wk, 3wk)", "X", 1), null);

// `week` builtin maps to the column offset from week 0
assert.equal(formulaAt("X | = week * 2", "X", 0), "((COLUMN()-2)*2)");

// trailing Total column folds the row by its agg rule (sum default, last/etc.)
function totalAt(src: string, name: string, weeks = 6): string | null {
  const r = render(src, weeks, null);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return formulaCell(findRow(toXlsx(r.value), name)[weeks + 1]);
}
assert.equal(totalAt("F | 10", "F"), "SUM(B2:G2)");
assert.equal(totalAt("F {agg: avg} | 10", "F"), "AVERAGE(B2:G2)");
assert.equal(totalAt("F {agg: last} | 10", "F"), "G2");

// monthly sheet rolls each month's weeks up as a live cross-sheet formula
function monthAt(src: string, name: string, m: number, weeks: number): string | null {
  const r = render(src, weeks, null);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return formulaCell(findRow(toXlsxMonthly(r.value), name)[m + 1]);
}
// 6 weeks ≈ 1.4 months: month 0 spans weeks 0-3, month 1 weeks 4-5
assert.equal(monthAt("F | 10", "F", 0, 6), "SUM(Weekly!B2:E2)");
assert.equal(monthAt("F | 10", "F", 1, 6), "SUM(Weekly!F2:G2)");
assert.equal(monthAt("B {agg: last} | 10", "B", 0, 6), "Weekly!E2");

console.log("XlsxFormula: ok");
