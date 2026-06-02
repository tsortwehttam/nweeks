import { Result, err, ok } from "./CoreTypings";
import { parseSheet } from "./SheetParser";
import { renderGrid, RenderedGrid } from "./Evaluator";

export { parseSheet, classifyCell } from "./SheetParser";
export { BUILTINS } from "./ExprParser";
export type { ExprCtx } from "./ExprParser";
export { renderGrid } from "./Evaluator";
export type { RenderedGrid, RenderedRow } from "./Evaluator";
export { toCsv, toTable, toSource, fmtDisplay, fmtNum } from "./Render";
export { applyScenario } from "./ScenarioUtils";
export type { Sheet, Row, Cell, Expr, Qty, Scenario } from "./Types";

export const DEFAULT_WEEKS = 13;

export function render(src: string, weeks: number, scenario: string | null): Result<RenderedGrid, string> {
  const sheet = parseSheet(src);
  if (!sheet.ok) return err(sheet.error);
  return renderGrid(sheet.value, weeks, scenario);
}

export { ok, err };
export type { Result };
