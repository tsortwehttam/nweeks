import { Result, err, ok } from "./CoreTypings";
import { AGG_MODES, AggMode, Cell, Expr, Meta, Qty, Row, RowFormat, Scenario, Section, Sheet, Style } from "./Types";
import { parseExpr, ExprCtx, BUILTINS } from "./ExprParser";
import { PROJECTION_FORMS, DISTRIBUTION_FORMS } from "./Forms";

const TITLE_RE = /^\/\/\s*={2,}\s*(.+?)\s*=*\s*$/;
const SECTION_RE = /^\/\/\s*-{2,}\s*(.+?)\s*-*\s*$/;
const DIRECTIVE_RE = /^__([a-z]+)__$/i;
const SCENARIO_OPEN = /^#([A-Za-z_][A-Za-z0-9_-]*)\s*\{/;
const STYLE_RE = /^(.*?)\s*\{([\s\S]*)\}\s*$/;
const STYLE_KEYS = new Set(["fg", "bg", "line", "weight", "bold"]);
const AGG_SET = new Set<string>(AGG_MODES);
const EMPTY_STYLE: Style = { fg: null, bg: null, line: null, weight: null, bold: null, accent: null };

function collapse(s: string): string {
  return s.trim().replace(/\s+/g, " ");
}

type RawRow = { name: string; chart: boolean; style: string | null; cells: string[]; section: string | null; note: string | null };
type RawSection = { name: string; style: string | null };

// `// --- Name --- {style}` → name + raw style body. The lazy SECTION_RE keeps a
// trailing `{...}` (no dashes after it) inside its capture, so split it off here.
function parseSection(inner: string): RawSection {
  const sm = inner.match(STYLE_RE);
  const body = sm ? sm[1] : inner;
  return { name: collapse(body.replace(/-+\s*$/, "")), style: sm ? sm[2].trim() : null };
}

function scanRaw(src: string): { title: string | null; raws: RawRow[]; sections: RawSection[]; directives: Map<string, string> } {
  const raws: RawRow[] = [];
  const sections: RawSection[] = [];
  const directives = new Map<string, string>();
  let section: string | null = null;
  let title: string | null = null;
  for (const line of src.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith("//")) {
      const tm = t.match(TITLE_RE);
      if (tm) {
        title = collapse(tm[1]);
        continue;
      }
      const m = t.match(SECTION_RE);
      if (m) {
        const sec = parseSection(m[1]);
        section = sec.name;
        if (!sections.some((s) => s.name === sec.name)) sections.push(sec);
      }
      continue;
    }
    // Strip a trailing `// comment` (note) before pipe-split, so the note may
    // contain `|`. Style braces close before any `//`, so they're never cut.
    const ci = line.indexOf("//");
    const note = ci >= 0 ? line.slice(ci + 2).trim() || null : null;
    const body = ci >= 0 ? line.slice(0, ci) : line;
    const parts = body.split("|");
    let head = parts[0].trim();
    // A leading `*` marks the row as plotted on the chart by default.
    const chart = head.startsWith("*");
    if (chart) head = head.slice(1).trim();
    const sm = head.match(STYLE_RE);
    const name = collapse(sm ? sm[1] : head);
    if (!name) continue;
    const cells = parts.slice(1).map((c) => c.trim());
    const dm = name.match(DIRECTIVE_RE);
    if (dm) {
      directives.set(dm[1].toLowerCase(), cells.find((c) => c) ?? "");
      continue;
    }
    raws.push({ name, chart, style: sm ? sm[2].trim() : null, cells, section, note });
  }
  return { title, raws, sections, directives };
}

function parseBool(s: string): boolean | null {
  const v = s.trim().toLowerCase();
  if (v === "1" || v === "true" || v === "yes" || v === "on") return true;
  if (v === "0" || v === "false" || v === "no" || v === "off") return false;
  return null;
}

function parseMeta(d: Map<string, string>): Meta {
  const w = d.has("weeks") ? parseInt(d.get("weeks") ?? "", 10) : NaN;
  return {
    weeks: Number.isFinite(w) && w > 0 ? w : null,
    scale: d.has("scale") ? parseBool(d.get("scale") ?? "") : null,
    fit: d.has("fit") ? parseBool(d.get("fit") ?? "") : null,
  };
}

type RawScenario = { name: string; inner: string };

