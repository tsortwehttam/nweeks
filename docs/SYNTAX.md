# nweeks syntax

An `.nweeks` file is a UTF-8 text grid. Lines are one of: a comment, a title, a section header, a row, or a scenario block.

```
// === Title line ===        (optional, first one wins)

// a comment

// --- section name ---       (groups following rows; takes an optional {style})

Row Label {style} | cell | cell | cell ...

#scenarioName {               (what-if overrides — see Scenarios)
  Row Label | cell | cell ...
}
```

The `{style}` block on a row is optional — see [Styling](#styling). A leading `*` on the label marks the row to be **plotted on the chart by default** (`*Gross Revenue | …`).

## The grid

- Cells are separated by `|`. **Column A** (before the first `|`) is the row label.
- Columns after the label are **weeks**, left to right: week 0 (the current week), week 1, week 2, …
- Row labels are referenced verbatim in formulas; the longest registered name wins. Operator symbols are allowed in labels (`Supplies & Storage`, `Foo/Bar`) — a name is matched against the source first, so the symbol reads as a reference only when such a row exists, otherwise it stays an operator (`A / B` still divides). Reserved delimiters can't appear in a label: `|` (cell separator), `{` `}` (style block), `[` `]` (time offset), and a leading `*` (chart flag). Don't start a label with a digit (it lexes as a number).
- A row may declare far fewer cells than you render; the last forward-filling rule extends to the horizon.
- **Hidden rows**: a label beginning with `_` (e.g. `_Debt Draws`) is a hidden row — it still evaluates and is referenceable in formulas (by its full name, `_Debt Draws`), but is omitted from the table, CSV, and chart. Use it for intermediate/scratch calculations you don't want cluttering the output.

## Cell kinds

| Prefix | Kind | Fill behavior |
|--------|------|---------------|
| *(none)* | **value** | overrides that single week only |
| `=` | **formula** | a rule, recomputed every week, fills forward |

Left to right, a formula sets the **active rule** from its column onward. A later rule supersedes it. A bare value paints one cell and leaves the active rule intact for surrounding weeks. An empty cell inherits the active rule (or 0 if there is none yet). Formulas cover everything from cross-row math (`= A * B`) to time-evolving projections (`= grow(...)`, `= front(...)`).

```
Headcount | = hold(8) | | | 10 | = hold(12)
//          wk0..2 = 8   wk3 = 10 (override)  wk4+ = 12
```

## Quantities

A number, optionally decorated:

- currency: `$1000`
- percent: `5%` → `0.05`
- magnitude: `100k`, `1.5m`, `2bn` (×10³, ×10⁶, ×10⁹). The whole suffix must match, so `5mo` stays 5 **months**.
- cadence: `1000/mo`, `1000 per mo`, `20mo` (a bare period suffix). Units: `day`, `wk`, `mo`, `qtr`, `yr` (with aliases like `week`, `month`, `quarter`, `year`, `d`, `w`, `q`, `y`).

A year is 52 weeks, so a month is `52/12 ≈ 4.333` weeks. **Cadenced quantities collapse to a weekly flow**, e.g. `1000/mo → 1000 ÷ (52/12) ≈ 230.77` per week.

## Distribution

How a cadenced amount lands across the weeks of its period:

| Form | Aliases | Effect |
|------|---------|--------|
| `spread(x)` | `even` | even across the period (the default for any cadenced value) |
| `front(x)` | `atStart` | whole amount on the **first** week of each period |
| `mid(x)` | `atMid` | whole amount on the **middle** week of each period (e.g. mid-month) |
| `back(x)` | `atEnd` | whole amount on the **last** week of each period |

`x` is a cadenced quantity or a projection primitive:

```
= front($6500/mo)                  # $6500 on the first week of each month
= back($120000/yr)                 # once a year, last week
= front(grow(1000/mo, +5%/mo))     # a growing monthly cost, landed as a lump
```

Period boundaries align to the **absolute** week grid (so every monthly row lands on the same weeks). Cadences finer than a week always spread.

## Formulas

Expressions support `+ - * / ^`, parentheses, and unary `-`. Comparisons `< > <= >= == !=` yield `1`/`0`, and a ternary `test ? a : b` picks a branch — both are sugar over the `lt`/`gt`/… and `cond` functions, so `value < 0 ? red : green` and `cond(lt(value,0), red, green)` are equivalent.

### References

- **By name**: the longest matching row label wins, so `COGS per Unit` resolves even though `COGS` is also a row.
- **Temporal offset**: `Row[-1]` is last week, `Row[+2]` two weeks ahead, `Row[0]` (or no bracket) this week. Out-of-range (before week 0) reads as 0.
- **Self reference** across time builds running balances: `Ending Cash = Ending Cash[-1] + Net Flow`.

### Builtins

- `week` — the current week index (0-based)
- `since` — weeks elapsed since the active projection began (0 inside a one-off formula/value)
- `monday` — the date of the current week's Monday (week 0 = Monday of the real current week). A row whose lead value is `monday` formats as a date (`Jun 1`); `monday + 4` is that week's Friday.
- `value` — the current cell's computed number; available **only** in style expressions (see [Styling](#styling))

## Functions

### Scalar

`min max clamp(x,lo,hi) round(x,dp?) floor ceil abs sign sqrt exp pow(a,b) log(x,base?) mod(a,b)` and comparisons `eq neq gt gte lt lte not`. Conditionals: `cond(test, value, test, value, …, default?)` returns the first value whose test is non-zero.

### Seeded randomness

`random(seed)` → `[0,1)`, `rand(seed, lo?, hi?)` → `[lo,hi)`, `randn(seed, mean?, sd?)` → normal. Pure hashes of the seed — no global state, so the same seed always yields the same value and a model renders identically every run. Seed with `week` for per-week fluctuation and shift the seed for an independent series: `= 1 + 0.18 * randn(week + 11)`.

### Window aggregations

The first argument is a row reference; the window is relative to the current week.

| Call | Meaning |
|------|---------|
| `cumulative(R)` | sum of `R` from week 0 through the current week |
| `sum(R, from, to)` | sum of `R` over weeks `[week+from … week+to]` |
| `avg(R[, from, to])` | mean over the window (default = cumulative window) |
| `count(R[, from, to])` | number of weeks in the window |
| `lowest(R[, from, to])` / `highest(R[, from, to])` | min / max over the window |
| `prev(R[, k])` | `R` k weeks ago (default 1) |
| `delta(R)` | `R[0] − R[-1]` |

With no bounds, `sum`/`avg`/`count`/`lowest`/`highest` use the cumulative window (week 0 → now).

## Projection primitives

| Primitive | Signature | Value at elapsed time |
|-----------|-----------|-----------------------|
| `hold(v)` | constant | `v` |
| `grow(start, rate, until?)` | compounding | `start · (1+rate)^steps` |
| `linear(start, slope, until?)` | additive | `start + slope · steps` |
| `ramp(start, rate, until?)` | `grow` if `rate` is a `%`, else `linear` | — |

- `start` may be cadenced (`1000/mo`); the result distributes accordingly (default `spread`).
- `rate`/`slope` carry the cadence that defines a "step" (`+5%/mo` → monthly steps); default is monthly.
- `until` is a duration (`20mo`) or a bare step count; the value **levels off** after it. Omit to evolve forever.

## Styling

A `{…}` block after a row label colors that row. Channels are **expressions**, so
styling is static or value-driven with one mechanism — a plain color is just a
constant expression.

| Channel | Scope | Meaning |
|---------|-------|---------|
| `fg` | per cell | cell text color |
| `bg` | per cell | cell background color |
| `line` | per row | chart line color |
| `weight` | per row | chart line thickness |
| `bold` | per row | bold the row's text when the expression is non-zero (`bold: 1`) |
| `agg` | per row | how the row collapses per month on **monthly export** (see [Monthly export](#monthly-export)) — not a color |
| *(bare token)* | per row | **accent** — backfills any unset channel (`fg`/`line` = accent, `bg` = a faint tint) |

```
Net Flow    {fg: value<0 ? crimson : seagreen}      | = Gross Revenue - Costs
Ending Cash {bg: mix(white, seagreen, value/200k)}  | = 50000 + Net Flow
Gross Rev   {line: seagreen, weight: 3}             | = Units Sold * Price
Revenue     {teal}                                  | = ...   # accent
```

Channels are comma-separated. `fg`/`bg` evaluate per cell with `value` (and any
row reference) in scope; `line`/`weight` evaluate once. The original `{…}` text is
preserved across edits.

### Colors

- **Literals**: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, or any [CSS color name](https://developer.mozilla.org/en-US/docs/Web/CSS/named-color) (`crimson`, `seagreen`, `rebeccapurple`).
- **`rgb(r, g, b, a?)`** / **`hsl(h, s, l)`** — build a color from components (rgb 0–255, hue in degrees, s/l 0–1).
- **`mix(a, b, t)`** — blend two colors, `t` from 0 (all `a`) to 1 (all `b`).
- **`shade(c, t)`** — `t > 0` lightens toward white, `t < 0` darkens toward black.
- **`alpha(c, a)`** — set opacity (0–1).

### Section headings

A section header takes the **same `{…}` block** as a row, resolved once (no per-cell
`value` in scope). Use it to color the heading band in the web UI and in xlsx
export (CSV is unstyled). Headings are **bold by default**; `bold: 0` turns it off.

```
// --- Cash Position --- {bg: navy, fg: white}
// --- Trade Spend --- {bg: shade(crimson, 0.6)}
```

`fg`/`bg`/`bold`/accent apply; `agg` and chart channels (`line`/`weight`) are ignored.

## Monthly export

The weekly grid can be rolled up to **one column per period-month** (a month is
`52/12 ≈ 4.333` weeks on the absolute week grid, so months line up with
`front`/`back`/`grow(/mo)`). In the web UI the download menu offers `.csv · months`
and `.xlsx · months`; on the CLI add `--month` (`-m`) to `render`.

Each row collapses by its `agg` rule, set in the `{…}` block:

| `agg` | use for |
|-------|---------|
| `sum` *(default)* | flows — sales, fees, spend, units ordered |
| `last` | month-**end** balances — `Cash End`, `Inventory End` |
| `first` | month-**start** balances — `Cash Start`; also the default for date rows |
| `avg` / `min` / `max` | rates, headroom, peaks |

```
Cash Start {agg: first} | $51000 | = Cash End[-1]
Sales                   | = grow(1000/mo, +5%/mo)   # sums by default
Cash End   {agg: last}  | = Cash Start + Cash Net
```

A date row (lead value `monday`) defaults to `first`, so it reports each month's
start date. `agg` only affects monthly export — the weekly grid is unchanged.

The `.xlsx · months` download is a **two-sheet workbook**: a `Weekly` sheet (the
full live grid) plus a `Monthly` sheet whose cells are live cross-sheet formulas
— `agg` becomes the aggregation (`=SUM(Weekly!B2:E2)`, `=AVERAGE(...)`, or a
single endpoint cell for `first`/`last`). Edit a weekly input and the months
reflow. (`.csv · months` stays a static numeric rollup, since CSV has no formulas.)

## Scenarios

A scenario is a named bag of **row overrides** for what-if analysis. It overlays
its cells onto the base sheet before evaluation; dependent rows recompute against
the new values.

```
Price | = hold($2)
Units | = hold(100)
Rev   | = Price * Units

#optimistic {
  Price | = hold($3)        # overrides the base rule
}
#downturn {
  Units | = grow(100, -2%/mo)
}
```

- A scenario may only **override existing rows** — naming an unknown row is an error.
- Merge is **sparse overlay** by week: a non-empty override cell wins; an empty cell
  inherits the base. (Overriding a single week with a bare value replaces only that
  cell — to change the forward-filling rule, override with a `=` formula.)
- Blocks with the same name merge. Section, format, chart flag, and style come from
  the base row.
- Render a scenario with `--scenario <name>` (CLI) or the picker in the web UI;
  omit it for the base model.

## Excel export

The `.xlsx` download writes **live formulas**, not just a static snapshot: edit
an input in Excel and downstream cells recompute. Each cell carries the rule
driving it (filled-forward rules become a formula in every week they cover), so
`= Units * Price` lands as `=(B2*B3)`, a running balance `= Bal[-1] + Flow` at
week 2 as `=(C3+D2)`, and window forms map to ranges (`= cumulative(Rev)` at
week 2 → `=SUM(B4:D4)`). A trailing **Total** column folds each row by its `agg`
rule (`=SUM(B2:G2)` by default; `last` → the final week's cell, etc.).

What transcribes today:

- arithmetic (`+ - * / ^`), parentheses, negation, and row references (incl.
  temporal offsets like `Row[-1]`)
- window aggregations: `sum`, `avg`, `count`, `lowest`, `highest`, `cumulative`,
  `prev`, `delta`
- scalar math and logic: `min`, `max`, `abs`, `sqrt`, `exp`, `sign`, `floor`,
  `ceil`, `round`, `pow`, `log`, `mod`, `clamp`, the comparisons, and
  `cond`/ternary
- the `week` builtin → `(COLUMN()-2)`
- spread projections as a **live recurrence** off the prior week: `grow`/`%`-rate
  `ramp` become `=(B2*g)` (per-week factor), `linear`/flat `ramp` become
  `=(B2+d)`, and `hold` becomes `=B2`. The span's first week stays a plain
  number, so editing that anchor reflows the whole projection in Excel.

Anything without a clean Excel analog falls back to its computed number: an
`until`-capped projection (`grow(…, 20mo)`) and lump distributions (`front`,
`mid`, `back`) — which spike one week per period rather than recurring —
seeded randomness, the `since`/`monday` builtins, references to hidden (`_`)
rows, and `date`-formatted rows.

## CLI

```
nweeks render <file> [--weeks N] [--scenario name] [--month] [--out file]   # CSV (default 13 weeks, stdout); --month rolls up to period-months
nweeks eval   <file> [--weeks N] [--scenario name]                # aligned table
nweeks parse  <file>                                              # parsed sheet as JSON
nweeks serve  <file>                                              # live web UI
```
