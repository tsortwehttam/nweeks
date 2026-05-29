import { parseSheet } from "../../lib/SheetParser";
import { renderGrid, RenderedGrid } from "../../lib/Evaluator";

export type EngineState = {
  source: string;
  weeks: number;
  grid: RenderedGrid | null;
  error: string | null;
};

export function buildState(source: string, weeks: number): EngineState {
  const sheet = parseSheet(source);
  if (!sheet.ok) return { source, weeks, grid: null, error: sheet.error };
  const grid = renderGrid(sheet.value, weeks);
  if (!grid.ok) return { source, weeks, grid: null, error: grid.error };
  return { source, weeks, grid: grid.value, error: null };
}

export async function saveSource(source: string): Promise<void> {
  await fetch("/api/source", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source }),
  });
}