// Pull `#name { ... }` blocks (rows may span lines, so brace-scan across lines)
// out of the source, leaving the base behind. Row style braces are balanced
// within a line, so they never disturb the scenario depth count.
function splitScenarios(src: string): Result<{ base: string; scenarios: RawScenario[] }, string> {
  const lines = src.split("\n");
  const base: string[] = [];
  const scenarios: RawScenario[] = [];
  let i = 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    const m = t.match(SCENARIO_OPEN);
    if (!m) {
      if (t.startsWith("#")) {
        return err(`'#' begins a scenario block — use '#name { ... }' (titles now use '// === Title ===')`);
      }
      base.push(lines[i]);
      i += 1;
      continue;
    }
    const brace = lines[i].indexOf("{");
    let depth = 0;
    let inner = "";
    let next = -1;
    for (let idx = i; idx < lines.length && next < 0; idx += 1) {
      const line = lines[idx];
      let done = false;
      for (let k = idx === i ? brace : 0; k < line.length; k += 1) {
        const ch = line[k];
        if (ch === "{") {
          depth += 1;
          if (depth === 1) continue;
        } else if (ch === "}") {
          depth -= 1;
          if (depth === 0) {
            next = idx + 1;
            done = true;
            break;
          }
        }
        inner += ch;
      }
      if (done) break;
      inner += "\n";
    }
    if (next < 0) return err(`unterminated scenario block '#${m[1]}' (missing '}')`);
    scenarios.push({ name: m[1], inner });
    i = next;
  }
  return ok({ base: base.join("\n"), scenarios });
}

// Split a style body on top-level commas, ignoring commas nested in () [] {}.
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c === "(" || c === "[" || c === "{") depth += 1;
    else if (c === ")" || c === "]" || c === "}") depth -= 1;
    else if (c === "," && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out.map((p) => p.trim()).filter(Boolean);
}

// A `{ ... }` block holds style channels plus the `agg:` export directive. `agg`
// is pulled out here (sections ignore it); everything else feeds the style.
function parseStyle(src: string, ctx: ExprCtx): Result<{ style: Style; agg: AggMode | null }, string> {
  const style: Style = { ...EMPTY_STYLE };
  let agg: AggMode | null = null;
  for (const piece of splitTop(src)) {
    const colon = piece.indexOf(":");
    const key = colon >= 0 ? piece.slice(0, colon).trim() : "";
    if (key === "agg") {
      const v = piece.slice(colon + 1).trim().toLowerCase();
      if (!AGG_SET.has(v)) return err(`unknown agg '${v}' (use ${AGG_MODES.join("/")})`);
      agg = v as AggMode;
      continue;
    }
    if (STYLE_KEYS.has(key)) {
      const e = parseExpr(piece.slice(colon + 1), ctx);
      if (!e.ok) return e;
      style[key as "fg" | "bg" | "line" | "weight" | "bold"] = e.value;
      continue;
    }
    const e = parseExpr(piece, ctx);
    if (!e.ok) return e;
    style.accent = e.value;
  }
  return ok({ style, agg });
}

export function classifyCell(raw: string, ctx: ExprCtx): Result<Cell, string> {
  if (!raw) return ok({ kind: "empty" });
  if (raw.startsWith("=")) {
    const e = parseExpr(raw.slice(1), ctx);
    if (!e.ok) return e;
    return ok({ kind: "formula", expr: e.value, raw });
  }
  const e = parseExpr(raw, ctx);
  if (!e.ok) return e;
  return ok({ kind: "value", expr: e.value, raw });
}

// Format is driven by the magnitude a row carries, not by rate/until arguments
// of a projection (a `+5%/mo` rate must not make a units row read as percent).
function leadExpr(e: Expr): Expr {
  if (e.kind === "call" && (PROJECTION_FORMS.has(e.name) || DISTRIBUTION_FORMS.has(e.name)) && e.args[0]) {
    return leadExpr(e.args[0]);
  }
  return e;
}

// Only a direct leading literal sets format. A composite formula like
// `Revenue * 8%` infers nothing, so a stray `%`/`$` never mislabels the row.
function directQty(cell: Cell): Qty | null {
  if (cell.kind === "empty") return null;
  const e = leadExpr(cell.expr);
  if (e.kind === "qty") return e.qty;
  if (e.kind === "neg" && e.expr.kind === "qty") return e.expr.qty;
  return null;
}

function isDateCell(c: Cell): boolean {
  if (c.kind === "empty") return false;
  const e = leadExpr(c.expr);
  return e.kind === "builtin" && e.name === "monday";
}

export function inferFormat(cells: Cell[]): RowFormat {
  let pct = false;
  for (const c of cells) {
    if (isDateCell(c)) return "date";
    const q = directQty(c);
    if (!q) continue;
    if (q.currency) return "currency";
    if (q.pct) pct = true;
  }
  return pct ? "percent" : "number";
}

// Functions whose result is a unitless boolean — their operands are tests, not
// magnitudes, so the unit of a row referenced only inside one must not propagate.
const BOOL_FNS = new Set(["gt", "gte", "lt", "lte", "eq", "neq", "not"]);

