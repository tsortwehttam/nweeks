import { Result, err, ok } from "./CoreTypings";
import { Cell, Expr, Qty, Row, RowFormat, Sheet } from "./Types";
import { parseExpr, ExprCtx, BUILTINS } from "./ExprParser";
import { PROJECTION_FORMS, DISTRIBUTION_FORMS } from "./Forms";

const SECTION_RE = /^\/\/\s*-{2,}\s*(.+?)\s*-*\s*$/;

function collapse(s: string): string {
  return s.trim().replace(/\s+/g, " ");
}

type RawRow = { name: string; cells: string[]; section: string | null };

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
    const name = collapse(parts[0]);
    if (!name) continue;
    raws.push({ name, cells: parts.slice(1).map((c) => c.trim()), section });
  }
  return { title, raws };
}

function classifyCell(raw: string, ctx: ExprCtx): Result<Cell, string> {
  if (!raw) return ok({ kind: "empty" });
  if (raw.startsWith("->")) {
    const e = parseExpr(raw.slice(2), ctx);
    if (!e.ok) return e;
    return ok({ kind: "proj", expr: e.value, raw });
  }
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
    rows.push({
      name: r.name,
      cells,
      section: r.section,
      format: inferFormat(cells),
      chart: true,
    });
  }
  return ok({ title, rows });
}
