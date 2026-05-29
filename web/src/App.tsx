import React, { useMemo, useState } from "react";
import { buildState, saveSource } from "./engine";
import { fmtDisplay } from "../../lib/Render";
import { Chart } from "./Chart";

export function App({ initialSource }: { initialSource: string }) {
  const [source, setSource] = useState(initialSource);
  const [weeks, setWeeks] = useState(13);
  const [selected, setSelected] = useState<string[]>([]);
  const state = useMemo(() => buildState(source, weeks), [source, weeks]);

  function toggle(name: string) {
    setSelected((s) => (s.includes(name) ? s.filter((n) => n !== name) : [...s, name]));
  }

  function download() {
    const blob = new Blob([source], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "model.nweeks";
    a.click();
    URL.revokeObjectURL(url);
  }

  const grid = state.grid;
  const rows = (grid?.rows ?? []).map((r, i) => ({
    r,
    head: r.section && r.section !== grid!.rows[i - 1]?.section ? r.section : null,
  }));

  return (
    <div className="app">
      <header className="bar">
        <span className="brand">⌗ nweeks</span>
        {grid?.title ? <span className="title">{grid.title}</span> : null}
        <span className="spacer" />
        <label className="weeks">
          weeks
          <input type="range" min={1} max={104} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} />
          <input type="number" min={1} max={520} value={weeks} onChange={(e) => setWeeks(Number(e.target.value) || 1)} />
        </label>
        <button onClick={() => saveSource(source)}>Save</button>
        <button onClick={download}>Download</button>
      </header>

      {state.error ? <div className="error">{state.error}</div> : null}

      <div className="panes">
        <section className="editor">
          <textarea value={source} spellCheck={false} onChange={(e) => setSource(e.target.value)} />
        </section>

        <section className="view">
          <div className="chart">{grid ? <Chart grid={grid} selected={selected} /> : null}</div>
          {grid ? (
            <div className="grid-wrap">
              <table className="grid">
                <thead>
                  <tr>
                    <th className="row-head">Row</th>
                    {Array.from({ length: grid.weeks }, (_, w) => (
                      <th key={w}>W{w}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ r, head }) => (
                    <React.Fragment key={r.name}>
                      {head ? (
                        <tr className="section">
                          <td colSpan={grid.weeks + 1}>{head}</td>
                        </tr>
                      ) : null}
                      <tr className={selected.includes(r.name) ? "on" : ""}>
                        <td className="row-head">
                          <label>
                            <input type="checkbox" checked={selected.includes(r.name)} onChange={() => toggle(r.name)} />
                            {r.name}
                          </label>
                        </td>
                        {r.values.map((v, w) => (
                          <td key={w}>{fmtDisplay(v, r.format)}</td>
                        ))}
                      </tr>
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
