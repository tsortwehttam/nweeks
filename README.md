# ⌗ nweeks

A 13-week cashflow, generalized. An `.nweeks` file is a tiny, sparse, pipe-delimited grid: each row is a label plus a handful of cells that **project forward**. Render it to a dense CSV for any number of weeks, or open it in a live web UI with an editable source, a togglable time-series chart, and instant recompute.

```bash
yarn install
yarn nweeks eval    examples/sample.nweeks --weeks 13   # readable table
yarn nweeks render  examples/sample.nweeks --weeks 26 -o out.csv
yarn nweeks parse   examples/sample.nweeks              # JSON AST
yarn nweeks serve   examples/sample.nweeks              # web UI at http://127.0.0.1:5174
```

## The idea

You author a *sparse* sheet — usually one cell per row — and the engine fills every week forward from there. Weeks are an abstract index: **week 0 is the current week**, 1 is next week, and so on.

```
                  col A          week 0 cell                week 6 override
Units Sold      | -> grow(400/mo, +6%/mo, 18mo) | | | | | | 2500
Unit Price      | -> hold($2.50)
Revenue         | = Units Sold * Unit Price
Ending Cash     | = 250000 + Revenue | -> Ending Cash[-1] + Revenue
```

A cell is one of three kinds:

| kind | example | behavior |
|------|---------|----------|
| **value** | `25000`, `$2.10`, `4%` | overrides **only that one week** |
| **formula** (`=`) | `= Revenue - COGS` | a rule that **fills forward** |
| **projection** (`->`) | `-> grow(400/mo, +6%/mo, 18mo)` | a forward-filling rule that evolves over time |

A later formula/projection supersedes an earlier one from its column onward. A bare value is just a point override — the active rule resumes in the next week.

## Cadence & distribution

Any amount can carry a non-weekly cadence and it converts to a **weekly flow** automatically:

```
Opex | -> hold($12000/mo)     # ≈ $2769.23 every week  (12000 ÷ 52/12)
```

When a cost is lumpy, choose how it lands across the period with a distribution wrapper:

```
Rent      | -> front($6500/mo)    # whole $6500 on the first week of each month
Bonus     | -> back($20000/qtr)   # on the last week of each quarter
Insurance | -> front($18000/yr)   # once a year
```

`spread` (the default) divides evenly; `front`/`atStart` and `back`/`atEnd` lump it. Sub-weekly cadences (`/day`) always spread.

## Formulas on steroids

- **Reference rows by name** (multi-word, longest match): `= Retail Units * Wholesale Price`
- **Reach across time** with `[offset]`: `= Ending Cash[-1] + Net Flow` (running balance), `Demand[+1]`
- **Window aggregations** over a row's history: `sum`, `avg`, `count`, `lowest`, `highest`, `cumulative`, `prev`, `delta`
  - `= cumulative(Net Flow)`, `= avg(Opex, -12, 0)`, `= delta(Inventory)`
- **Builtins**: `week` (current index), `since` (weeks since the active projection began)
- **Math**: `min max clamp round floor ceil abs sqrt pow log exp mod sign cond` and comparisons

See **[docs/SYNTAX.md](docs/SYNTAX.md)** for the full reference.

## Projection primitives

```
-> hold(2.50)                       # constant
-> grow(1000/mo, +5%/mo, 20mo)      # compounding; levels off after 20 months
-> linear(500, +100/mo)             # additive ramp
-> ramp(1000/mo, +5%/mo, 20mo)      # grow if the rate is a %, else linear
```

`grow`/`linear`/`ramp` take `(start, rate, until?)`. `until` levels the value off; omit it to grow forever. Wrap any of them in `front()`/`back()` to make the evolving amount land as a lump.

## Web UI

`yarn nweeks serve model.nweeks` opens an editor beside a live grid and a line chart. Edit the source on the left; the grid and chart recompute as you type. Toggle the checkbox on any row to plot it. The horizon slider re-renders for any number of weeks. **Save** writes back to the file; **Download** saves a copy. External edits to the file hot-reload.

## VS Code syntax highlighting

`.vscode/extensions/nweeks/` ships a TextMate grammar for `.nweeks` files (row labels, cell prefixes `->`/`=`, quantities, periods, distribution/window/projection functions, temporal offsets). Install it one of two ways:

```bash
# symlink into your user extensions, then reload VS Code
ln -s "$PWD/.vscode/extensions/nweeks" ~/.vscode/extensions/nweeks
```

Or in VS Code: **Cmd/Ctrl-Shift-P → "Developer: Install Extension from Location…"** and pick `.vscode/extensions/nweeks`. Reload the window; `.nweeks` files highlight automatically.

## Layout

```
lib/        engine (pure): Periods, Types, ExprParser, SheetParser, Evaluator, Functions, Render
scripts/    nweeks.ts — the CLI (render | eval | parse | serve)
web/        React UI served by the Vite dev middleware
examples/   sample.nweeks
test/       unit tests
```
