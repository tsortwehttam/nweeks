import { Result, err, ok } from "./CoreTypings";
import { Color, Value } from "./Types";

// CSS Color Module Level 4 named colors. Authors may use any of these names as
// a color literal; `mix`/`shade` resolve them to rgb for blending.
const CSS_COLORS: Record<string, string> = {
  aliceblue: "#f0f8ff", antiquewhite: "#faebd7", aqua: "#00ffff", aquamarine: "#7fffd4",
  azure: "#f0ffff", beige: "#f5f5dc", bisque: "#ffe4c4", black: "#000000",
  blanchedalmond: "#ffebcd", blue: "#0000ff", blueviolet: "#8a2be2", brown: "#a52a2a",
  burlywood: "#deb887", cadetblue: "#5f9ea0", chartreuse: "#7fff00", chocolate: "#d2691e",
  coral: "#ff7f50", cornflowerblue: "#6495ed", cornsilk: "#fff8dc", crimson: "#dc143c",
  cyan: "#00ffff", darkblue: "#00008b", darkcyan: "#008b8b", darkgoldenrod: "#b8860b",
  darkgray: "#a9a9a9", darkgreen: "#006400", darkgrey: "#a9a9a9", darkkhaki: "#bdb76b",
  darkmagenta: "#8b008b", darkolivegreen: "#556b2f", darkorange: "#ff8c00", darkorchid: "#9932cc",
  darkred: "#8b0000", darksalmon: "#e9967a", darkseagreen: "#8fbc8f", darkslateblue: "#483d8b",
  darkslategray: "#2f4f4f", darkslategrey: "#2f4f4f", darkturquoise: "#00ced1", darkviolet: "#9400d3",
  deeppink: "#ff1493", deepskyblue: "#00bfff", dimgray: "#696969", dimgrey: "#696969",
  dodgerblue: "#1e90ff", firebrick: "#b22222", floralwhite: "#fffaf0", forestgreen: "#228b22",
  fuchsia: "#ff00ff", gainsboro: "#dcdcdc", ghostwhite: "#f8f8ff", gold: "#ffd700",
  goldenrod: "#daa520", gray: "#808080", green: "#008000", greenyellow: "#adff2f",
  grey: "#808080", honeydew: "#f0fff0", hotpink: "#ff69b4", indianred: "#cd5c5c",
  indigo: "#4b0082", ivory: "#fffff0", khaki: "#f0e68c", lavender: "#e6e6fa",
  lavenderblush: "#fff0f5", lawngreen: "#7cfc00", lemonchiffon: "#fffacd", lightblue: "#add8e6",
  lightcoral: "#f08080", lightcyan: "#e0ffff", lightgoldenrodyellow: "#fafad2", lightgray: "#d3d3d3",
  lightgreen: "#90ee90", lightgrey: "#d3d3d3", lightpink: "#ffb6c1", lightsalmon: "#ffa07a",
  lightseagreen: "#20b2aa", lightskyblue: "#87cefa", lightslategray: "#778899", lightslategrey: "#778899",
  lightsteelblue: "#b0c4de", lightyellow: "#ffffe0", lime: "#00ff00", limegreen: "#32cd32",
  linen: "#faf0e6", magenta: "#ff00ff", maroon: "#800000", mediumaquamarine: "#66cdaa",
  mediumblue: "#0000cd", mediumorchid: "#ba55d3", mediumpurple: "#9370db", mediumseagreen: "#3cb371",
  mediumslateblue: "#7b68ee", mediumspringgreen: "#00fa9a", mediumturquoise: "#48d1cc", mediumvioletred: "#c71585",
  midnightblue: "#191970", mintcream: "#f5fffa", mistyrose: "#ffe4e1", moccasin: "#ffe4b5",
  navajowhite: "#ffdead", navy: "#000080", oldlace: "#fdf5e6", olive: "#808000",
  olivedrab: "#6b8e23", orange: "#ffa500", orangered: "#ff4500", orchid: "#da70d6",
  palegoldenrod: "#eee8aa", palegreen: "#98fb98", paleturquoise: "#afeeee", palevioletred: "#db7093",
  papayawhip: "#ffefd5", peachpuff: "#ffdab9", peru: "#cd853f", pink: "#ffc0cb",
  plum: "#dda0dd", powderblue: "#b0e0e6", purple: "#800080", rebeccapurple: "#663399",
  red: "#ff0000", rosybrown: "#bc8f8f", royalblue: "#4169e1", saddlebrown: "#8b4513",
  salmon: "#fa8072", sandybrown: "#f4a460", seagreen: "#2e8b57", seashell: "#fff5ee",
  sienna: "#a0522d", silver: "#c0c0c0", skyblue: "#87ceeb", slateblue: "#6a5acd",
  slategray: "#708090", slategrey: "#708090", snow: "#fffafa", springgreen: "#00ff7f",
  steelblue: "#4682b4", tan: "#d2b48c", teal: "#008080", thistle: "#d8bfd8",
  tomato: "#ff6347", transparent: "#00000000", turquoise: "#40e0d0", violet: "#ee82ee",
  wheat: "#f5deb3", white: "#ffffff", whitesmoke: "#f5f5f5", yellow: "#ffff00",
  yellowgreen: "#9acd32",
};

