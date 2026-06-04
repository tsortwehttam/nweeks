import { z } from "zod";
import { PERIODS } from "./Periods";

export const PeriodSchema = z.enum(PERIODS);

export const QtySchema = z.object({
  value: z.number(),
  period: PeriodSchema.nullable(),
  pct: z.boolean(),
  currency: z.boolean(),
});
export type Qty = z.infer<typeof QtySchema>;

export const ColorSchema = z.object({
  r: z.number(),
  g: z.number(),
  b: z.number(),
  a: z.number(),
});
export type Color = z.infer<typeof ColorSchema>;

// Expressions evaluate to a number or a color; arithmetic is numeric, color
// literals/funcs and chosen `cond` branches carry colors through.
export type Value = number | Color;

export const BUILTIN_NAMES = ["week", "since", "value", "monday"] as const;
export type BuiltinName = (typeof BUILTIN_NAMES)[number];

export type Expr =
  | { kind: "qty"; qty: Qty }
  | { kind: "color"; color: Color }
  | { kind: "ref"; name: string; offset: number }
  | { kind: "builtin"; name: BuiltinName }
  | { kind: "neg"; expr: Expr }
  | { kind: "op"; op: "+" | "-" | "*" | "/" | "^"; left: Expr; right: Expr }
  | { kind: "call"; name: string; args: Expr[] };

export const ExprSchema: z.ZodType<Expr> = z.lazy(() =>
  z.union([
    z.object({ kind: z.literal("qty"), qty: QtySchema }),
    z.object({ kind: z.literal("color"), color: ColorSchema }),
    z.object({ kind: z.literal("ref"), name: z.string(), offset: z.number() }),
    z.object({ kind: z.literal("builtin"), name: z.enum(BUILTIN_NAMES) }),
    z.object({ kind: z.literal("neg"), expr: ExprSchema }),
    z.object({
      kind: z.literal("op"),
      op: z.enum(["+", "-", "*", "/", "^"]),
      left: ExprSchema,
      right: ExprSchema,
    }),
    z.object({ kind: z.literal("call"), name: z.string(), args: z.array(ExprSchema) }),
  ]),
);

// value = single-cell override; formula (`=`) is a rule that fills forward
// until a later rule supersedes it.
export const CellSchema = z.union([
  z.object({ kind: z.literal("empty") }),
  z.object({ kind: z.literal("value"), expr: ExprSchema, raw: z.string() }),
  z.object({ kind: z.literal("formula"), expr: ExprSchema, raw: z.string() }),
]);
export type Cell = z.infer<typeof CellSchema>;

export const RowFormatSchema = z.enum(["number", "currency", "percent", "date"]);
export type RowFormat = z.infer<typeof RowFormatSchema>;

// How a row's weekly values collapse into one value per period when exporting
// by month. `sum` fits flows (sales, fees); `last`/`first` fit balances
// (month-end / month-start positions); `avg`/`min`/`max` round it out.
export const AGG_MODES = ["sum", "first", "last", "avg", "min", "max"] as const;
export const AggSchema = z.enum(AGG_MODES);
export type AggMode = z.infer<typeof AggSchema>;

// Each channel is an optional expression; `fg`/`bg` evaluate per cell (with
// `value` in scope), `line`/`weight` once per row. `accent` (a bare color)
// backfills any unset channel.
export const StyleSchema = z.object({
  fg: ExprSchema.nullable(),
  bg: ExprSchema.nullable(),
  line: ExprSchema.nullable(),
  weight: ExprSchema.nullable(),
  bold: ExprSchema.nullable(),
  accent: ExprSchema.nullable(),
});
export type Style = z.infer<typeof StyleSchema>;

export const RowSchema = z.object({
  name: z.string(),
  cells: z.array(CellSchema),
  section: z.string().nullable(),
  note: z.string().nullable(),
  format: RowFormatSchema,
  chart: z.boolean(),
  style: StyleSchema,
  styleSrc: z.string().nullable(),
  agg: AggSchema.nullable(),
});
export type Row = z.infer<typeof RowSchema>;

// A section heading (`// --- Name --- {style}`). The style block reuses the row
// style grammar but resolves once (no per-cell `value` in scope).
export const SectionSchema = z.object({
  name: z.string(),
  style: StyleSchema,
  styleSrc: z.string().nullable(),
});
export type Section = z.infer<typeof SectionSchema>;

// A named bag of row overrides applied before rendering; rows must reference
// existing base rows (override-only). Overlay merge happens in ScenarioUtils.
export const ScenarioSchema = z.object({
  name: z.string(),
  rows: z.array(RowSchema),
});
export type Scenario = z.infer<typeof ScenarioSchema>;

// File-level defaults set by `__name__` directive rows (e.g. `__weeks__ | 24`).
// Each is a UI seed used only when the URL omits the matching query param.
export const MetaSchema = z.object({
  weeks: z.number().int().positive().nullable().default(null),
  scale: z.boolean().nullable().default(null),
  fit: z.boolean().nullable().default(null),
});
export type Meta = z.infer<typeof MetaSchema>;

export const EMPTY_META: Meta = { weeks: null, scale: null, fit: null };

export const SheetSchema = z.object({
  title: z.string().nullable(),
  rows: z.array(RowSchema),
  scenarios: z.array(ScenarioSchema).default([]),
  sections: z.array(SectionSchema).default([]),
  meta: MetaSchema.default(EMPTY_META),
});
export type Sheet = z.infer<typeof SheetSchema>;
