import assert from "node:assert/strict";
import { parseSheet } from "../lib/SheetParser";
import { render, toSource } from "../lib/Nweeks";

const WPM = 52 / 12;
const approx = (a: number, b: number, eps = 1e-4): void => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

function val(src: string, name: string, scenario: string | null, w = 0): number {
  const r = render(src, 13, scenario);
  assert.ok(r.ok, r.ok ? "" : r.error);
  const found = r.value.rows.find((x) => x.name === name);
  assert.ok(found, `row ${name} missing`);
  return found.values[w];
}

const MODEL = ["Price | = hold($2)", "Units | = hold(100)", "Rev | = Price * Units", "#hi {", "  Price | = hold($3)", "}"].join("\n");

// base unaffected; scenario overrides the named row
approx(val(MODEL, "Price", null), 2);
approx(val(MODEL, "Price", "hi"), 3);

// override flows transitively into dependent rows
approx(val(MODEL, "Rev", null), 200);
approx(val(MODEL, "Rev", "hi"), 300);

// new title syntax parses; old `#` title is gone
const titled = parseSheet("// === My Model ===\nX | = 5");
assert.ok(titled.ok, titled.ok ? "" : titled.error);
assert.equal(titled.value.title, "My Model");

// sparse overlay: empty scenario cells inherit base, non-empty win.
// base [1,1,9,1]; scenario sets only week 1, so the base rule + week-2 override survive.
const overlay = render(["X | = hold(1) | | 9", "#s {", "  X | | 5", "}"].join("\n"), 4, "s");
assert.ok(overlay.ok, overlay.ok ? "" : overlay.error);
assert.deepEqual(overlay.value.rows[0].values, [1, 5, 9, 1]);

// overriding an unknown row errors
const bad = parseSheet(["X | = 1", "#s {", "  Y | = 2", "}"].join("\n"));
assert.equal(bad.ok, false);

// `#` outside a block is a clear migration error, not a silent title
const stray = parseSheet("# Old Title\nX | = 1");
assert.equal(stray.ok, false);

// unterminated block reports rather than hangs
assert.equal(parseSheet("X | = 1\n#s {\n  X | = 2").ok, false);

// same-named blocks merge
const merged = parseSheet(["A | = 1", "B | = 1", "#s { A | = 2 }", "#s { B | = 3 }"].join("\n"));
assert.ok(merged.ok, merged.ok ? "" : merged.error);
assert.equal(merged.value.scenarios.length, 1);
approx(val(["A | = 1", "B | = 1", "#s { A | = 2 }", "#s { B | = 3 }"].join("\n"), "A", "s"), 2);
approx(val(["A | = 1", "B | = 1", "#s { A | = 2 }", "#s { B | = 3 }"].join("\n"), "B", "s"), 3);

// unknown scenario at render errors
assert.equal(render(MODEL, 13, "nope").ok, false);

// round-trip preserves title + scenarios
const rt = parseSheet(MODEL);
assert.ok(rt.ok, rt.ok ? "" : rt.error);
const src = toSource(rt.value);
assert.ok(src.includes("#hi {"));
assert.ok(src.includes("Price | = hold($3)"));
const rt2 = parseSheet(src);
assert.ok(rt2.ok, rt2.ok ? "" : rt2.error);
approx(val(src, "Price", "hi"), 3);

// a currency row referenced only inside a comparison/cond predicate does not
// tint a counting row's format; a value branch still propagates its unit
const fmt = parseSheet(
  ["Cost | $100", "Units | 5 | = Units[-1] + (Cost > 0 ? 1 : 0)", "Spend | = (Units > 0 ? Cost : 0)"].join("\n"),
);
assert.ok(fmt.ok, fmt.ok ? "" : fmt.error);
const fmtOf = (n: string) => fmt.value.rows.find((r) => r.name === n)?.format;
assert.equal(fmtOf("Units"), "number");
assert.equal(fmtOf("Spend"), "currency");

// meta directives parse, drop from rows, and round-trip through toSource
const md = parseSheet(["__weeks__ | 24", "__scale__ | 0", "__fit__ | 1", "A | = 1"].join("\n"));
assert.ok(md.ok, md.ok ? "" : md.error);
assert.deepEqual(md.value.meta, { weeks: 24, scale: false, fit: true });
assert.equal(md.value.rows.length, 1);
assert.equal(md.value.rows[0].name, "A");

const mdEmpty = parseSheet("A | = 1");
assert.ok(mdEmpty.ok && mdEmpty.value.meta.weeks === null && mdEmpty.value.meta.scale === null);

const mdSrc = toSource(md.value);
assert.ok(mdSrc.includes("__weeks__ | 24"));
const mdRt = parseSheet(mdSrc);
assert.ok(mdRt.ok, mdRt.ok ? "" : mdRt.error);
assert.deepEqual(mdRt.value.meta, { weeks: 24, scale: false, fit: true });

console.log("Scenario: ok");
