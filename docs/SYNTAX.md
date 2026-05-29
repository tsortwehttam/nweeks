# nweeks syntax

An `.nweeks` file is a UTF-8 text grid. Lines are one of: a comment, a section header, a title, or a row.

```
# Title line (optional, first '#' line wins)

// a comment

// --- section name ---     (groups following rows in the table / UI)

Row Label | cell | cell | cell ...
```

## The grid

- Cells are separated by `|`. **Column A** (before the first `|`) is the row label.
- Columns after the label are **weeks**, left to right: week 0 (the current week), week 1, week 2, …
- Row labels are multi-word phrases of letters, digits, spaces and `_`. They are referenced verbatim in formulas. Avoid `/`, `*`, `&`, `(`, etc. in labels — those are operators.
- A row may declare far fewer cells than you render; the last forward-filling rule extends to the horizon.

## Cell kinds

| Prefix | Kind | Fill behavior |
|--------|------|---------------|
| *(none)* | **value** | overrides that single week only |
| `=` | **formula** | a rule, recomputed every week, fills forward |
| `->` | **projection** | a rule with time-evolution (`grow`, `front`, …), fills forward |

Left to right, a formula or projection sets the **active rule** from its column onward. A later rule supersedes it. A bare value paints one cell and leaves the active rule intact for surrounding weeks. An empty cell inherits the active rule (or 0 if there is none yet).

```
Headcount | -> hold(8) | | | 10 | -> hold(12)
//           wk0..2 = 8   wk3 = 10 (override)  wk4+ = 12
```

## Quantities

A number, optionally decorated:

- currency: `$1000`
- percent: `5%` → `0.05`
- cadence: `1000/mo`, `1000 per mo`, `20mo` (a bare period suffix). Units: `day`, `wk`, `mo`, `qtr`, `yr` (with aliases like `week`, `month`, `quarter`, `year`, `d`, `w`, `q`, `y`).

A year is 52 weeks, so a month is `52/12 ≈ 4.333` weeks. **Cadenced quantities collapse to a weekly flow**, e.g. `1000/mo → 1000 ÷ (52/12) ≈ 230.77` per week.

## Distribution

How a cadenced amount lands across the weeks of its period:

| Form | Aliases | Effect |
|------|---------|--------|
| `spread(x)` | `even` | even across the period (the default for any cadenced value) |
| `front(x)` | `atStart` | whole amount on the **first** week of each period |
| `back(x)` | `atEnd` | whole amount on the **last** week of each period |

`x` is a cadenced quantity or a projection primitive:

```
-> front($6500/mo)                  # $6500 on the first week of each month
-> back($120000/yr)                 # once a year, last week
-> front(grow(1000/mo, +5%/mo))     # a growing monthly cost, landed as a lump
```

Period boundaries align to the **absolute** week grid (so every monthly row lands on the same weeks). Cadences finer than a week always spread.

## Formulas

Expressions support `+ - * / ^`, parentheses, and unary `-`.

### References

- **By name**: the longest matching row label wins, so `COGS per Unit` resolves even though `COGS` is also a row.
- **Temporal offset**: `Row[-1]` is last week, `Row[+2]` two weeks ahead, `Row[0]` (or no bracket) this week. Out-of-range (before week 0) reads as 0.
- **Self reference** across time builds running balances: `Ending Cash = Ending Cash[-1] + Net Flow`.

### Builtins

- `week` — the current week index (0-based)
- `since` — weeks elapsed since the active projection began (0 inside a one-off formula/value)

## Functions

### Scalar

`min max clamp(x,lo,hi) round(x,dp?) floor ceil abs sign sqrt exp pow(a,b) log(x,base?) mod(a,b)` and comparisons `eq neq gt gte lt lte not`. Conditionals: `cond(test, value, test, value, …, default?)` returns the first value whose test is non-zero.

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

## CLI

```
nweeks render <file> [--weeks N] [--out file]   # CSV (default 13 weeks, stdout)
nweeks eval   <file> [--weeks N]                # aligned table
nweeks parse  <file>                            # parsed sheet as JSON
nweeks serve  <file>                            # live web UI
```
