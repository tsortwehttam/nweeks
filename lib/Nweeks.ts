import { Result, err, ok } from "./CoreTypings";
import { parseSheet } from "./SheetParser";
import { renderGrid, RenderedGrid } from "./Evaluator";

export { parseSheet } from "./SheetParser";
export { renderGrid } from "./Evaluator";
export type { RenderedGrid, RenderedRow } from "./Evaluator";
export { toCsv, toTable, fmtDisplay, fmtNum } from "./Render";
export type { Sheet, Row, Cell, Expr, Qty } from "./Types";

export const DEFAULT_WEEKS = 13;

export function render(src: string, weeks: number): Result<RenderedGrid, string> {
  const sheet = parseSheet(src);
  if (!sheet.ok) return err(sheet.error);
  return renderGrid(sheet.value, weeks);
}

export { ok, err };
export type { Result };
