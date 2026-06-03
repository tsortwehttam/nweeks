import type { Cell as XlsxCell, SheetData as XlsxData } from "write-excel-file/browser";
import { RenderedGrid, RenderedRow } from "./Evaluator";
import { Cell, Row, RowFormat, Sheet } from "./Types";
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
  let section: string | null = null;
  for (const r of sheet.rows) {
    if (r.section !== section) {
      section = r.section;
      if (section) lines.push("", `// --- ${section} ---`);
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

export function toCsv(grid: RenderedGrid): string {
  const header = ["Row", ...weekHeaders(grid.weeks)];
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

export function toXlsx(grid: RenderedGrid): XlsxData {
  const head = (s: string): XlsxCell => ({ value: s, type: String, fontWeight: "bold" });
  const header = [head("Row"), ...weekHeaders(grid.weeks).map(head)];
  const layout = xlsxLayout(grid);
  const rows: XlsxCell[][] = [];
  let section: string | null = null;
  for (const r of grid.rows) {
    if (r.hidden) continue;
    if (r.section !== section) {
      section = r.section;
      if (section) rows.push([head(section)]);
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
