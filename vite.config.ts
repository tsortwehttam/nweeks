import react from "@vitejs/plugin-react";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const ROOT = process.cwd();
const SOURCE_FILE = resolve(ROOT, process.env.NWEEKS_FILE ?? "examples/sample.nweeks");

export default defineConfig({
  server: { host: "127.0.0.1", port: 5174 },
  plugins: [
    react(),
    {
      name: "nweeks-source",
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith("/api/source")) {
            next();
            return;
          }
          res.setHeader("content-type", "application/json");
          if (req.method === "GET") {
            const text = await readFile(SOURCE_FILE, "utf8");
            res.end(JSON.stringify({ source: text, path: SOURCE_FILE }));
            return;
          }
          res.statusCode = 405;
          res.end(JSON.stringify({ error: "method not allowed" }));
        });
        server.watcher.add(SOURCE_FILE);
        server.watcher.on("change", (file) => {
          if (file === SOURCE_FILE) server.ws.send({ type: "custom", event: "nweeks:source-changed" });
        });
      },
    },
  ],
});
