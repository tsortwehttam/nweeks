import { Result, err, ok } from "./CoreTypings";
import { BUILTIN_NAMES, BuiltinName, Color, Expr, Qty } from "./Types";
import { resolvePeriod } from "./Periods";
import { namedColor, parseHex } from "./Colors";

type OpCh =
  | "+" | "-" | "*" | "/" | "^" | "(" | ")" | "," | "[" | "]" | "$" | "%"
  | "<" | ">" | "<=" | ">=" | "==" | "!=" | "?" | ":";
type Tok =
  | { kind: "num"; value: number; pos: number }
  | { kind: "word"; value: string; pos: number }
  | { kind: "ref"; name: string; pos: number }
  | { kind: "color"; color: Color; pos: number }
  | { kind: "op"; value: OpCh; pos: number };

const WORD_CH = /[A-Za-z0-9_]/;

// A registered row name matched verbatim against the source, so labels may carry
// operator symbols (`Supplies & Storage`, `Foo/Bar`). Longest name wins; the
// `&`/`/` only reads as a reference when such a row exists, else it stays an
// operator. Word-char boundaries stop a name matching inside a larger token.
function matchName(src: string, i: number, names: Set<string>): string | null {
  const prev = i > 0 ? src[i - 1] : "";
  let best: string | null = null;
  for (const name of names) {
    if (!name || !src.startsWith(name, i)) continue;
    if (WORD_CH.test(name[0]) && WORD_CH.test(prev)) continue;
    const after = src[i + name.length] ?? "";
    if (WORD_CH.test(name[name.length - 1]) && WORD_CH.test(after)) continue;
    if (!best || name.length > best.length) best = name;
  }
  return best;
}

const OPS = new Set<string>(["+", "-", "*", "/", "^", "(", ")", ",", "[", "]", "$", "%", "?", ":"]);
const CMP_FN: Record<string, string> = { "<": "lt", ">": "gt", "<=": "lte", ">=": "gte", "==": "eq", "!=": "neq" };
const SUFFIX: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9, bn: 1e9 };
export const BUILTINS = new Set<string>(BUILTIN_NAMES);
export type ExprCtx = { names: Set<string> };

