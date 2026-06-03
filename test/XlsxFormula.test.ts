import assert from "node:assert/strict";
import { render } from "../lib/Nweeks";
import { toXlsx } from "../lib/Render";
import type { Cell as XlsxCell } from "write-excel-file/browser";

// Pull the formula body of a named row's week-`w` cell, or `null` if it was
// emitted as a static value. Column A is the label, so week 0 is index 1.
function formulaAt(src: string, name: string, w: number, weeks = 6): string | null {
  const r = render(src, weeks, null);
  assert.ok(r.ok, r.ok ? "" : r.error);
  const data = toXlsx(r.value);
  const header = data[0];
  const rowIdx = data.findIndex((row) => row[0] && (row[0] as { value?: unknown }).value === name);
  assert.ok(rowIdx > 0, `row ${name} missing`);
  assert.equal(header.length, weeks + 1);
  const c = data[rowIdx][w + 1] as Exclude<XlsxCell, null> & { type?: unknown };
  return c && c.type === "Formula" ? String((c as { value: string }).value) : null;
}

function valueAt(src: string, name: string, w: number, weeks = 6): unknown {
  const r = render(src, weeks, null);
  assert.ok(r.ok, r.ok ? "" : r.error);
  const data = toXlsx(r.value);
  const rowIdx = data.findIndex((row) => row[0] && (row[0] as { value?: unknown }).value === name);
  const c = data[rowIdx][w + 1] as { value?: unknown } | null;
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

// untranslatable forms (projections) fall back to the computed number
assert.equal(formulaAt("X | = grow(100, +10%/wk)", "X", 1), null);

console.log("XlsxFormula: ok");
