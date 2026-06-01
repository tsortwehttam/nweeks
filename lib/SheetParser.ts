import { Result, err, ok } from "./CoreTypings";
import { Cell, Expr, Qty, Row, RowFormat, Sheet, Style } from "./Types";
import { parseExpr, ExprCtx, BUILTINS } from "./ExprParser";
import { PROJECTION_FORMS, DISTRIBUTION_FORMS } from "./Forms";

const SECTION_RE = /^\/\/\s*-{2,}\s*(.+?)\s*-*\s*$/;
const STYLE_RE = /^(.*?)\s*\{([\s\S]*)\}\s*$/;
const STYLE_KEYS = new Set(["fg", "bg", "line", "weight"]);
const EMPTY_STYLE: Style = { fg: null, bg: null, line: null, weight: null, accent: null };

function collapse(s: string): string {
  return s.trim().replace(/\s+/g, " ");
}

type RawRow = { name: string; chart: boolean; style: string | null; cells: string[]; section: string | null };

function scanRaw(src: string): { title: string | null; raws: RawRow[] } {
  const raws: RawRow[] = [];
  let section: string | null = null;
  let title: string | null = null;
  for (const line of src.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith("//")) {
      const m = t.match(SECTION_RE);
      if (m) section = collapse(m[1]);
      continue;
    }
    if (t.startsWith("#")) {
      title = collapse(t.replace(/^#+/, ""));
      continue;
    }
    const parts = line.split("|");
    let head = parts[0].trim();
    // A leading `*` marks the row as plotted on the chart by default.
    const chart = head.startsWith("*");
    if (chart) head = head.slice(1).trim();
    const sm = head.match(STYLE_RE);
    const name = collapse(sm ? sm[1] : head);
    if (!name) continue;
    raws.push({ name, chart, style: sm ? sm[2].trim() : null, cells: parts.slice(1).map((c) => c.trim()), section });
  }
  return { title, raws };
}

// Split a style body on top-level commas, ignoring commas nested in () [] {}.
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c === "(" || c === "[" || c === "{") depth += 1;
    else if (c === ")" || c === "]" || c === "}") depth -= 1;
    else if (c === "," && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out.map((p) => p.trim()).filter(Boolean);
}

function parseStyle(src: string, ctx: ExprCtx): Result<Style, string> {
  const style: Style = { ...EMPTY_STYLE };
  for (const piece of splitTop(src)) {
    const colon = piece.indexOf(":");
    const key = colon >= 0 ? piece.slice(0, colon).trim() : "";
    if (STYLE_KEYS.has(key)) {
      const e = parseExpr(piece.slice(colon + 1), ctx);
      if (!e.ok) return e;
      style[key as "fg" | "bg" | "line" | "weight"] = e.value;
      continue;
    }
    const e = parseExpr(piece, ctx);
    if (!e.ok) return e;
    style.accent = e.value;
  }
  return ok(style);
}

export function classifyCell(raw: string, ctx: ExprCtx): Result<Cell, string> {
  if (!raw) return ok({ kind: "empty" });
  if (raw.startsWith("=")) {
    const e = parseExpr(raw.slice(1), ctx);
    if (!e.ok) return e;
    return ok({ kind: "formula", expr: e.value, raw });
  }
  const e = parseExpr(raw, ctx);
  if (!e.ok) return e;
  return ok({ kind: "value", expr: e.value, raw });
}

// Format is driven by the magnitude a row carries, not by rate/until arguments
// of a projection (a `+5%/mo` rate must not make a units row read as percent).
function leadExpr(e: Expr): Expr {
  if (e.kind === "call" && (PROJECTION_FORMS.has(e.name) || DISTRIBUTION_FORMS.has(e.name)) && e.args[0]) {
    return leadExpr(e.args[0]);
  }
  return e;
}

// Only a direct leading literal sets format. A composite formula like
// `Revenue * 8%` infers nothing, so a stray `%`/`$` never mislabels the row.
function directQty(cell: Cell): Qty | null {
  if (cell.kind === "empty") return null;
  const e = leadExpr(cell.expr);
  if (e.kind === "qty") return e.qty;
  if (e.kind === "neg" && e.expr.kind === "qty") return e.expr.qty;
  return null;
}

function inferFormat(cells: Cell[]): RowFormat {
  let pct = false;
  for (const c of cells) {
    const q = directQty(c);
    if (!q) continue;
    if (q.currency) return "currency";
    if (q.pct) pct = true;
  }
  return pct ? "percent" : "number";
}

export function parseSheet(src: string): Result<Sheet, string> {
  const { title, raws } = scanRaw(src);
  const names = new Set<string>();
  for (const r of raws) {
    if (BUILTINS.has(r.name)) return err(`row name '${r.name}' is reserved`);
    if (names.has(r.name)) return err(`duplicate row '${r.name}'`);
    names.add(r.name);
  }
  const ctx: ExprCtx = { names };
  const rows: Row[] = [];
  for (const r of raws) {
    const cells: Cell[] = [];
    for (let i = 0; i < r.cells.length; i += 1) {
      const cell = classifyCell(r.cells[i], ctx);
      if (!cell.ok) return err(`in row '${r.name}' week ${i}: ${cell.error}`);
      cells.push(cell.value);
    }
    const style = r.style ? parseStyle(r.style, ctx) : ok(EMPTY_STYLE);
    if (!style.ok) return err(`in row '${r.name}' style: ${style.error}`);
    rows.push({
      name: r.name,
      cells,
      section: r.section,
      format: inferFormat(cells),
      chart: r.chart,
      style: style.value,
      styleSrc: r.style,
    });
  }
  return ok({ title, rows });
}