// Collect referenced row names that contribute the row's *magnitude*, for format
// inference. Comparison operands and `cond` predicates are skipped — a row used
// only as a `x > 0 ? ...` test shouldn't tint this row's unit.
function refNames(e: Expr, out: Set<string>): void {
  if (e.kind === "ref") out.add(e.name);
  else if (e.kind === "neg") refNames(e.expr, out);
  else if (e.kind === "op") { refNames(e.left, out); refNames(e.right, out); }
  else if (e.kind === "call") {
    if (BOOL_FNS.has(e.name)) return;
    if (e.name === "cond") {
      for (let i = 1; i < e.args.length; i += 2) refNames(e.args[i], out);
      if (e.args.length % 2 === 1) refNames(e.args[e.args.length - 1], out);
      return;
    }
    for (const a of e.args) refNames(a, out);
  }
}

function rowRefs(r: Row): Set<string> {
  const out = new Set<string>();
  for (const c of r.cells) if (c.kind !== "empty") refNames(c.expr, out);
  return out;
}

// A derived row carrying no literal of its own inherits its unit from the rows
// it references, so totals/balances render in the same format as their inputs.
// Currency wins over percent; iterate to a fixpoint so multi-hop chains resolve.
export function resolveFormats(rows: Row[]): Row[] {
  const fmt = new Map(rows.map((r) => [r.name, r.format]));
  const refs = new Map(rows.map((r) => [r.name, rowRefs(r)]));
  for (let pass = 0; pass < rows.length; pass += 1) {
    let changed = false;
    for (const r of rows) {
      if (fmt.get(r.name) !== "number") continue;
      let next: RowFormat = "number";
      for (const name of refs.get(r.name) ?? []) {
        const f = fmt.get(name);
        if (f === "currency") { next = "currency"; break; }
        if (f === "percent") next = "percent";
      }
      if (next !== "number") { fmt.set(r.name, next); changed = true; }
    }
    if (!changed) break;
  }
  return rows.map((r) => ({ ...r, format: fmt.get(r.name) ?? r.format }));
}

function buildRows(raws: RawRow[], ctx: ExprCtx): Result<Row[], string> {
  const rows: Row[] = [];
  for (const r of raws) {
    const cells: Cell[] = [];
    for (let i = 0; i < r.cells.length; i += 1) {
      const cell = classifyCell(r.cells[i], ctx);
      if (!cell.ok) return err(`in row '${r.name}' week ${i}: ${cell.error}`);
      cells.push(cell.value);
    }
    const attrs = r.style ? parseStyle(r.style, ctx) : ok({ style: EMPTY_STYLE, agg: null });
    if (!attrs.ok) return err(`in row '${r.name}' style: ${attrs.error}`);
    rows.push({
      name: r.name,
      cells,
      section: r.section,
      note: r.note,
      format: inferFormat(cells),
      chart: r.chart,
      style: attrs.value.style,
      styleSrc: r.style,
      agg: attrs.value.agg,
    });
  }
  return ok(rows);
}

export function parseSheet(src: string): Result<Sheet, string> {
  const split = splitScenarios(src);
  if (!split.ok) return split;
  const { title, raws, sections: rawSecs, directives } = scanRaw(split.value.base);
  const names = new Set<string>();
  for (const r of raws) {
    if (BUILTINS.has(r.name)) return err(`row name '${r.name}' is reserved`);
    if (names.has(r.name)) return err(`duplicate row '${r.name}'`);
    names.add(r.name);
  }
  const ctx: ExprCtx = { names };
  const rows = buildRows(raws, ctx);
  if (!rows.ok) return rows;

  // Same-named blocks merge; each override row must name an existing base row.
  const byName = new Map<string, Scenario>();
  for (const sc of split.value.scenarios) {
    const inner = scanRaw(sc.inner).raws;
    const seen = new Set<string>();
    for (const r of inner) {
      if (!names.has(r.name)) return err(`scenario '#${sc.name}' overrides unknown row '${r.name}'`);
      if (seen.has(r.name)) return err(`scenario '#${sc.name}' duplicates row '${r.name}'`);
      seen.add(r.name);
    }
    const orows = buildRows(inner, ctx);
    if (!orows.ok) return err(`in scenario '#${sc.name}': ${orows.error}`);
    const target = byName.get(sc.name) ?? { name: sc.name, rows: [] };
    target.rows.push(...orows.value);
    byName.set(sc.name, target);
  }
  const sections: Section[] = [];
  for (const s of rawSecs) {
    const attrs = s.style ? parseStyle(s.style, ctx) : ok({ style: EMPTY_STYLE, agg: null });
    if (!attrs.ok) return err(`in section '${s.name}' style: ${attrs.error}`);
    sections.push({ name: s.name, style: attrs.value.style, styleSrc: s.style });
  }
  return ok({ title, rows: resolveFormats(rows.value), scenarios: [...byName.values()], sections, meta: parseMeta(directives) });
}
