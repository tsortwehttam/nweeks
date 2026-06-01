import React, { useRef, useState } from "react";

const MIN = 80;
const DEFAULT_HEAD = 180;
const DEFAULT_COL = 80;

export function useColWidths() {
  const [widths, setWidths] = useState<Record<number, number>>({});
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const anchor = useRef<number | null>(null);

  const widthOf = (i: number) => widths[i] ?? (i === 0 ? DEFAULT_HEAD : DEFAULT_COL);
  const isSel = (i: number) => selected.has(i);

  function onHeadClick(i: number) {
    return (e: React.MouseEvent) => {
      setSelected((prev) => {
        if (e.metaKey || e.ctrlKey) {
          const next = new Set(prev);
          next.has(i) ? next.delete(i) : next.add(i);
          anchor.current = i;
          return next;
        }
        if (e.shiftKey && anchor.current !== null) {
          const [lo, hi] = [anchor.current, i].sort((a, b) => a - b);
          return new Set(Array.from({ length: hi - lo + 1 }, (_, k) => lo + k));
        }
        anchor.current = i;
        return prev.has(i) && prev.size === 1 ? new Set() : new Set([i]);
      });
    };
  }

  // Dragging one selected column's border resizes every selected column to the
  // same width (Google-Sheets style); an unselected column resizes alone.
  function onResizeStart(i: number) {
    return (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const targets = selected.has(i) && selected.size > 1 ? [...selected] : [i];
      const startX = e.clientX;
      // Targets left of (and including) the dragged column displace its border
      // as they grow. Solve for the common width that keeps that border — the
      // sum of those widths — anchored under the cursor.
      const lead = targets.filter((t) => t < i).length;
      const base = targets.filter((t) => t <= i).reduce((sum, t) => sum + widthOf(t), 0);
      const move = (ev: PointerEvent) => {
        const w = Math.max(MIN, (base + ev.clientX - startX) / (lead + 1));
        setWidths((s) => {
          const n = { ...s };
          for (const t of targets) n[t] = w;
          return n;
        });
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    };
  }

  return { widthOf, isSel, onHeadClick, onResizeStart };
}
