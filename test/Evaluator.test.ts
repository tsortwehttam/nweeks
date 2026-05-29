import assert from "node:assert/strict";
import { render } from "../lib/Nweeks";

const WPM = 52 / 12;
const approx = (a: number, b: number, eps = 1e-4): void => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

function row(src: string, name: string, weeks = 13): number[] {
  const r = render(src, weeks);
  assert.ok(r.ok, r.ok ? "" : r.error);
  const found = r.value.rows.find((x) => x.name === name);
  assert.ok(found, `row ${name} missing`);
  return found.values;
}

// period quantity spreads evenly to a weekly flow
approx(row("X | -> hold($1000/mo)", "X")[0], 1000 / WPM);

// growth compounds in its cadence and maps onto weeks
const g = row("X | -> grow(1000/mo, +5%/mo, 20mo)", "X");
approx(g[0], 1000 / WPM);
approx(g[12] / g[0], 1.05 ** (12 / WPM));

// until levels the value off (weekly cadence here for an exact check)
const lvl = row("X | -> grow(100, +100%/wk, 2wk)", "X", 5);
approx(lvl[0], 100);
approx(lvl[1], 200);
approx(lvl[2], 400);
approx(lvl[3], 400);
approx(lvl[4], 400);

// front lands the whole amount on the first week of each period
const fr = row("X | -> front($300/mo)", "X");
approx(fr[0], 300);
approx(fr[1], 0);

// bare value overrides one cell; the projection resumes after it
const ov = row("X | -> hold(5) | | 99", "X");
assert.deepEqual(ov.slice(0, 4), [5, 5, 99, 5]);

// running balance via self temporal reference
const bal = row("Flow | -> hold(10)\nBal | = 100 + Flow | -> Bal[-1] + Flow", "Bal");
assert.deepEqual(bal.slice(0, 3), [110, 120, 130]);

// window aggregations
assert.deepEqual(row("F | -> hold(10)\nC | = cumulative(F)", "C").slice(0, 3), [10, 20, 30]);
assert.deepEqual(row("F | -> hold(10)\nP | = prev(F)", "P").slice(0, 2), [0, 10]);
assert.deepEqual(row("F | -> hold(10)\nS | = sum(F, -1, 0)", "S").slice(0, 2), [10, 20]);

// formulas fill forward across all weeks
assert.deepEqual(row("P | -> hold(2)\nQ | -> hold(3)\nR | = P * Q", "R").slice(0, 3), [6, 6, 6]);

// a cycle is reported, not hung
const cyc = render("A | = B\nB | = A", 3);
assert.equal(cyc.ok, false);

console.log("Evaluator: ok");
