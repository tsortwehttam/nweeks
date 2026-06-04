import assert from "node:assert/strict";
import { render } from "../lib/Nweeks";
import { monthlyGrid, toSource } from "../lib/Render";
import { parseSheet } from "../lib/SheetParser";

const approx = (a: number, b: number, eps = 1e-4): void => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

function monthly(src: string, weeks: number) {
  const r = render(src, weeks, null);
  assert.ok(r.ok, r.ok ? "" : r.error);
  const m = monthlyGrid(r.value);
  const row = (name: string) => m.grid.rows.find((x) => x.name === name)?.values ?? [];
  return { labels: m.labels, row, grid: m.grid };
}

// 10 weeks split into period-months on the absolute grid: M1=W0-3, M2=W4-8, M3=W9.
const src = [
  "Cash Start {agg: first} | = hold(1000)",
  "Sales | = 100",
  "Cash End {agg: last} | = Cash Start + cumulative(Sales)",
  "Peak {agg: max} | = week",
].join("\n");
const m = monthly(src, 10);

assert.deepEqual(m.labels, ["M1", "M2", "M3"]);

// default sum collapses a flow: 4, 5, 1 weeks × 100
assert.deepEqual(m.row("Sales"), [400, 500, 100]);

// agg:first holds the month-start balance
assert.deepEqual(m.row("Cash Start"), [1000, 1000, 1000]);

// agg:last takes the month-end balance (W3, W8, W9 of the cumulative)
assert.deepEqual(m.row("Cash End"), [1400, 1900, 2000]);

// agg:max takes the period peak of `week` (last week index in each group)
assert.deepEqual(m.row("Peak"), [3, 8, 9]);

// a date row (lead `monday`) defaults to first → reports each month's start date
const dated = monthly("When | = monday\nFlow | = 10", 10);
const grid10 = render("When | = monday", 10, null);
assert.ok(grid10.ok);
const wk = grid10.value.rows[0].values;
assert.deepEqual(dated.row("When"), [wk[0], wk[4], wk[9]]);

// avg over a month (5 weeks → M1=W0-3, M2=W4): mean of the 4-week group
assert.deepEqual(monthly("R {agg: avg} | = week", 5).row("R"), [(0 + 1 + 2 + 3) / 4, 4]);

// section style resolves to hex (UI + xlsx) with heading bold by default
const styled = render("// --- Cash --- {bg: navy, fg: white}\nX | = 5", 4, null);
assert.ok(styled.ok, styled.ok ? "" : styled.error);
const sec = styled.value.sections.find((s) => s.name === "Cash");
assert.ok(sec);
assert.equal(sec.bg, "#000080");
assert.equal(sec.fg, "#ffffff");
assert.equal(sec.bold, true);

// bold: 0 turns off the default heading bold
const unbold = render("// --- Plain --- {bold: 0}\nX | = 5", 4, null);
assert.ok(unbold.ok);
assert.equal(unbold.value.sections.find((s) => s.name === "Plain")?.bold, false);

// a section with no style still exists, bold by default, no colors
const bare = render("// --- Ops ---\nX | = 5", 4, null);
assert.ok(bare.ok);
const ops = bare.value.sections.find((s) => s.name === "Ops");
assert.ok(ops && ops.bold === true && ops.fg === null && ops.bg === null);

// agg + section style survive a parse → serialize round-trip
const sheet = parseSheet("// --- Cash --- {bg: navy}\nCash End {agg: last} | = 5");
assert.ok(sheet.ok, sheet.ok ? "" : sheet.error);
const out = toSource(sheet.value);
assert.ok(out.includes("// --- Cash --- {bg: navy}"), out);
assert.ok(out.includes("Cash End {agg: last}"), out);

// an unknown agg is a parse error
const bad = parseSheet("X {agg: median} | = 5");
assert.equal(bad.ok, false);

approx(1, 1); // keep approx referenced
console.log("Monthly: ok");
