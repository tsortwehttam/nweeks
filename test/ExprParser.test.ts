import assert from "node:assert/strict";
import { parseExpr } from "../lib/ExprParser";
import { Expr } from "../lib/Types";

const ctx = { names: new Set(["Units Sold", "COGS per Unit"]) };

function parse(src: string): Expr {
  const r = parseExpr(src, ctx);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.value;
}

const money = parse("$2.50");
assert.deepEqual(money, { kind: "qty", qty: { value: 2.5, period: null, pct: false, currency: true } });

const pct = parse("5%");
assert.equal(pct.kind === "qty" && pct.qty.pct, true);

const perMo = parse("1000/mo");
assert.equal(perMo.kind === "qty" && perMo.qty.period, "mo");

const dur = parse("20mo");
assert.equal(dur.kind === "qty" && dur.qty.period, "mo");

// `per` is only special inside a quantity; row names containing it still resolve.
const refPer = parse("COGS per Unit");
assert.deepEqual(refPer, { kind: "ref", name: "COGS per Unit", offset: 0 });

const offset = parse("Units Sold[-1]");
assert.deepEqual(offset, { kind: "ref", name: "Units Sold", offset: -1 });

const call = parse("grow(1000/mo, +5%/mo, 20mo)");
assert.equal(call.kind === "call" && call.name, "grow");
assert.equal(call.kind === "call" && call.args.length, 3);

// `/` that is not a period stays a division operator.
const div = parse("Units Sold / COGS per Unit");
assert.equal(div.kind === "op" && div.op, "/");

const unknown = parseExpr("Mystery Row", ctx);
assert.equal(unknown.ok, false);

// Row labels may carry operator symbols; a registered name matches verbatim
// while the same operator between real rows stays arithmetic.
const symCtx = { names: new Set(["Supplies & Storage", "Foo/Bar", "A", "B"]) };
const symRef = parseExpr("Supplies & Storage", symCtx);
assert.ok(symRef.ok && symRef.value.kind === "ref" && symRef.value.name === "Supplies & Storage");

const slashRef = parseExpr("Foo/Bar", symCtx);
assert.ok(slashRef.ok && slashRef.value.kind === "ref" && slashRef.value.name === "Foo/Bar");

const stillDiv = parseExpr("A / B", symCtx);
assert.ok(stillDiv.ok && stillDiv.value.kind === "op" && stillDiv.value.op === "/");

// Longest name wins, and a name does not match inside a larger word.
const longCtx = { names: new Set(["A", "Amazon"]) };
const amazon = parseExpr("Amazon", longCtx);
assert.ok(amazon.ok && amazon.value.kind === "ref" && amazon.value.name === "Amazon");

console.log("ExprParser: ok");
