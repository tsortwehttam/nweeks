import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CellKind, CellStyle, RenderedGrid } from "../../lib/Evaluator";
import writeXlsxFile from "write-excel-file/browser";
import { MONTHLY_SHEET, WEEKLY_SHEET, fmtDisplay, monthlyGrid, toCsv, toXlsx, toXlsxMonthly } from "../../lib/Render";
import { EMPTY_META, Meta, RowFormat, Sheet } from "../../lib/Types";
import { Chart, lineColor } from "./Chart";
import { addRow, buildState, rawAt, setCell } from "./engine";
import { useColWidths } from "./hooks/useColWidths";
import { useChartHeight } from "./hooks/useChartHeight";
import { useScrollSync } from "./hooks/useScrollSync";

function download(name: string, data: Blob | string, mime?: string): void {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function DownloadMenu({ source, grid }: { source: string; grid: RenderedGrid }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => (ref.current && !ref.current.contains(e.target as Node) ? setOpen(false) : null);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  async function pick(kind: "csv" | "csv-mo" | "xlsx" | "xlsx-mo" | "nweeks") {
    setOpen(false);
    if (kind === "csv") download("model.csv", toCsv(grid), "text/csv");
    else if (kind === "csv-mo") {
      const m = monthlyGrid(grid);
      download("model-monthly.csv", toCsv(m.grid, m.labels), "text/csv");
    } else if (kind === "xlsx") download("model.xlsx", await writeXlsxFile(toXlsx(grid)).toBlob());
    else if (kind === "xlsx-mo") {
      const book = [
        { data: toXlsx(grid), sheet: WEEKLY_SHEET },
        { data: toXlsxMonthly(grid), sheet: MONTHLY_SHEET },
      ];
      download("model-monthly.xlsx", await writeXlsxFile(book).toBlob());
    } else download("model.nweeks", source, "text/plain");
  }

  return (
    <div className="dl" ref={ref}>
      <button className="dl-btn" title="Download" onClick={() => setOpen((o) => !o)}>
        ↓
      </button>
      {open ? (
        <div className="dl-menu">
          <button onClick={() => pick("csv")}>.csv · weeks</button>
          <button onClick={() => pick("csv-mo")}>.csv · months</button>
          <button onClick={() => pick("xlsx")}>.xlsx · weeks</button>
          <button onClick={() => pick("xlsx-mo")}>.xlsx · months</button>
          <button onClick={() => pick("nweeks")}>.nweeks</button>
        </div>
      ) : null}
    </div>
  );
}

function ModeToggle({ mode, onChange }: { mode: "table" | "code"; onChange: (m: "table" | "code") => void }) {
  return (
    <span className="mode-toggle" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <button className={mode === "table" ? "on" : ""} onClick={() => onChange("table")}>
        Table
      </button>
      <button className={mode === "code" ? "on" : ""} onClick={() => onChange("code")}>
        Code
      </button>
    </span>
  );
}

function rawFromVal(v: number): string {
  return String(Math.round(v * 1e4) / 1e4);
}

function stepFor(v: number): number {
  const a = Math.abs(v);
  if (a < 1e-9) return 0.1;
  return 10 ** Math.floor(Math.log10(a)) / 10;
}

// Arrow-step a bare number, keeping any `$` prefix / `%` suffix. Returns null
// when the text isn't a plain number (e.g. a formula or unit like `1000/mo`).
function stepText(t: string, dir: number): string | null {
  const m = t.trim().match(/^(\$)?(-?\d*\.?\d+)(%)?$/);
  if (!m) return null;
  const n = Number(m[2]);
  const next = Math.round((n + stepFor(n) * dir) * 1e4) / 1e4;
  return `${m[1] ?? ""}${next}${m[3] ?? ""}`;
}

function NoteTip({ note }: { note: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  return (
    <span
      ref={ref}
      className="note-mark"
      onPointerEnter={() => ref.current && setBox(ref.current.getBoundingClientRect())}
      onPointerLeave={() => setBox(null)}
    >
      ⓘ
      {box
        ? createPortal(
            <span className="note-tip" style={{ top: box.bottom + 4, left: Math.min(box.left, window.innerWidth - 320) }}>
              {note}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}

function Cell({
  value,
  fmt,
  style,
  kind,
  raw,
  selected,
  editing,
  onSelect,
  onEdit,
  onEditDone,
  onText,
}: {
  value: number;
  fmt: RowFormat;
  style: CellStyle;
  kind: CellKind;
  raw: string;
  selected: boolean;
  editing: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onEditDone: (move: boolean) => void;
  onText: (t: string) => void;
}) {
  const td = useRef<HTMLTableCellElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [t, setT] = useState("");
  const [box, setBox] = useState<DOMRect | null>(null);
  const seed = useRef("");

  useEffect(() => {
    if (!editing || !td.current) return;
    seed.current = raw || rawFromVal(value);
    setT(seed.current);
    setBox(td.current.getBoundingClientRect());
  }, [editing]);

  useEffect(() => {
    if (editing && box) input.current?.select();
  }, [editing, box]);

  function close(commitIt: boolean, move: boolean) {
    if (commitIt && t !== seed.current) onText(t);
    setBox(null);
    onEditDone(move);
  }

  function onDown(e: React.PointerEvent) {
    if (editing) return;
    e.preventDefault();
    onSelect();
  }

  // Monospace: width tracks char count exactly, no DOM measuring needed. Editor
  // sits flush over the cell, growing rightward past it only when text is longer.
  const chars = Math.max(t.length + 1, 4);
  const approxW = box ? Math.max(box.width, chars * 7.8 + 8) : 0;
  const left = box ? Math.max(8, Math.min(box.left, window.innerWidth - approxW - 8)) : 0;

  return (
    <td
      ref={td}
      className={`cell fx-${kind}${selected ? " sel" : ""}`}
      style={{ color: style.fg ?? undefined, background: style.bg ?? undefined, fontWeight: style.bold ? 700 : undefined }}
      title={raw || undefined}
      onPointerDown={onDown}
      onDoubleClick={onEdit}
    >
      <span className="cell-val">{fmtDisplay(value, fmt)}</span>
      {editing && box
        ? createPortal(
            <input
              ref={input}
              className="cell-editor"
              style={{ top: box.top, left, height: box.height, width: approxW }}
              value={t}
              spellCheck={false}
              autoFocus
              onChange={(e) => setT(e.target.value)}
              onBlur={() => close(true, false)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  close(true, true);
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  close(false, false);
                }
                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  const next = stepText(t, e.key === "ArrowUp" ? 1 : -1);
                  if (next !== null) {
                    e.preventDefault();
                    setT(next);
                  }
                }
              }}
            />,
            document.body,
          )
        : null}
    </td>
  );
}

// URL param wins; else the file's `__weeks__`/`__scale__`/`__fit__` directive
// seeds the default; else the built-in fallback.
function readParams(meta: Meta) {
  const p = new URLSearchParams(window.location.search);
  return {
    weeks: Number(p.get("weeks")) || meta.weeks || 13,
    scale: p.has("scale") ? p.get("scale") !== "0" : meta.scale ?? true,
    fit: p.has("fit") ? p.get("fit") !== "0" : meta.fit ?? true,
  };
}

export function App({ initialSource }: { initialSource: string }) {
  const init = readParams(buildState(initialSource, 13, null).sheet?.meta ?? EMPTY_META);
  const [source, setSource] = useState(initialSource);
  const [weeks, setWeeks] = useState(init.weeks);
  const [scenario, setScenario] = useState<string | null>(null);
  // Rows marked with a leading `*` plot by default.
  const [selected, setSelected] = useState<string[]>(
    () => buildState(initialSource, 13, null).grid?.rows.filter((r) => r.chart && !r.hidden).map((r) => r.name) ?? [],
  );
  const [editErr, setEditErr] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newCell, setNewCell] = useState("");
  const [mode, setMode] = useState<"table" | "code">("table");
  const [normalize, setNormalize] = useState(init.scale);
  const [sel, setSel] = useState<{ i: number; w: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const state = useMemo(() => buildState(source, weeks, scenario), [source, weeks, scenario]);
  // Keep the last successful render so a parse/eval error shows what it can
  // instead of blanking the page.
  const lastGood = useRef<{ sheet: Sheet; grid: RenderedGrid } | null>(null);
  if (state.sheet && state.grid) lastGood.current = { sheet: state.sheet, grid: state.grid };
  const sheet = state.sheet ?? lastGood.current?.sheet ?? null;
  const grid = state.grid ?? lastGood.current?.grid ?? null;
  const error = state.error ?? editErr;
  const { widthOf, isSel, onHeadClick, onResizeStart, squish, toggleSquish } = useColWidths(grid?.weeks ?? 0, init.fit);
  const chart = useChartHeight();
  const sync = useScrollSync();

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    p.set("weeks", String(weeks));
    p.set("scale", normalize ? "1" : "0");
    p.set("fit", squish ? "1" : "0");
    window.history.replaceState(null, "", "?" + p.toString());
  }, [weeks, normalize, squish]);
  const weekW = Array.from({ length: grid?.weeks ?? 0 }, (_, w) => widthOf(w + 1));

  // Sheets-style single-cell navigation: arrows/Tab move the selection, Enter
  // opens the cell editor. Inactive while editing or off the table view.
  useEffect(() => {
    if (mode !== "table" || !sel || editing || !grid) return;
    const R = grid.rows.length;
    const C = grid.weeks;
    function onKey(e: KeyboardEvent) {
      const el = document.activeElement;
      if (el && /^(input|textarea|select)$/i.test(el.tagName)) return;
      if (e.key === "Enter") {
        e.preventDefault();
        return setEditing(true);
      }
      let { i, w } = sel!;
      if (e.key === "ArrowUp") i -= 1;
      else if (e.key === "ArrowDown") i += 1;
      else if (e.key === "ArrowLeft") w -= 1;
      else if (e.key === "ArrowRight") w += 1;
      else if (e.key === "Tab") {
        w += e.shiftKey ? -1 : 1;
        if (w >= C) (w = 0), (i += 1);
        if (w < 0) (w = C - 1), (i -= 1);
      } else return;
      e.preventDefault();
      setSel({ i: Math.max(0, Math.min(R - 1, i)), w: Math.max(0, Math.min(C - 1, w)) });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, sel, editing, grid]);

  function toggle(name: string) {
    setSelected((s) => (s.includes(name) ? s.filter((n) => n !== name) : [...s, name]));
  }
  function commit(r: { ok: true; value: string } | { ok: false; error: string }) {
    if (!r.ok) {
      setEditErr(r.error);
      return;
    }
    setEditErr(null);
    setSource(r.value);
  }
  function commitCell(i: number, w: number, text: string) {
    if (sheet) commit(setCell(sheet, i, w, text));
  }
  function submitRow() {
    if (!sheet) return;
    const r = addRow(sheet, newName, newCell || "0");
    if (!r.ok) return setEditErr(r.error);
    setEditErr(null);
    setSource(r.value);
    setNewName("");
    setNewCell("");
  }

  const rows = (grid?.rows ?? [])
    .map((r, i) => ({
      r,
      i,
      head: r.section && r.section !== grid!.rows[i - 1]?.section ? r.section : null,
    }))
    .filter((x) => !x.r.hidden);

  return (
    <div className="app">
      <header className="bar">
        <span className="brand">📅 nweeks</span>
        {grid?.title ? <span className="title">{grid.title}</span> : null}
        {sheet && sheet.scenarios.length ? (
          <select
            className="scenario"
            value={scenario ?? ""}
            onChange={(e) => setScenario(e.target.value || null)}
          >
            <option value="">Base</option>
            {sheet.scenarios.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        ) : null}
        {error ? (
          <span className="bar-error" title={error}>
            {error}
          </span>
        ) : null}
        <span className="spacer" />
        <span className="view-ctl">
          <button
            className={squish ? "on" : ""}
            title="Fit all columns within the window"
            onClick={toggleSquish}
          >
            ⇔ Fit
          </button>
          <button
            className={normalize ? "on" : ""}
            title="Scale each line to its own min/max"
            onClick={() => setNormalize((n) => !n)}
          >
            ≁ Scale
          </button>
        </span>
        <label className="weeks">
          weeks
          <input type="range" min={1} max={104} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} />
          <input
            type="number"
            min={1}
            max={520}
            value={weeks}
            onChange={(e) => setWeeks(Number(e.target.value) || 1)}
          />
        </label>
        {grid ? <DownloadMenu source={source} grid={grid} /> : null}
      </header>

      <section className="view">
        {grid ? (
          <Chart
            grid={grid}
            selected={selected}
            weekW={weekW}
            headW={widthOf(0)}
            height={chart.height}
            scrollRef={sync.b}
            normalize={normalize}
          />
        ) : null}
        <div className="vsplit" onPointerDown={chart.onResizeStart} />
        {grid ? (
          <div className={`table-area${mode === "code" ? " code" : ""}`}>
            <div className="grid-wrap" ref={sync.a}>
              <table className={`grid${squish ? " fit" : ""}`}>
                <colgroup>
                  <col style={{ width: widthOf(0) }} />
                  {Array.from({ length: grid.weeks }, (_, w) => (
                    <col key={w} style={{ width: widthOf(w + 1) }} />
                  ))}
                  <col className="filler" />
                </colgroup>
                <thead>
                  <tr>
                    <th className={`row-head${isSel(0) ? " sel" : ""}`} onClick={onHeadClick(0)}>
                      <ModeToggle mode={mode} onChange={setMode} />
                      <span className="resize" onPointerDown={onResizeStart(0)} onClick={(e) => e.stopPropagation()} />
                    </th>
                    {Array.from({ length: grid.weeks }, (_, w) => (
                      <th key={w} className={isSel(w + 1) ? "sel" : ""} onClick={onHeadClick(w + 1)}>
                        W{w}
                        {squish ? null : (
                          <span className="resize" onPointerDown={onResizeStart(w + 1)} onClick={(e) => e.stopPropagation()} />
                        )}
                      </th>
                    ))}
                    <th className="filler" />
                  </tr>
                </thead>
                {mode === "table" && sheet ? (
                  <tbody>
                    {rows.map(({ r, i, head }) => (
                      <React.Fragment key={r.name}>
                        {head ? (
                          (() => {
                            const ss = grid.sections.find((s) => s.name === head);
                            return (
                              <tr className="section">
                                <td colSpan={grid.weeks + 2} style={{ background: ss?.bg ?? undefined }}>
                                  <span className="section-label" style={{ color: ss?.fg ?? undefined, fontWeight: ss?.bold ? 700 : undefined }}>
                                    {head}
                                  </span>
                                </td>
                              </tr>
                            );
                          })()
                        ) : null}
                        <tr className={selected.includes(r.name) ? "on" : ""}>
                          <td className="row-head" style={{ background: r.style.cells[0]?.bg ?? undefined }}>
                            <span className="row-ctl">
                              <input type="checkbox" checked={selected.includes(r.name)} onChange={() => toggle(r.name)} />
                              <span
                                className="row-name"
                                style={{
                                  ...(selected.includes(r.name) ? { color: lineColor(r.style.line, selected.indexOf(r.name)) } : {}),
                                  fontWeight: r.style.cells[0]?.bold ? 700 : undefined,
                                }}
                              >
                                {r.name}
                              </span>
                              {r.note ? <NoteTip note={r.note} /> : null}
                            </span>
                          </td>
                          {r.values.map((v, w) => (
                            <Cell
                              key={w}
                              value={v}
                              fmt={r.format}
                              style={r.style.cells[w]}
                              kind={r.kinds[w]}
                              raw={rawAt(sheet, i, w)}
                              selected={sel?.i === i && sel?.w === w}
                              editing={editing && sel?.i === i && sel?.w === w}
                              onSelect={() => {
                                setSel({ i, w });
                                setEditing(false);
                              }}
                              onEdit={() => {
                                setSel({ i, w });
                                setEditing(true);
                              }}
                              onEditDone={(move) => {
                                setEditing(false);
                                if (move) setSel({ i: Math.min((grid?.rows.length ?? 1) - 1, i + 1), w });
                              }}
                              onText={(text) => commitCell(i, w, text)}
                            />
                          ))}
                          <td className="filler" />
                        </tr>
                      </React.Fragment>
                    ))}
                  </tbody>
                ) : null}
              </table>
            </div>
            {mode === "code" ? (
              <textarea
                className="code-edit"
                value={source}
                spellCheck={false}
                onChange={(e) => setSource(e.target.value)}
              />
            ) : (
              <div className="addrow">
                <input placeholder="Row name" value={newName} onChange={(e) => setNewName(e.target.value)} />
                <input
                  className="mono"
                  placeholder="first cell, e.g. = hold($2.50)"
                  value={newCell}
                  onChange={(e) => setNewCell(e.target.value)}
                  onKeyDown={(e) => (e.key === "Enter" ? submitRow() : null)}
                />
                <button onClick={submitRow}>Add</button>
              </div>
            )}
          </div>
        ) : mode === "code" ? (
          <div className="table-area code">
            <textarea
              className="code-edit"
              value={source}
              spellCheck={false}
              onChange={(e) => setSource(e.target.value)}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}
