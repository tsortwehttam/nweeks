import { parseSheet, classifyCell } from "../../lib/SheetParser";
import { BUILTINS } from "../../lib/ExprParser";
import { renderGrid, RenderedGrid } from "../../lib/Evaluator";
import { toSource } from "../../lib/Render";
import { Sheet, Cell } from "../../lib/Types";
import { Result, err, ok } from "../../lib/CoreTypings";

export type EngineState = {
  source: string;
  weeks: number;
  sheet: Sheet | null;
  grid: RenderedGrid | null;
  error: string | null;
};

export function buildState(source: string, weeks: number, scenario: string | null): EngineState {
  const sheet = parseSheet(source);
  if (!sheet.ok) return { source, weeks, sheet: null, grid: null, error: sheet.error };
  // A scenario the user picked may vanish on edit; fall back to base instead of erroring.
  const active = sheet.value.scenarios.some((s) => s.name === scenario) ? scenario : null;
  const grid = renderGrid(sheet.value, weeks, active);
  if (!grid.ok) return { source, weeks, sheet: sheet.value, grid: null, error: grid.error };
  return { source, weeks, sheet: sheet.value, grid: grid.value, error: null };
}

function names(sheet: Sheet): Set<string> {
  return new Set(sheet.rows.map((r) => r.name));
}

export function rawAt(sheet: Sheet, rowIdx: number, w: number): string {
  const c = sheet.rows[rowIdx]?.cells[w];
  return c && c.kind !== "empty" ? c.raw : "";
}

// Set one week's cell from raw text (value or `=`), re-serialize. The new
// source flows back through buildState, so formats and refs re-derive cleanly.
export function setCell(sheet: Sheet, rowIdx: number, w: number, text: string): Result<string, string> {
  const cell = classifyCell(text.trim(), { names: names(sheet) });
  if (!cell.ok) return cell;
  const rows = sheet.rows.map((r, i) => {
    if (i !== rowIdx) return r;
    const cells = r.cells.slice();
    while (cells.length <= w) cells.push({ kind: "empty" } as Cell);
    cells[w] = cell.value;
    return { ...r, cells };
  });
  return ok(toSource({ ...sheet, rows }));
}

export function addRow(sheet: Sheet, name: string, first: string): Result<string, string> {
  const n = name.trim();
  if (!n) return err("row name is required");
  if (BUILTINS.has(n)) return err(`row name '${n}' is reserved`);
  if (names(sheet).has(n)) return err(`duplicate row '${n}'`);
  const cell = classifyCell(first.trim(), { names: new Set([...names(sheet), n]) });
  if (!cell.ok) return cell;
  const section = sheet.rows[sheet.rows.length - 1]?.section ?? null;
  const style = { fg: null, bg: null, line: null, weight: null, bold: null, accent: null };
  const row = { name: n, cells: [cell.value], section, note: null, format: "number" as const, chart: false, style, styleSrc: null, agg: null };
  return ok(toSource({ ...sheet, rows: [...sheet.rows, row] }));
}
