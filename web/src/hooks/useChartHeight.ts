import { useCallback, useRef, useState } from "react";

const MIN = 120;
const MAX = 700;
const DEFAULT = 280;

export function useChartHeight() {
  const [height, setHeight] = useState(DEFAULT);
  const drag = useRef<{ y: number; h: number } | null>(null);

  const onResizeStart = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      drag.current = { y: e.clientY, h: height };
      const move = (ev: PointerEvent) => {
        const d = drag.current;
        if (!d) return;
        setHeight(Math.min(MAX, Math.max(MIN, d.h + ev.clientY - d.y)));
      };
      const up = () => {
        drag.current = null;
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [height],
  );

  return { height, onResizeStart };
}
