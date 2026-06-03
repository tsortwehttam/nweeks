import assert from "node:assert/strict";
import { render } from "../lib/Nweeks";
import { RenderedRow } from "../lib/Evaluator";
import { toSource, toTable } from "../lib/Render";
import { parseSheet } from "../lib/SheetParser";

const WPM = 52 / 12;
const approx = (a: number, b: number, eps = 1e-4): void => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

function row(src: string, name: string, weeks = 13): number[] {
  const r = render(src, weeks, null);
  assert.ok(r.ok, r.ok ? "" : r.error);
  const found = r.value.rows.find((x) => x.name === name);
  assert.ok(found, `row ${name} missing`);
  return found.values;
}

// period quantity spreads evenly to a weekly flow
approx(row("X | = hold($1000/mo)", "X")[0], 1000 / WPM);

// growth compounds in its cadence and maps onto weeks
const g = row("X | = grow(1000/mo, +5%/mo, 20mo)", "X");
approx(g[0], 1000 / WPM);
approx(g[12] / g[0], 1.05 ** (12 / WPM));

// until levels the value off (weekly cadence here for an exact check)
const lvl = row("X | = grow(100, +100%/wk, 2wk)", "X", 5);
approx(lvl[0], 100);
approx(lvl[1], 200);
approx(lvl[2], 400);
approx(lvl[3], 400);
approx(lvl[4], 400);

// front lands the whole amount on the first week of each period
const fr = row("X | = front($300/mo)", "X");
approx(fr[0], 300);
approx(fr[1], 0);

// mid lands the whole amount on the middle week of each period (months: W2, W6)
const md = row("X | = mid($300/mo)", "X");
assert.deepEqual([md[0], md[1], md[2], md[3], md[6]], [0, 0, 300, 0, 300]);
approx(md.reduce((a, b) => a + b, 0) / md.length, 300 / WPM);

// back lands the whole amount on the last week of each period
const bk = row("X | = back($300/mo)", "X");
assert.deepEqual([bk[0], bk[3], bk[8]], [0, 300, 300]);

// a projection inside a lump is sampled at the period index (discrete per-period
// value), not the fractional landing week: period 0 lands the base, period 1 the
// once-grown value, regardless of where in the period the lump lands.
const pb = row("X | = back(grow(600/mo, +53%/mo, 6mo))", "X");
approx(pb[3], 600);
approx(pb[8], 600 * 1.53);
const pf = row("X | = front(grow(600/mo, +53%/mo, 6mo))", "X");
approx(pf[0], 600);
approx(pf[4], 600 * 1.53);

// bare value overrides one cell; the projection resumes after it
const ov = row("X | = hold(5) | | 99", "X");
assert.deepEqual(ov.slice(0, 4), [5, 5, 99, 5]);

// running balance via self temporal reference
const bal = row("Flow | = hold(10)\nBal | = 100 + Flow | = Bal[-1] + Flow", "Bal");
assert.deepEqual(bal.slice(0, 3), [110, 120, 130]);

// window aggregations
assert.deepEqual(row("F | = hold(10)\nC | = cumulative(F)", "C").slice(0, 3), [10, 20, 30]);
assert.deepEqual(row("F | = hold(10)\nP | = prev(F)", "P").slice(0, 2), [0, 10]);
assert.deepEqual(row("F | = hold(10)\nS | = sum(F, -1, 0)", "S").slice(0, 2), [10, 20]);

// formulas fill forward across all weeks
assert.deepEqual(row("P | = hold(2)\nQ | = hold(3)\nR | = P * Q", "R").slice(0, 3), [6, 6, 6]);

// a cycle is reported, not hung
const cyc = render("A | = B\nB | = A", 3, null);
assert.equal(cyc.ok, false);

// a `_`-prefixed row computes and is referenceable but is flagged hidden
const hid = render("_Helper | = hold(100)\nVisible | = _Helper * 2", 2, null);
assert.ok(hid.ok, hid.ok ? "" : hid.error);
const helper = hid.value.rows.find((r) => r.name === "_Helper");
assert.ok(helper && helper.hidden && helper.values[0] === 100);
assert.deepEqual(hid.value.rows.find((r) => r.name === "Visible")?.values.slice(0, 2), [200, 200]);
assert.ok(!toTable(hid.value).includes("_Helper"));

