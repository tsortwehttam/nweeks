import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

async function fetchSource(): Promise<string> {
  const res = await fetch("/api/source", { cache: "no-store" });
  if (!res.ok) throw new Error(`fetch /api/source -> ${res.status}`);
  const { source } = (await res.json()) as { source: string };
  return source;
}

function Boot({ initialSource }: { initialSource: string }) {
  const [source, setSource] = useState(initialSource);
  const [key, setKey] = useState(0);
  useEffect(() => {
    const hot = (import.meta as ImportMeta & { hot?: { on(e: string, cb: () => void): void } }).hot;
    if (!hot) return;
    hot.on("nweeks:source-changed", () => {
      fetchSource()
        .then((s) => {
          setSource((prev) => {
            if (s === prev) return prev;
            setKey((k) => k + 1);
            return s;
          });
        })
        .catch((e) => console.error("[nweeks] reload failed", e));
    });
  }, []);
  return <App key={key} initialSource={source} />;
}

async function boot() {
  const root = document.getElementById("root");
  if (!root) return;
  const source = await fetchSource();
  createRoot(root).render(<Boot initialSource={source} />);
}

boot();
