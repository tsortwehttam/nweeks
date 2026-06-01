import { useEffect, useRef } from "react";

// Keep two horizontally-scrolling elements' scrollLeft locked together.
export function useScrollSync() {
  const a = useRef<HTMLDivElement>(null);
  const b = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const ea = a.current;
    const eb = b.current;
    if (!ea || !eb) return;
    let lock = false;
    const sync = (src: HTMLDivElement, dst: HTMLDivElement) => () => {
      if (lock) return;
      lock = true;
      dst.scrollLeft = src.scrollLeft;
      requestAnimationFrame(() => (lock = false));
    };
    const sa = sync(ea, eb);
    const sb = sync(eb, ea);
    ea.addEventListener("scroll", sa);
    eb.addEventListener("scroll", sb);
    return () => {
      ea.removeEventListener("scroll", sa);
      eb.removeEventListener("scroll", sb);
    };
  }, []);
  return { a, b };
}
