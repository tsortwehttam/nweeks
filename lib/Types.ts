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

export type Expr =
  | { kind: "qty"; qty: Qty }
  | { kind: "ref"; name: string; offset: number }
  | { kind: "builtin"; name: "week" | "since" }
  | { kind: "neg"; expr: Expr }
  | { kind: "op"; op: "+" | "-" | "*" | "/" | "^"; left: Expr; right: Expr }
  | { kind: "call"; name: string; args: Expr[] };

export const ExprSchema: z.ZodType<Expr> = z.lazy(() =>
  z.union([
    z.object({ kind: z.literal("qty"), qty: QtySchema }),
    z.object({ kind: z.literal("ref"), name: z.string(), offset: z.number() }),
    z.object({ kind: z.literal("builtin"), name: z.enum(["week", "since"]) }),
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

// value = single-cell override; formula (`=`) and proj (`->`) are rules that
// fill forward until a later rule supersedes them.
export const CellSchema = z.union([
  z.object({ kind: z.literal("empty") }),
  z.object({ kind: z.literal("value"), expr: ExprSchema, raw: z.string() }),
  z.object({ kind: z.literal("formula"), expr: ExprSchema, raw: z.string() }),
  z.object({ kind: z.literal("proj"), expr: ExprSchema, raw: z.string() }),
]);
export type Cell = z.infer<typeof CellSchema>;

export const RowFormatSchema = z.enum(["number", "currency", "percent"]);
export type RowFormat = z.infer<typeof RowFormatSchema>;

export const RowSchema = z.object({
  name: z.string(),
  cells: z.array(CellSchema),
  section: z.string().nullable(),
  format: RowFormatSchema,
  chart: z.boolean(),
});
export type Row = z.infer<typeof RowSchema>;

export const SheetSchema = z.object({
  title: z.string().nullable(),
  rows: z.array(RowSchema),
});
export type Sheet = z.infer<typeof SheetSchema>;