function hx(s: string): number {
  return parseInt(s, 16);
}

// Parse #rgb / #rgba / #rrggbb / #rrggbbaa. Returns null on malformed input.
export function parseHex(hex: string): Color | null {
  const h = hex.replace(/^#/, "");
  const short = h.length === 3 || h.length === 4;
  const long = h.length === 6 || h.length === 8;
  if ((!short && !long) || /[^0-9a-fA-F]/.test(h)) return null;
  const dup = (c: string) => c + c;
  const at = (i: number) => (short ? hx(dup(h[i])) : hx(h.slice(i * 2, i * 2 + 2)));
  const hasA = h.length === 4 || h.length === 8;
  return { r: at(0), g: at(1), b: at(2), a: hasA ? at(3) / 255 : 1 };
}

export function namedColor(name: string): Color | null {
  const hex = CSS_COLORS[name.toLowerCase()];
  return hex ? parseHex(hex) : null;
}

export function isColor(v: Value): v is Color {
  return typeof v === "object";
}

export function toCss(c: Color): string {
  const n = (x: number) => Math.round(Math.min(255, Math.max(0, x)));
  return `rgba(${n(c.r)}, ${n(c.g)}, ${n(c.b)}, ${Math.min(1, Math.max(0, c.a))})`;
}

// `#RRGGBB` (alpha dropped) — for sinks that only accept opaque hex (xlsx fills).
export function toHex(c: Color): string {
  const n = (x: number) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0");
  return `#${n(c.r)}${n(c.g)}${n(c.b)}`;
}

function asNum(v: Value): Result<number, string> {
  return isColor(v) ? err("expected a number, got a color") : ok(v);
}

function asColor(v: Value): Result<Color, string> {
  return isColor(v) ? ok(v) : err("expected a color, got a number");
}

function clampByte(x: number): number {
  return Math.round(Math.min(255, Math.max(0, x)));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mix(a: Color, b: Color, t: number): Color {
  const u = Math.min(1, Math.max(0, t));
  return {
    r: clampByte(lerp(a.r, b.r, u)),
    g: clampByte(lerp(a.g, b.g, u)),
    b: clampByte(lerp(a.b, b.b, u)),
    a: lerp(a.a, b.a, u),
  };
}

const BLACK: Color = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: Color = { r: 255, g: 255, b: 255, a: 1 };

function hslToColor(h: number, s: number, l: number): Color {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.min(1, Math.max(0, s));
  const ll = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  const [r, g, b] = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
  return { r: clampByte((r + m) * 255), g: clampByte((g + m) * 255), b: clampByte((b + m) * 255), a: 1 };
}

type ColorFn = (args: Value[]) => Result<Color, string>;

function nums(args: Value[], n: number, name: string): Result<number[], string> {
  if (args.length < n) return err(`${name} expects ${n} arguments`);
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const r = asNum(args[i]);
    if (!r.ok) return r;
    out.push(r.value);
  }
  return ok(out);
}

// Color-valued functions. Components are 0–255 (rgb) or degrees/0–1 (hsl);
// `t`/`a` blend factors are 0–1.
export const COLOR_FNS: Record<string, ColorFn> = {
  rgb: (a) => {
    const r = nums(a, 3, "rgb(r, g, b)");
    if (!r.ok) return r;
    const alpha = a.length > 3 ? asNum(a[3]) : ok(1);
    if (!alpha.ok) return alpha;
    return ok({ r: clampByte(r.value[0]), g: clampByte(r.value[1]), b: clampByte(r.value[2]), a: alpha.value });
  },
  hsl: (a) => {
    const r = nums(a, 3, "hsl(h, s, l)");
    return r.ok ? ok(hslToColor(r.value[0], r.value[1], r.value[2])) : r;
  },
  mix: (a) => {
    if (a.length < 3) return err("mix(a, b, t) expects 3 arguments");
    const c1 = asColor(a[0]);
    if (!c1.ok) return c1;
    const c2 = asColor(a[1]);
    if (!c2.ok) return c2;
    const t = asNum(a[2]);
    return t.ok ? ok(mix(c1.value, c2.value, t.value)) : t;
  },
  // t in [-1, 1]: positive lightens toward white, negative darkens toward black.
  shade: (a) => {
    if (a.length < 2) return err("shade(color, t) expects 2 arguments");
    const c = asColor(a[0]);
    if (!c.ok) return c;
    const t = asNum(a[1]);
    if (!t.ok) return t;
    return ok(t.value >= 0 ? mix(c.value, WHITE, t.value) : mix(c.value, BLACK, -t.value));
  },
  alpha: (a) => {
    if (a.length < 2) return err("alpha(color, a) expects 2 arguments");
    const c = asColor(a[0]);
    if (!c.ok) return c;
    const t = asNum(a[1]);
    return t.ok ? ok({ ...c.value, a: Math.min(1, Math.max(0, t.value)) }) : t;
  },
};

// Faint background tint derived from an accent (for `bg` backfill).
export function tint(c: Color): Color {
  return { ...mix(c, WHITE, 0.85), a: 1 };
}
