import { readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { parseSheet } from "../lib/SheetParser";
import { renderGrid } from "../lib/Evaluator";
import { monthlyGrid, toCsv, toTable } from "../lib/Render";
import { DEFAULT_WEEKS } from "../lib/Nweeks";

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const argv = yargs(hideBin(process.argv))
  .scriptName("nweeks")
  .command("render <file>", "render a .nweeks file to CSV", (y) =>
    y
      .positional("file", { type: "string", demandOption: true })
      .option("weeks", { type: "number", default: DEFAULT_WEEKS, alias: "w" })
      .option("scenario", { type: "string", alias: "s" })
      .option("month", { type: "boolean", default: false, alias: "m", describe: "roll up to period-months" })
      .option("out", { type: "string", alias: "o" }),
  )
  .command("eval <file>", "render to a readable table", (y) =>
    y
      .positional("file", { type: "string", demandOption: true })
      .option("weeks", { type: "number", default: DEFAULT_WEEKS, alias: "w" })
      .option("scenario", { type: "string", alias: "s" }),
  )
  .command("parse <file>", "print the parsed sheet as JSON", (y) =>
    y.positional("file", { type: "string", demandOption: true }),
  )
  .command("serve <file>", "launch the web UI for a .nweeks file", (y) =>
    y.positional("file", { type: "string", demandOption: true }),
  )
  .demandCommand(1)
  .strict()
  .help()
  .parseSync();

const cmd = (argv as { _: string[] })._[0];
const file = resolve(process.cwd(), String((argv as Record<string, unknown>).file));

if (cmd === "serve") {
  const vite = resolve(PKG_ROOT, "node_modules/.bin/vite");
  const child = spawn(vite, [PKG_ROOT, "--config", resolve(PKG_ROOT, "vite.config.ts")], {
    stdio: "inherit",
    env: { ...process.env, NWEEKS_FILE: file },
  });
  child.on("exit", (code) => process.exit(code ?? 0));
} else {
  const src = readFileSync(file, "utf8");
  const sheet = parseSheet(src);
  if (!sheet.ok) {
    console.error(`parse error: ${sheet.error}`);
    process.exit(1);
  }
  if (cmd === "parse") {
    console.log(JSON.stringify(sheet.value, null, 2));
    process.exit(0);
  }
  const weeks = Number((argv as { weeks?: number }).weeks ?? DEFAULT_WEEKS);
  const scenario = (argv as { scenario?: string }).scenario ?? null;
  const grid = renderGrid(sheet.value, weeks, scenario);
  if (!grid.ok) {
    console.error(`render error: ${grid.error}`);
    process.exit(1);
  }
  if (cmd === "eval") {
    console.log(toTable(grid.value));
    process.exit(0);
  }
  const month = Boolean((argv as { month?: boolean }).month);
  const roll = month ? monthlyGrid(grid.value) : null;
  const csv = roll ? toCsv(roll.grid, roll.labels) : toCsv(grid.value);
  const out = (argv as { out?: string }).out;
  if (out) {
    writeFileSync(resolve(process.cwd(), out), csv, "utf8");
    const span = roll ? `${roll.labels.length} months` : `${weeks} weeks`;
    console.error(`wrote ${grid.value.rows.length} rows × ${span} to ${out}`);
  } else {
    process.stdout.write(csv);
  }
}
