# Row styling — dynamic colors & line weight

Author controls cell text color, cell bg, chart line color, line thickness. Static
or **value-driven** (e.g. red if negative, darker bg by magnitude). Replaces the
old "formula cells are blue" rule.

## Syntax

A `{...}` params object after the row name, before the first `|`:

```
Net Flow    {fg: value<0 ? crimson : seagreen}        | = Gross Revenue - COGS - Opex
Ending Cash {bg: mix(white, seagreen, value/100k)}    | = 50000 + Net Flow
Gross Rev   {line: seagreen, weight: 3}               | = Units Sold * Effective Price
Revenue     {teal}                                    | = ...   # bare = accent (fills fg+line)
```

Keys: `fg`, `bg` (per-cell color exprs, `value` = that cell's number), `line`
(constant color), `weight` (constant number). A bare token sets `accent`, which
backfills any unset channel (`fg`/`line` = accent, `bg` = faint tint).

Top-level commas separate pairs; commas inside `mix(...)` are protected by paren
depth.

## Mechanism — colors are expressions

A style channel is an `Expr` evaluated per cell. Static `seagreen` is a constant
color expr; dynamic is the same expr referencing `value`/rows. One path.

- **Comparisons** `< > <= >= == !=` and **ternary** `a ? b : c` are pure parser
  sugar → existing `lt/gt/lte/gte/eq/neq` and `cond` FNS. No new eval logic.
- **`value` builtin** = current cell's number (style eval only).
- **Color literals**: `#rgb`/`#rrggbb` and CSS color names.
- **Color funcs**: `rgb(r,g,b)`, `hsl(h,s,l)`, `mix(a,b,t)`, `shade(c,t)`, `alpha(c,a)`.
- **Value type** `Value = number | Color`. Arithmetic stays numeric; only color
  literals/funcs and `cond` branches yield `Color`. `cond` returns its chosen
  branch's Value, so `cond(value<0, crimson, green)` returns a Color.
- **Magnitude suffix** `100k`/`2m`/`1b` on numbers (full letter-run must equal the
  suffix, so `5mo` stays 5 months).

## Touch points

- `lib/Types.ts` — `Color`, `Value`, `Expr` `color` node, `value` builtin, `Style`, `Row.style`.
- `lib/Colors.ts` (new, pure) — CSS name map, hex parse, `toCss`, color funcs, `asNum`/`asColor`.
- `lib/ExprParser.ts` — hex/named color tokens, `< > <= >= == != ? :` → desugar, magnitude suffix.
- `lib/Evaluator.ts` — `Value` return, color funcs, `cond` Value-aware, per-cell style resolution into `RenderedRow.style`.
- `lib/SheetParser.ts` — strip `{...}` off row name, parse channels.
- `lib/Render.ts` — drop `cellClass` blue; styled cells.
- `web/src/Chart.tsx` — `line`/`weight` from style, palette fallback.
- `web/src/App.tsx` — cell inline fg/bg; drop `cellClass`.
- docs/SYNTAX.md, examples/sample.nweeks, tests.
