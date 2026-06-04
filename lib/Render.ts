import type { Cell as XlsxCell, SheetData as XlsxData } from "write-excel-file/browser";
import { periodIndex, projStep, RenderedGrid, RenderedRow } from "./Evaluator";
import { AggMode, Cell, Row, RowFormat, Sheet } from "./Types";
import { WEEKS_PER } from "./Periods";
import { PROJECTION_FORMS } from "./Forms";
import { fmtDate, fromSerial } from "./DateHelpers";
import { Layout, aggFormula, cellRef, hasRef, toFormula } from "./XlsxFormula";

export const WEEKLY_SHEET = "Weekly";
export const MONTHLY_SHEET = "Monthly";

const cellRaw = (c: Cell): string => (c.kind === "empty" ? "" : c.raw);

function rowLine(r: Row): string {
  const cells = r.cells.map(cellRaw);
  while (cells.length && cells[cells.length - 1] === "") cells.pop();
  const label = r.styleSrc ? `${r.name} {${r.styleSrc}}` : r.name;
  const head = r.chart ? `*${label}` : label;
  const line = [head, ...cells].join(" | ");
  return r.note ? `${line}  // ${r.note}` : line;
}

export function fmtNum(n: number, dp = 4): string {
  if (!Number.isFinite(n)) return "";
  return String(Math.round(n * 10 ** dp) / 10 ** dp);
}

// Group the integer part of a numeric string with thousands commas, keeping any
// sign and decimals: "-1234.5" -> "-1,234.5".
function withCommas(s: string): string {
  const neg = s.startsWith("-");
  const [int, frac] = (neg ? s.slice(1) : s).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${grouped}${frac ? `.${frac}` : ""}`;
}

export function fmtDisplay(n: number, fmt: RenderedRow["format"]): string {
  if (!Number.isFinite(n)) return "—";
  if (fmt === "currency") return n === 0 ? "$0" : `${n < 0 ? "-$" : "$"}${withCommas(Math.abs(n).toFixed(2))}`;
  if (fmt === "percent") return `${withCommas(fmtNum(n * 100, 2))}%`;
  if (fmt === "date") return fmtDate(n);
  return withCommas(fmtNum(n, 2));
}

// Serialize a sheet back to `.nweeks` text. Cells keep their original `raw`, so
// a parse → edit → toSource round-trip is the single source of truth for the UI.
export function toSource(sheet: Sheet): string {
  const lines: string[] = [];
  if (sheet.title) lines.push(`// === ${sheet.title} ===`);
  const m = sheet.meta;
  if (m.weeks !== null) lines.push(`__weeks__ | ${m.weeks}`);
  if (m.scale !== null) lines.push(`__scale__ | ${m.scale ? 1 : 0}`);
  if (m.fit !== null) lines.push(`__fit__ | ${m.fit ? 1 : 0}`);
  const secSrc = new Map(sheet.sections.map((s) => [s.name, s.styleSrc]));
  let section: string | null = null;
  for (const r of sheet.rows) {
    if (r.section !== section) {
      section = r.section;
      if (section) {
        const ss = secSrc.get(section);
        lines.push("", ss ? `// --- ${section} --- {${ss}}` : `// --- ${section} ---`);
      }
    }
    lines.push(rowLine(r));
  }
  for (const sc of sheet.scenarios) {
    lines.push("", `#${sc.name} {`);
    for (const r of sc.rows) lines.push(`  ${rowLine(r)}`);
    lines.push("}");
  }
  return `${lines.join("\n")}\n`;
}

