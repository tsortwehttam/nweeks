import React, { useState } from "react";
import { RenderedGrid } from "../../lib/Evaluator";
import { fmtDisplay } from "../../lib/Render";

const PALETTE = [
  "#3b82f6", "#22c55e", "#f97316", "#a855f7", "#06b6d4",
  "#eab308", "#ef4444", "#14b8a6", "#ec4899", "#84cc16",
  "#6366f1", "#f59e0b",
];

const PAD_TOP = 12;
const PAD_BOTTOM = 8;
const Y_TICKS = 4;

// The color a row plots as: its explicit `line` style, else a palette slot keyed
// by its position in the selection (so the grid label can match the chart line).
export function lineColor(line: string | null, idx: number): string {
  return line ?? PALETTE[idx % PALETTE.length];
}

function fmtTick(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${Math.round(n / 1e5) / 10}M`;
  if (a >= 1e3) return `${Math.round(n / 1e2) / 10}k`;
  return String(Math.round(n * 100) / 100);
}

export function Chart({
  grid,
  selected,
  weekW,
  headW,
  height,
  scrollRef,
}: {
  grid: RenderedGrid;
  selected: string[];
  weekW: number[];
  headW: number;
  height: number;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [hover, setHover] = useState<number | null>(null);

  const series = selected.map((name, i) => {
    const row = grid.rows.find((x) => x.name === name);
    return { name, row, color: lineColor(row?.style.line ?? null, i), weight: row?.style.weight ?? 2 };
  });

  // Column geometry: cx(w) is the center of week column w (matches the grid).
  const left: number[] = [];
  let acc = headW;
  for (let w = 0; w < grid.weeks; w += 1) {
    left.push(acc);
    acc += weekW[w] ?? 80;
  }
  const contentW = acc;
  const cx = (w: number) => left[w] + (weekW[w] ?? 80) / 2;

  const plotH = Math.max(1, height - PAD_TOP - PAD_BOTTOM);
  const vals = series.flatMap((s) => (s.row ? s.row.values.slice(0, grid.weeks) : [])).filter(Number.isFinite);
  const lo = vals.length ? Math.min(...vals, 0) : 0;
  let hi = vals.length ? Math.max(...vals, 0) : 1;
  if (hi === lo) hi = lo + 1;
  const y = (v: number) => PAD_TOP + (1 - (v - lo) / (hi - lo)) * plotH;
  const ticks = Array.from({ length: Y_TICKS + 1 }, (_, k) => lo + ((hi - lo) * k) / Y_TICKS);

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const x = e.nativeEvent.offsetX;
    let best = 0;
    let bd = Infinity;
    for (let w = 0; w < grid.weeks; w += 1) {
      const d = Math.abs(cx(w) - x);
      if (d < bd) {
        bd = d;
        best = w;
      }
    }
    setHover(best);
  }

  return (
    <div className="chart-box" style={{ height }}>
      <div className="chart-scroll" ref={scrollRef}>
        {selected.length === 0 ? (
          <div className="chart-empty">Toggle rows on the right to plot them.</div>
        ) : (
          <svg width={contentW} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
            {ticks.map((t, k) => (
              <line key={`h${k}`} x1={headW} x2={contentW} y1={y(t)} y2={y(t)} stroke="#eee" />
            ))}
            {left.map((l, w) => (
              <line key={`v${w}`} x1={l} x2={l} y1={PAD_TOP} y2={PAD_TOP + plotH} stroke="#f3f4f6" />
            ))}
            {series.map((s) =>
              s.row ? (
                <path
                  key={s.name}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.weight}
                  d={s.row.values
                    .slice(0, grid.weeks)
                    .map((v, w) => `${w ? "L" : "M"}${cx(w)},${y(v)}`)
                    .join(" ")}
                />
              ) : null,
            )}
            {hover !== null ? (
              <>
                <line x1={cx(hover)} x2={cx(hover)} y1={PAD_TOP} y2={PAD_TOP + plotH} stroke="#9ca3af" strokeDasharray="3 3" />
                {series.map((s) =>
                  s.row && Number.isFinite(s.row.values[hover]) ? (
                    <circle key={`d${s.name}`} cx={cx(hover)} cy={y(s.row.values[hover])} r={3} fill={s.color} />
                  ) : null,
                )}
              </>
            ) : null}
          </svg>
        )}
      </div>

      {selected.length > 0 ? (
        <svg className="chart-gutter" width={headW} height={height}>
          <rect x={0} y={0} width={headW} height={height} fill="var(--panel)" />
          {ticks.map((t, k) => (
            <text key={k} x={headW - 6} y={y(t) + 3} textAnchor="end" fontSize={11} fill="#6b7280">
              {fmtTick(t)}
            </text>
          ))}
        </svg>
      ) : null}

      {hover !== null ? (
        <div className="chart-tip">
          <div className="chart-tip-h">Week {hover}</div>
          {series.map((s) =>
            s.row ? (
              <div key={s.name} className="chart-tip-row">
                <span className="chart-tip-k" style={{ color: s.color }}>
                  {s.name}
                </span>
                <span>{fmtDisplay(s.row.values[hover], s.row.format)}</span>
              </div>
            ) : null,
          )}
        </div>
      ) : null}
    </div>
  );
}