// seeded randomness is deterministic, bounded, and per-seed distinct
const r1 = row("R | = rand(week, 10, 20)", "R", 8);
const r2 = row("R | = rand(week, 10, 20)", "R", 8);
assert.deepEqual(r1, r2);
assert.ok(r1.every((v) => v >= 10 && v < 20));
assert.ok(new Set(r1).size > 1);
assert.notDeepEqual(row("R | = random(week)", "R"), row("R | = random(week + 1)", "R"));

// randn centers near its mean across the horizon
const gz = row("R | = randn(week, 5, 1)", "R", 200);
approx(gz.reduce((a, b) => a + b, 0) / gz.length, 5, 0.4);

// magnitude suffix on numbers (k/m/bn), but `5mo` stays 5 months
approx(row("X | = 2k", "X")[0], 2000);
approx(row("X | = 1.5m", "X")[0], 1_500_000);
approx(row("X | = hold(5mo)", "X")[0], 5 / WPM); // `5mo` = 5 months, not 5 million

// infix comparison + ternary desugar to lt/gt/cond
approx(row("X | = 5 > 3 ? 10 : 20", "X")[0], 10);
approx(row("X | = 5 < 3 ? 10 : 20", "X")[0], 20);

function styled(src: string, name: string, weeks = 4): RenderedRow {
  const r = render(src, weeks, null);
  assert.ok(r.ok, r.ok ? "" : r.error);
  const found = r.value.rows.find((x) => x.name === name);
  assert.ok(found, `row ${name} missing`);
  return found;
}

// static color names resolve per channel
const sc = styled("X {fg: crimson} | = 5", "X");
assert.equal(sc.style.cells[0].fg, "rgba(220, 20, 60, 1)");
assert.equal(sc.style.cells[0].bg, null);

// value-driven fg: red when negative, green otherwise
const dyn = styled("X {fg: value<0 ? red : green} | -1 | 1", "X");
assert.equal(dyn.style.cells[0].fg, "rgba(255, 0, 0, 1)");
assert.equal(dyn.style.cells[1].fg, "rgba(0, 128, 0, 1)");

// bare token = accent: fills line + fg, bg gets a faint tint
const acc = styled("X {teal} | = 5", "X");
assert.equal(acc.style.line, "rgba(0, 128, 128, 1)");
assert.equal(acc.style.cells[0].fg, "rgba(0, 128, 128, 1)");
assert.equal(acc.style.cells[0].bg, "rgba(217, 236, 236, 1)");

// mix + hex + line weight
const mx = styled("X {bg: mix(#ffffff, #000000, value/100), line: red, weight: 3} | 50", "X");
assert.equal(mx.style.cells[0].bg, "rgba(128, 128, 128, 1)");
assert.equal(mx.style.weight, 3);

// style survives a parse -> serialize round-trip
const sheet = parseSheet("X {fg: value<0 ? red : green} | = 5");
assert.ok(sheet.ok, sheet.ok ? "" : sheet.error);
assert.ok(toSource(sheet.value).includes("X {fg: value<0 ? red : green}"));

// cell origin: author `=` is formula, bare value is literal, fill-forward is derived
const k = styled("X | = hold(5) | | 99 | =week", "X", 5).kinds;
assert.deepEqual(k, ["formula", "derived", "literal", "formula", "derived"]);

// leading `*` marks a row as plotted by default, and survives round-trip
assert.equal(styled("*X | = 5", "X").chart, true);
assert.equal(styled("X | = 5", "X").chart, false);
const star = parseSheet("*X {line: red} | = 5");
assert.ok(star.ok, star.ok ? "" : star.error);
assert.ok(toSource(star.value).startsWith("*X {line: red}"));

// EOL `// note` parses onto the row and survives a round-trip; `|` in the note is safe
const noted = parseSheet("X {line: red} | = 5 | 9  // flat after launch | promo ends");
assert.ok(noted.ok, noted.ok ? "" : noted.error);
assert.equal(noted.value.rows[0].note, "flat after launch | promo ends");
assert.ok(toSource(noted.value).includes("// flat after launch | promo ends"));

// no note -> null, and round-trip emits no `//`
const plain = parseSheet("X | = 5");
assert.ok(plain.ok && plain.value.rows[0].note === null);
assert.ok(!toSource(plain.value).includes("//"));

// line-start `//` stays a title/section, not a row note
const titled = parseSheet("// === T ===\n// --- Sec ---\nX | = 5");
assert.ok(titled.ok && titled.value.rows[0].note === null && titled.value.rows[0].section === "Sec");

console.log("Evaluator: ok");