function csvCell(s: string): string {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function weekHeaders(weeks: number): string[] {
  return Array.from({ length: weeks }, (_, i) => `W${i}`);
}

// Group week indices into period-months on the absolute week grid (a month is
// 52/12 ≈ 4.333 weeks), so months line up with `front`/`back`/`grow(/mo)`.
function monthGroups(weeks: number): number[][] {
  const wpm = WEEKS_PER.mo;
  const groups: number[][] = [];
  for (let w = 0; w < weeks; w += 1) (groups[periodIndex(w, wpm)] ??= []).push(w);
  return groups.filter((g) => g && g.length > 0);
}

function aggMode(r: RenderedRow): AggMode {
  return r.agg ?? (r.format === "date" ? "first" : "sum");
}

function aggOne(vals: number[], idxs: number[], mode: AggMode): number {
  const xs = idxs.map((i) => vals[i]).filter(Number.isFinite);
  if (xs.length === 0) return NaN;
  if (mode === "first") return xs[0];
  if (mode === "last") return xs[xs.length - 1];
  if (mode === "min") return Math.min(...xs);
  if (mode === "max") return Math.max(...xs);
  const sum = xs.reduce((a, b) => a + b, 0);
  return mode === "avg" ? sum / xs.length : sum;
}

// Collapse a weekly grid into one column per period-month, aggregating each row
// by its `agg` rule. Returns the rolled grid plus `M1…Mn` column labels.
export function monthlyGrid(grid: RenderedGrid): { grid: RenderedGrid; labels: string[] } {
  const groups = monthGroups(grid.weeks);
  const labels = groups.map((_, i) => `M${i + 1}`);
  const rows = grid.rows.map((r) => {
    const mode = aggMode(r);
    return { ...r, values: groups.map((idxs) => aggOne(r.values, idxs, mode)), kinds: groups.map(() => "derived" as const) };
  });
  return { grid: { ...grid, weeks: groups.length, rows }, labels };
}

export function toCsv(grid: RenderedGrid, headers?: string[]): string {
  const header = ["Row", ...(headers ?? weekHeaders(grid.weeks))];
  const lines = [header.map(csvCell).join(",")];
  for (const row of grid.rows) {
    if (row.hidden) continue;
    const fmt = (v: number) => (row.format === "date" ? fmtDate(v) : fmtNum(v));
    lines.push([row.name, ...row.values.map(fmt)].map(csvCell).join(","));
  }
  return `${lines.join("\n")}\n`;
}

const XLSX_FORMAT: Record<RowFormat, string> = {
  number: "#,##0.00",
  currency: '"$"#,##0.00',
  percent: "0.00%",
  date: "m/d/yyyy",
};

function xlsxCell(v: number, fmt: RowFormat): XlsxCell {
  if (!Number.isFinite(v)) return null;
  if (fmt === "date") return { value: fromSerial(Math.round(v)), type: Date, format: XLSX_FORMAT.date };
  return { value: v, type: Number, format: XLSX_FORMAT[fmt] };
}

// Map each visible row to its emitted Excel row, mirroring the layout below
// (section headers occupy a line, hidden rows are skipped). Week 0 is column B
// since column A holds row labels.
function xlsxLayout(grid: RenderedGrid): Layout {
  const rowOf = new Map<string, number>();
  let line = 2; // header occupies row 1
  let section: string | null = null;
  for (const r of grid.rows) {
    if (r.hidden) continue;
    if (r.section !== section) {
      section = r.section;
      if (section) line += 1;
    }
    rowOf.set(r.name, line);
    line += 1;
  }
  return { rowOf, firstCol: 2 };
}

function formulaCell(f: string, fmt: RowFormat): XlsxCell {
  return { value: f, type: "Formula", format: XLSX_FORMAT[fmt] };
}

// Shared sheet skeleton: a bold header, styled section heading rows, and one
// labelled row per visible row whose body cells come from `cellAt`.
function buildSheet(grid: RenderedGrid, cols: string[], cellAt: (r: RenderedRow, i: number) => XlsxCell): XlsxData {
  const head = (s: string): XlsxCell => ({ value: s, type: String, fontWeight: "bold" });
  const header = [head("Row"), ...cols.map(head)];
  const secStyles = new Map(grid.sections.map((s) => [s.name, s]));
  const sectionCell = (name: string): XlsxCell => {
    const s = secStyles.get(name);
    return {
      value: name,
      type: String,
      fontWeight: s ? (s.bold ? "bold" : undefined) : "bold",
      textColor: s?.fg ?? undefined,
      backgroundColor: s?.bg ?? undefined,
      columnSpan: cols.length + 1,
    };
  };
  const rows: XlsxCell[][] = [];
  let section: string | null = null;
  for (const r of grid.rows) {
    if (r.hidden) continue;
    if (r.section !== section) {
      section = r.section;
      if (section) rows.push([sectionCell(section)]);
    }
    rows.push([{ value: r.name, type: String }, ...cols.map((_, i) => cellAt(r, i))]);
  }
  return [header, ...rows];
}

const TOTAL_COL = "Total";

// Weekly export: each cell is a live formula when its expression has a clean
// Excel analog, else the static number. A trailing Total column folds the row
// by its `agg` rule. Dates stay static (model day-serials aren't Excel serials).
export function toXlsx(grid: RenderedGrid): XlsxData {
  const layout = xlsxLayout(grid);
  const cols = [...weekHeaders(grid.weeks), TOTAL_COL];
  const allWeeks = Array.from({ length: grid.weeks }, (_, w) => w);
  return buildSheet(grid, cols, (r, i) => (i === grid.weeks ? aggCell(r, layout, allWeeks) : weekCell(r, i, layout)));
}

// A spread projection filled forward keeps the same Expr object across its span,
// so when week w-1 runs the same rule it's a continuation: chain off the prior
// cell as a live recurrence (`=B2*g` / `=B2+d`). The span's first week falls
// through to its static value, anchoring the chain at the right level.
function projChain(r: RenderedRow, w: number, layout: Layout): XlsxCell | null {
  const e = r.exprs[w];
  if (!e || w === 0 || r.exprs[w - 1] !== e || e.kind !== "call" || !PROJECTION_FORMS.has(e.name)) return null;
  const step = projStep(e.name, e.args);
  const prev = cellRef(layout, r.name, w - 1);
  if (!step || prev === null || r.format === "date") return null;
  const body = step.op === "mul" ? `(${prev}*${step.k})` : step.k === 0 ? prev : `(${prev}+${step.k})`;
  return formulaCell(body, r.format);
}

function weekCell(r: RenderedRow, w: number, layout: Layout): XlsxCell {
  const chained = projChain(r, w, layout);
  if (chained !== null) return chained;
  const e = r.exprs[w];
  if (e && r.format !== "date" && hasRef(e)) {
    const f = toFormula(e, w, layout);
    if (f !== null) return formulaCell(f, r.format);
  }
  return xlsxCell(r.values[w], r.format);
}

// One aggregated cell over the contiguous week span `idxs`: a live formula when
// the row has an Excel analog, else the statically rolled-up number. `layout`
// may carry a `sheet` to produce a cross-sheet reference.
function aggCell(r: RenderedRow, layout: Layout, idxs: number[]): XlsxCell {
  const mode = aggMode(r);
  const f = r.format === "date" ? null : aggFormula(mode, layout, r.name, idxs[0], idxs[idxs.length - 1]);
  return f === null ? xlsxCell(aggOne(r.values, idxs, mode), r.format) : formulaCell(f, r.format);
}

// Monthly rollup as a second sheet: each cell is a live cross-sheet formula
// (`=SUM(Weekly!B2:E2)`, etc.) aggregating that month's weeks by the row's `agg`
// rule, so editing a weekly cell reflows the months. Pair with `toXlsx` as the
// `Weekly` sheet in the workbook; on its own the references dangle.
export function toXlsxMonthly(grid: RenderedGrid): XlsxData {
  const layout: Layout = { ...xlsxLayout(grid), sheet: WEEKLY_SHEET };
  const groups = monthGroups(grid.weeks);
  const cols = groups.map((_, i) => `M${i + 1}`);
  return buildSheet(grid, cols, (r, i) => aggCell(r, layout, groups[i]));
}

export function toTable(grid: RenderedGrid): string {
  const cols = weekHeaders(grid.weeks);
  const visible = grid.rows.filter((r) => !r.hidden);
  const nameW = Math.max(3, ...visible.map((r) => r.name.length));
  const cells = visible.map((r) => r.values.map((v) => fmtDisplay(v, r.format)));
  const colW = cols.map((c, i) => Math.max(c.length, ...cells.map((row) => row[i]?.length ?? 0)));
  const out: string[] = [];
  let section: string | null = null;
  const head = `${"Row".padEnd(nameW)}  ${cols.map((c, i) => c.padStart(colW[i])).join("  ")}`;
  out.push(head);
  for (let r = 0; r < visible.length; r += 1) {
    const row = visible[r];
    if (row.section !== section) {
      section = row.section;
      if (section) out.push(`-- ${section} --`);
    }
    const vals = cells[r].map((v, i) => v.padStart(colW[i])).join("  ");
    out.push(`${row.name.padEnd(nameW)}  ${vals}`);
  }
  return out.join("\n");
}
