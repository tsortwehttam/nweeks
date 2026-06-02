import { Result, err, ok } from "./CoreTypings";
import { Cell, Sheet } from "./Types";
import { inferFormat, resolveFormats } from "./SheetParser";

// Overlay scenario cells onto base by week index: a non-empty override wins,
// an empty cell falls through to the base rule.
function overlay(base: Cell[], over: Cell[]): Cell[] {
  const n = Math.max(base.length, over.length);
  const out: Cell[] = [];
  for (let i = 0; i < n; i += 1) {
    const o = over[i];
    out.push(o && o.kind !== "empty" ? o : base[i] ?? { kind: "empty" });
  }
  return out;
}

// Apply a named scenario, returning a derived sheet the evaluator renders as-is.
// Dependent rows recompute for free against the merged cells.
export function applyScenario(sheet: Sheet, name: string): Result<Sheet, string> {
  const sc = sheet.scenarios.find((s) => s.name === name);
  if (!sc) return err(`unknown scenario '${name}'`);
  const over = new Map(sc.rows.map((r) => [r.name, r] as const));
  const rows = sheet.rows.map((r) => {
    const o = over.get(r.name);
    if (!o) return r;
    const cells = overlay(r.cells, o.cells);
    return { ...r, cells, format: inferFormat(cells) };
  });
  return ok({ ...sheet, rows: resolveFormats(rows) });
}
