import React from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { RenderedGrid } from "../../lib/Evaluator";

const PALETTE = [
  "#3b82f6", "#22c55e", "#f97316", "#a855f7", "#06b6d4",
  "#eab308", "#ef4444", "#14b8a6", "#ec4899", "#84cc16",
  "#6366f1", "#f59e0b",
];

export function Chart({ grid, selected }: { grid: RenderedGrid; selected: string[] }) {
  if (selected.length === 0) {
    return <div className="chart-empty">Toggle rows on the right to plot them.</div>;
  }
  const data = Array.from({ length: grid.weeks }, (_, w) => {
    const row: Record<string, number> = { week: w };
    for (const name of selected) {
      const r = grid.rows.find((x) => x.name === name);
      if (r) row[name] = Math.round((r.values[w] ?? 0) * 100) / 100;
    }
    return row;
  });
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 12, right: 24, bottom: 4, left: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
        <XAxis dataKey="week" tickFormatter={(w) => `W${w}`} fontSize={12} />
        <YAxis fontSize={12} width={64} />
        <Tooltip labelFormatter={(w) => `Week ${w}`} />
        <Legend />
        {selected.map((name, i) => (
          <Line key={name} type="monotone" dataKey={name} stroke={PALETTE[i % PALETTE.length]} dot={false} strokeWidth={2} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