function lex(src: string, ctx: ExprCtx): Result<Tok[], string> {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    const nm = matchName(src, i, ctx.names);
    if (nm) {
      out.push({ kind: "ref", name: nm, pos: i });
      i += nm.length;
      continue;
    }
    if (c === "#") {
      const m = src.slice(i).match(/^#[0-9a-fA-F]+/);
      const col = m ? parseHex(m[0]) : null;
      if (!m || !col) return err(`bad color at ${i}`);
      out.push({ kind: "color", color: col, pos: i });
      i += m[0].length;
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = src.slice(i).match(/^[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?|^\.[0-9]+([eE][+-]?[0-9]+)?/);
      if (!m) return err(`bad number at ${i}`);
      let value = Number(m[0]);
      i += m[0].length;
      // `100k`/`2m`/`1bn`: a magnitude suffix glued to the number. The whole
      // trailing letter-run must equal a suffix, so `5mo` stays 5 months.
      const suf = src.slice(i).match(/^[A-Za-z]+/);
      if (suf && SUFFIX[suf[0].toLowerCase()] !== undefined) {
        value *= SUFFIX[suf[0].toLowerCase()];
        i += suf[0].length;
      }
      out.push({ kind: "num", value, pos: i });
      continue;
    }
    if (/[<>=!]/.test(c)) {
      const two = src.slice(i, i + 2);
      if (two === "<=" || two === ">=" || two === "==" || two === "!=") {
        out.push({ kind: "op", value: two as OpCh, pos: i });
        i += 2;
        continue;
      }
      if (c === "<" || c === ">") {
        out.push({ kind: "op", value: c as OpCh, pos: i });
        i += 1;
        continue;
      }
      return err(`unexpected '${c}' at ${i}`);
    }
    if (OPS.has(c)) {
      out.push({ kind: "op", value: c as OpCh, pos: i });
      i += 1;
      continue;
    }
    if (c === "_" || /[A-Za-z]/.test(c)) {
      const m = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (!m) return err(`bad word at ${i}`);
      out.push({ kind: "word", value: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    return err(`unexpected '${c}' at ${i}`);
  }
  return ok(out);
}

type Cursor = { toks: Tok[]; i: number };

function peek(c: Cursor, n = 0): Tok | null {
  return c.toks[c.i + n] ?? null;
}
function take(c: Cursor): Tok | null {
  const t = c.toks[c.i] ?? null;
  if (t) c.i += 1;
  return t;
}
function isOp(t: Tok | null, v: OpCh): boolean {
  return !!t && t.kind === "op" && t.value === v;
}

function parseQty(c: Cursor): Result<Qty, string> {
  let currency = false;
  if (isOp(peek(c), "$")) {
    currency = true;
    take(c);
  }
  const n = peek(c);
  if (!n || n.kind !== "num") return err(`expected number at ${n?.pos ?? "EOF"}`);
  take(c);
  let pct = false;
  if (isOp(peek(c), "%")) {
    pct = true;
    take(c);
  }
  let period: Qty["period"] = null;
  const nx = peek(c);
  // `5%/mo` or `1000 per mo`: divisor word must be a known period, else the
  // `/` is left for the expression parser as a division operator.
  if ((isOp(nx, "/") || (nx?.kind === "word" && nx.value === "per")) && peek(c, 1)?.kind === "word") {
    const p = resolvePeriod((peek(c, 1) as Tok & { value: string }).value);
    if (p) {
      take(c);
      take(c);
      period = p;
    }
  } else if (nx?.kind === "word") {
    // `20mo` / `20 mo`: a bare period word right after the number.
    const p = resolvePeriod(nx.value);
    if (p) {
      take(c);
      period = p;
    }
  }
  return ok({ value: n.value, period, pct, currency });
}

// Row references arrive pre-matched as `ref` tokens (see `matchName`), so a bare
// `word` here is a builtin or a CSS color name.
function parseRef(c: Cursor): Result<Expr, string> {
  const t = take(c);
  if (!t || t.kind !== "word") return err(`expected identifier at ${t?.pos ?? "EOF"}`);
  if (BUILTINS.has(t.value)) return ok({ kind: "builtin", name: t.value as BuiltinName });
  const col = namedColor(t.value);
  if (col) return ok({ kind: "color", color: col });
  return err(`unknown row '${t.value}'`);
}

function parseOffset(c: Cursor, name: string): Result<Expr, string> {
  if (!isOp(peek(c), "[")) return ok({ kind: "ref", name, offset: 0 });
  take(c);
  let sign = 1;
  if (isOp(peek(c), "-")) {
    sign = -1;
    take(c);
  } else if (isOp(peek(c), "+")) {
    take(c);
  }
  const n = peek(c);
  if (!n || n.kind !== "num") return err(`expected week offset after '[' at ${n?.pos ?? "EOF"}`);
  take(c);
  if (!isOp(peek(c), "]")) return err(`expected ']' at ${peek(c)?.pos ?? "EOF"}`);
  take(c);
  return ok({ kind: "ref", name, offset: sign * n.value });
}

function parseCallArgs(c: Cursor, ctx: ExprCtx): Result<Expr[], string> {
  take(c);
  const args: Expr[] = [];
  if (isOp(peek(c), ")")) {
    take(c);
    return ok(args);
  }
  while (true) {
    const a = parseTernary(c, ctx);
    if (!a.ok) return a;
    args.push(a.value);
    const nx = peek(c);
    if (isOp(nx, ",")) {
      take(c);
      continue;
    }
    if (isOp(nx, ")")) {
      take(c);
      return ok(args);
    }
    return err(`expected ',' or ')' at ${nx?.pos ?? "EOF"}`);
  }
}

function parseFactor(c: Cursor, ctx: ExprCtx): Result<Expr, string> {
  const t = peek(c);
  if (!t) return err("unexpected end of expression");
  if (isOp(t, "+")) {
    take(c);
    return parseUnary(c, ctx);
  }
  if (isOp(t, "(")) {
    take(c);
    const inner = parseTernary(c, ctx);
    if (!inner.ok) return inner;
    if (!isOp(peek(c), ")")) return err(`expected ')' at ${peek(c)?.pos ?? "EOF"}`);
    take(c);
    return ok(inner.value);
  }
  if (t.kind === "color") {
    take(c);
    return ok({ kind: "color", color: t.color });
  }
  if (t.kind === "ref") {
    take(c);
    return parseOffset(c, t.name);
  }
  if (t.kind === "num" || isOp(t, "$")) {
    const q = parseQty(c);
    if (!q.ok) return q;
    return ok({ kind: "qty", qty: q.value });
  }
  if (t.kind === "word") {
    if (isOp(peek(c, 1), "(")) {
      const name = t.value;
      take(c);
      const args = parseCallArgs(c, ctx);
      if (!args.ok) return args;
      return ok({ kind: "call", name, args: args.value });
    }
    return parseRef(c);
  }
  return err(`unexpected token at ${t.pos}`);
}

function parseUnary(c: Cursor, ctx: ExprCtx): Result<Expr, string> {
  if (isOp(peek(c), "-")) {
    take(c);
    const r = parseUnary(c, ctx);
    if (!r.ok) return r;
    if (r.value.kind === "qty") {
      return ok({ kind: "qty", qty: { ...r.value.qty, value: -r.value.qty.value } });
    }
    return ok({ kind: "neg", expr: r.value });
  }
  return parseFactor(c, ctx);
}

function parsePow(c: Cursor, ctx: ExprCtx): Result<Expr, string> {
  const base = parseUnary(c, ctx);
  if (!base.ok) return base;
  if (!isOp(peek(c), "^")) return base;
  take(c);
  const exp = parsePow(c, ctx);
  if (!exp.ok) return exp;
  return ok({ kind: "op", op: "^", left: base.value, right: exp.value });
}

function parseMulDiv(c: Cursor, ctx: ExprCtx): Result<Expr, string> {
  const first = parsePow(c, ctx);
  if (!first.ok) return first;
  let left = first.value;
  while (isOp(peek(c), "*") || isOp(peek(c), "/")) {
    const op = (take(c) as Extract<Tok, { kind: "op" }>).value as "*" | "/";
    const right = parsePow(c, ctx);
    if (!right.ok) return right;
    left = { kind: "op", op, left, right: right.value };
  }
  return ok(left);
}

function parseAddSub(c: Cursor, ctx: ExprCtx): Result<Expr, string> {
  const first = parseMulDiv(c, ctx);
  if (!first.ok) return first;
  let left = first.value;
  while (isOp(peek(c), "+") || isOp(peek(c), "-")) {
    const op = (take(c) as Extract<Tok, { kind: "op" }>).value as "+" | "-";
    const right = parseMulDiv(c, ctx);
    if (!right.ok) return right;
    left = { kind: "op", op, left, right: right.value };
  }
  return ok(left);
}

// Comparisons desugar to the `lt/gt/lte/gte/eq/neq` functions (which yield 0/1),
// so the evaluator needs no comparison logic.
function parseCompare(c: Cursor, ctx: ExprCtx): Result<Expr, string> {
  const left = parseAddSub(c, ctx);
  if (!left.ok) return left;
  const t = peek(c);
  if (!t || t.kind !== "op" || CMP_FN[t.value] === undefined) return left;
  take(c);
  const right = parseAddSub(c, ctx);
  if (!right.ok) return right;
  return ok({ kind: "call", name: CMP_FN[t.value], args: [left.value, right.value] });
}

// `cond ? a : b` desugars to `cond(cond, a, b)`; the evaluator returns the
// chosen branch's value (number or color).
function parseTernary(c: Cursor, ctx: ExprCtx): Result<Expr, string> {
  const cond = parseCompare(c, ctx);
  if (!cond.ok) return cond;
  if (!isOp(peek(c), "?")) return cond;
  take(c);
  const a = parseTernary(c, ctx);
  if (!a.ok) return a;
  if (!isOp(peek(c), ":")) return err(`expected ':' at ${peek(c)?.pos ?? "EOF"}`);
  take(c);
  const b = parseTernary(c, ctx);
  if (!b.ok) return b;
  return ok({ kind: "call", name: "cond", args: [cond.value, a.value, b.value] });
}

export function parseExpr(src: string, ctx: ExprCtx): Result<Expr, string> {
  const lx = lex(src, ctx);
  if (!lx.ok) return lx;
  if (lx.value.length === 0) return err("empty expression");
  const c: Cursor = { toks: lx.value, i: 0 };
  const e = parseTernary(c, ctx);
  if (!e.ok) return e;
  if (c.i < c.toks.length) return err(`unexpected token at ${c.toks[c.i].pos}`);
  return e;
}
