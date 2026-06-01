export type Fn = (args: number[]) => number;

const truthy = (n: number): boolean => n !== 0 && !Number.isNaN(n);

// Deterministic [0,1) hash of a seed. Pure: the same seed always yields the
// same value, so a model with seeded noise renders identically every run.
function hash01(seed: number): number {
  let x = Math.imul((seed * 2654435761) | 0, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

// Box-Muller standard normal from two decorrelated hashes of one seed.
function gauss(seed: number): number {
  const u = 1 - hash01(seed);
  const v = hash01(seed + 0.5);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export const FNS: Record<string, Fn> = {
  min: (a) => Math.min(...a),
  max: (a) => Math.max(...a),
  clamp: ([x, lo, hi]) => Math.min(Math.max(x, lo), hi),
  round: ([x, dp = 0]) => {
    const f = 10 ** dp;
    return Math.round(x * f) / f;
  },
  floor: ([x]) => Math.floor(x),
  ceil: ([x]) => Math.ceil(x),
  abs: ([x]) => Math.abs(x),
  sign: ([x]) => Math.sign(x),
  sqrt: ([x]) => Math.sqrt(x),
  exp: ([x]) => Math.exp(x),
  pow: ([a, b]) => a ** b,
  log: ([x, base]) => (base ? Math.log(x) / Math.log(base) : Math.log(x)),
  mod: ([a, b]) => a % b,
  eq: ([a, b]) => (a === b ? 1 : 0),
  neq: ([a, b]) => (a !== b ? 1 : 0),
  gt: ([a, b]) => (a > b ? 1 : 0),
  gte: ([a, b]) => (a >= b ? 1 : 0),
  lt: ([a, b]) => (a < b ? 1 : 0),
  lte: ([a, b]) => (a <= b ? 1 : 0),
  not: ([a]) => (truthy(a) ? 0 : 1),
  // Multi-way conditional: (cond, val, cond, val, ..., default?)
  cond: (a) => {
    for (let i = 0; i + 1 < a.length; i += 2) if (truthy(a[i])) return a[i + 1];
    return a.length % 2 === 1 ? a[a.length - 1] : 0;
  },
  // Seeded randomness — pass `week` (or any expr) as the seed for per-week
  // fluctuation; change the seed offset to get an independent series.
  random: ([s]) => hash01(s),
  rand: ([s, lo = 0, hi = 1]) => lo + (hi - lo) * hash01(s),
  randn: ([s, mean = 0, sd = 1]) => mean + sd * gauss(s),
};
