import type { Cell as XlsxCell, SheetData as XlsxData } from "write-excel-file/browser";
import { periodIndex, RenderedGrid, RenderedRow } from "./Evaluator";
import { AggMode, Cell, Row, RowFormat, Sheet } from "./Types";
import { WEEKS_PER } from "./Periods";
import { fmtDate, fromSerial } from "./DateHelpers";
import { Layout, hasRef, toFormula } from "./XlsxFormula";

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

<<<<<<< HEAD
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

export function toXlsx(grid: RenderedGrid): XlsxData {
  const head = (s: string): XlsxCell => ({ value: s, type: String, fontWeight: "bold" });
  const header = [head("Row"), ...weekHeaders(grid.weeks).map(head)];
  const layout = xlsxLayout(grid);
=======
export function toXlsx(grid: RenderedGrid, headers?: string[]): XlsxData {
  const head = (s: string): XlsxCell => ({ value: s, type: String, fontWeight: "bold" });
  const cols = headers ?? weekHeaders(grid.weeks);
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
>>>>>>> 92c127f (wip)
  const rows: XlsxCell[][] = [];
  let section: string | null = null;
  for (const r of grid.rows) {
    if (r.hidden) continue;
    if (r.section !== section) {
      section = r.section;
      if (section) rows.push([sectionCell(section)]);
    }
    const cells = r.values.map((v, w) => {
      const e = r.exprs[w];
      // Dates use a model-specific day serial that isn't an Excel serial, so
      // keep those static; everything else becomes a live formula when it can.
      if (e && r.format !== "date" && hasRef(e)) {
        const f = toFormula(e, w, layout);
        if (f !== null) return { value: f, type: "Formula", format: XLSX_FORMAT[r.format] } as XlsxCell;
      }
      return xlsxCell(v, r.format);
    });
    rows.push([{ value: r.name, type: String }, ...cells]);
  }
  return [header, ...rows];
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
