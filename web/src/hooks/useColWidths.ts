import React, { useEffect, useRef, useState } from "react";

const MIN = 80;
const FIT_MIN = 24;
const DEFAULT_HEAD = 180;
const DEFAULT_COL = 80;

export function useColWidths(weeks: number, initialSquish = true) {
  const [widths, setWidths] = useState<Record<number, number>>({});
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [squish, setSquish] = useState(initialSquish);
  const [vw, setVw] = useState(window.innerWidth);
  const anchor = useRef<number | null>(null);

  useEffect(() => {
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Squish ignores stored/min widths and divides the viewport so every column
  // fits at once; untoggling clears overrides back to the defaults.
  const headW = widths[0] ?? DEFAULT_HEAD;
  const fitCol = Math.max(FIT_MIN, (vw - headW) / Math.max(1, weeks));
  const widthOf = (i: number) =>
    squish && i > 0 ? fitCol : widths[i] ?? (i === 0 ? DEFAULT_HEAD : DEFAULT_COL);
  const isSel = (i: number) => selected.has(i);

  function toggleSquish() {
    setSquish((s) => {
      if (s) setWidths({});
      return !s;
    });
  }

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

  return { widthOf, isSel, onHeadClick, onResizeStart, squish, toggleSquish };
}
