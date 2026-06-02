# Scenarios

Port cogster's `#scenario { }` what-if construct to nweeks.

## Concept

A scenario is a named bag of **row overrides** applied as a pure `Sheet → Sheet`
transform before rendering. The evaluator and render pipeline stay untouched;
dependent rows recompute for free against the merged sheet.

| cogster | nweeks |
|---|---|
| binding `name = expr` | row (cells across weeks) |
| `#scen { bindings }` | `#scen { rows }` |
| eval `--scenario x` | render `--scenario x` |

## Syntax

`#` is freed for scenarios (was the title sigil). Title moves to a comment-metadata
line parallel to sections:

```
// === SaaS Model ===          # title  (=== , 3+)
// --- Revenue ---             # section (--- )

revenue | = grow($10k, 5%)
churn   | 2%

#optimistic {
  revenue | = grow($10k, 12%)
  churn   | 1%
}

#downturn {
  revenue | = grow($10k, -3%)
}
```

No disambiguation needed — `#` is scenario-only, exact cogster grammar. Blocks span
multiple lines (rows need it) → brace-depth scanner.

## Semantics (locked)

- **Sparse overlay** merge: scenario non-empty cell wins by week index; empty cells
  inherit base. Section/format/chart/style inherited from base row.
- **Override only**: scenario row name must exist in base → error otherwise. No new
  rows, no nested scenarios.
- Multiple blocks with same name merge (cogster parity).

## Changes

1. **`lib/Types.ts`** — `ScenarioSchema { name: string, rows: Row[] }`;
   `scenarios: z.array(ScenarioSchema).default([])` on `SheetSchema`.
2. **`lib/SheetParser.ts`** —
   - New title rule: `TITLE_RE = /^\/\/\s*={2,}\s*(.+?)\s*=*\s*$/` (check before
     `SECTION_RE` in the `//` branch).
   - Drop the `#`-title branch; pre-pass extracts `#ident { ... }` blocks (brace
     scan) and parses inner via the existing row path.
   - Validate each override name ∈ base names; reject new rows / nesting / non-row
     content.
3. **`lib/ScenarioUtils.ts`** (new) — pure
   `applyScenario(sheet, name): Result<Sheet, string>`. Overlays cells, returns
   derived sheet. Single source of truth for merge.
4. **`lib/Evaluator.ts`** — `renderGrid(sheet, weeks, scenario?)` applies scenario
   first via `applyScenario`, else unchanged.
5. **`lib/Render.ts`** — `toSource` emits `// === title ===` and serializes scenario
   blocks at file end (round-trip). Override rows carry raw for fidelity.
6. **`scripts/nweeks.ts`** — `--scenario` / `-s` flag on eval/render/parse.
7. **`web/src/engine.ts` + UI** — scenario dropdown (base + names), threaded into
   `renderGrid`.
8. **`.vscode/extensions/nweeks/syntaxes/nweeks.tmLanguage.json`** — title scope to
   `===` form; new scenario-header + brace scopes for `#ident {`.
9. **`docs/SYNTAX.md`, `README.md`** — document title change + scenarios; note
   breaking title migration.
10. **Migrate** `examples/sample.nweeks` (`# Title` → `// === Title ===`).

## Tests (`test/`)

- parse scenario block → `Scenario` shape
- overlay merge: empty inherits base, non-empty overrides
- transitive recompute (override `revenue`, dependent row reflects it)
- override unknown row → error
- new title `// === x ===` parses; old `# x` no longer a title
- round-trip `toSource` preserves scenarios + title
