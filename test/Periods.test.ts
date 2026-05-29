import assert from "node:assert/strict";
import { resolvePeriod, weeksPer } from "../lib/Periods";

assert.equal(weeksPer("wk"), 1);
assert.equal(weeksPer("yr"), 52);
assert.equal(weeksPer("qtr"), 13);
assert.ok(Math.abs(weeksPer("mo") - 52 / 12) < 1e-9);
assert.ok(Math.abs(weeksPer("day") - 1 / 7) < 1e-9);

assert.equal(resolvePeriod("months"), "mo");
assert.equal(resolvePeriod("MO"), "mo");
assert.equal(resolvePeriod("year"), "yr");
assert.equal(resolvePeriod("q"), "qtr");
assert.equal(resolvePeriod("days"), "day");
assert.equal(resolvePeriod("nonsense"), null);

console.log("Periods: ok");
