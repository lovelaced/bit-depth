// All lettering. Two original typefaces, both defined here as data:
//   1. a stencil block face made of stroked centerlines, for solid 3D letters (numerals, credits)
//   2. a hand-drawn pixel face in two sizes, for painted and lit mine signs
import type { Gpu } from '../gpu/device.ts';
import { CREDITS, GREETINGS, TITLE } from '../credits.ts';
import type { Attr, MeshBuilder, V3 } from '../meshes/mesh.ts';

export type P2 = readonly [number, number];

// ------------------------------------------------------------------------------------------------
// Stencil face. Grid: 10 units tall, strokes 2 units wide. Each entry is a list of centerlines, or
// { p } for a closed shape. The stencil bridges mean no letter ever needs a hole.
type Piece = readonly P2[] | { readonly p: readonly P2[] };
interface GlyphDef {
  w: number;
  s: readonly Piece[];
}
const STEM: Piece = [[1, 0], [1, 10]];
const MID: Piece = [[2.5, 5], [5.6, 5]];
const LEFT_HALF: Piece = [[3.15, 9], [2.2, 9], [1, 7.8], [1, 2.2], [2.2, 1], [3.15, 1]];
const RIGHT_HALF: Piece = [[3.85, 9], [4.8, 9], [6, 7.8], [6, 2.2], [4.8, 1], [3.85, 1]];
const P_BOWL: Piece = [[2.55, 9], [4.8, 9], [6, 7.8], [6, 5.6], [4.8, 4.4], [2.55, 4.4]];
const g = (w: number, ...s: Piece[]): GlyphDef => ({ w, s });

const GLYPHS: Record<string, GlyphDef> = {
  A: g(7, [[1, 0], [1, 7.8], [2.2, 9], [4.8, 9], [6, 7.8], [6, 0]], [[2.5, 3.9], [4.5, 3.9]]),
  B: g(7, STEM, [[2.55, 9], [4.5, 9], [5.6, 7.9], [5.6, 6.5], [4.5, 5.4], [2.55, 5.4]], [[6, 4.1], [6, 2.2], [4.8, 1], [2.55, 1]]),
  C: g(7, [[6, 6.5], [6, 7.8], [4.8, 9], [2.2, 9], [1, 7.8], [1, 2.2], [2.2, 1], [4.8, 1], [6, 2.2], [6, 3.5]]),
  D: g(7, STEM, [[2.55, 9], [4.8, 9], [6, 7.8], [6, 2.2], [4.8, 1], [2.55, 1]]),
  E: g(6.4, [[6.4, 9], [1, 9], [1, 1], [6.4, 1]], MID),
  F: g(6.4, [[6.4, 9], [1, 9], [1, 0]], MID),
  G: g(7, [[6, 6.7], [6, 7.8], [4.8, 9], [2.2, 9], [1, 7.8], [1, 2.2], [2.2, 1], [4.8, 1], [6, 2.2], [6, 4.9], [3.6, 4.9]]),
  H: g(7, STEM, [[6, 0], [6, 10]], [[2.5, 5], [4.5, 5]]),
  I: g(2, STEM),
  J: g(7, [[6, 10], [6, 2.2], [4.8, 1], [2.2, 1], [1, 2.2], [1, 3.6]]),
  K: g(7, STEM, [[2.5, 5], [3.9, 5], [6, 7.1], [6, 10]], [[6, 0], [6, 2.7], [5.1, 3.6]]),
  L: g(6.2, [[1, 10], [1, 1], [6.2, 1]]),
  M: g(9.4, [[1, 0], [1, 9], [7.2, 9], [8.4, 7.8], [8.4, 0]], [[4.7, 8], [4.7, 2.2]]),
  N: g(7.4, STEM, [[6.4, 0], [6.4, 10]], { p: [[2.4, 10], [2.4, 6.4], [5, 0], [5, 3.6]] }),
  O: g(7, LEFT_HALF, RIGHT_HALF),
  P: g(7, STEM, P_BOWL),
  Q: g(7, LEFT_HALF, [[3.85, 9], [4.8, 9], [6, 7.8], [6, 3.6]], { p: [[3.85, 3.6], [5.0, 2.6], [7, 0.6], [7, -0.9], [5.9, -0.9], [3.85, 1.2]] }),
  R: g(7, STEM, P_BOWL, [[6, 0], [6, 1.9], [4.9, 3.0]]),
  S: g(7, [[6, 7], [6, 7.8], [4.8, 9], [2.2, 9], [1, 7.8], [1, 6.2], [2.2, 5], [4.8, 5], [6, 3.8], [6, 2.2], [4.8, 1], [2.2, 1], [1, 2.2], [1, 3]]),
  T: g(7, [[0.1, 9], [6.9, 9]], [[3.5, 7.45], [3.5, 0]]),
  U: g(7, [[1, 10], [1, 2.2], [2.2, 1], [4.8, 1], [6, 2.2], [6, 10]]),
  V: g(7, [[1, 10], [1, 4.4], [3.5, 1.4], [6, 4.4], [6, 10]]),
  W: g(9.4, [[1, 10], [1, 1], [7.2, 1], [8.4, 2.2], [8.4, 10]], [[4.7, 2], [4.7, 7.8]]),
  X: g(7, [[1, 10], [1, 7.4], [6, 2.6], [6, 0]], [[6, 10], [6, 7.4], [4.95, 6.4]], [[1, 0], [1, 2.6], [2.05, 3.6]]),
  Y: g(7, [[1, 10], [1, 6.7], [2.2, 5.5], [4.8, 5.5], [6, 6.7], [6, 10]], [[3.5, 3.95], [3.5, 0]]),
  Z: g(7, [[0.4, 9], [6, 9], [6, 7.5], [1, 2.5], [1, 1], [6.6, 1]]),
  '0': g(7, LEFT_HALF, RIGHT_HALF),
  '1': g(4.6, { p: [[2.4, 0], [4.4, 0], [4.4, 10], [2.6, 10], [0.2, 7.9], [0.2, 5.7], [2.4, 7.3]] }),
  '2': g(7, [[1, 6.9], [1, 7.8], [2.2, 9], [4.8, 9], [6, 7.8], [6, 5.9], [1, 2.7], [1, 1], [6.8, 1]]),
  '3': g(7, [[1, 7.1], [1, 7.8], [2.2, 9], [4.8, 9], [6, 7.8], [6, 6.5], [4.9, 5.4], [2.6, 5.4]], [[6, 4.1], [6, 2.2], [4.8, 1], [2.2, 1], [1, 2.2], [1, 2.9]]),
  '4': g(7, [[1, 10], [1, 3.5], [7, 3.5]], [[5, 10], [5, 5.05]], [[5, 1.95], [5, 0]]),
  '5': g(7, [[6.4, 9], [1, 9], [1, 5.5], [4.8, 5.5], [6, 4.3], [6, 2.2], [4.8, 1], [2.2, 1], [1, 2.2], [1, 2.9]]),
  '6': g(7, [[6, 7.1], [6, 7.8], [4.8, 9], [2.2, 9], [1, 7.8], [1, 2.2], [2.2, 1], [4.8, 1], [6, 2.2], [6, 4.3], [4.8, 5.5], [2.55, 5.5]]),
  '7': g(6.8, [[0.2, 9], [5.8, 9], [5.8, 7.2], [2.9, 3.6], [2.9, 0]]),
  // A full slab for a waist: with a floating bar this reads as a zero from a distance.
  '8': g(7, [[1.2, 6.25], [1.2, 7.8], [2.3, 9], [4.7, 9], [5.8, 7.8], [5.8, 6.25]], { p: [[0.7, 4.1], [6.3, 4.1], [6.3, 5.9], [0.7, 5.9]] }, [[1, 3.75], [1, 2.2], [2.2, 1], [4.8, 1], [6, 2.2], [6, 3.75]]),
  '9': g(7, [[1, 2.9], [1, 2.2], [2.2, 1], [4.8, 1], [6, 2.2], [6, 7.8], [4.8, 9], [2.2, 9], [1, 7.8], [1, 5.7], [2.2, 4.5], [4.45, 4.5]]),
  '.': g(2, [[1, 0], [1, 2]]),
  ',': g(2, { p: [[0, 2], [0, 0], [-0.4, -1.8], [1, -1.8], [2, 0.2], [2, 2]] }),
  '!': g(2, [[1, 10], [1, 3.2]], [[1, 2], [1, 0]]),
  '?': g(7, [[1, 7], [1, 7.8], [2.2, 9], [4.8, 9], [6, 7.8], [6, 6], [3.5, 4.4], [3.5, 3.2]], [[3.5, 2], [3.5, 0]]),
  ':': g(2, [[1, 2], [1, 4]], [[1, 6.5], [1, 8.5]]),
  '-': g(4.4, [[0, 5], [4.4, 5]]),
  '+': g(6, [[0, 5], [6, 5]], [[3, 6.5], [3, 8]], [[3, 3.5], [3, 2]]),
  '/': g(6, { p: [[0, 0], [2, 0], [6, 10], [4, 10]] }),
  "'": g(2, [[1, 10], [1, 7]]),
  '&': g(8, [[6.4, 0.9], [5.2, 1], [2.2, 1], [1, 2.2], [1, 3.7], [2.2, 4.9], [4.6, 4.9], [5.2, 6], [5.2, 7.8], [4.2, 9], [2.8, 9], [1.8, 7.9], [1.8, 6.6]], [[7, 4.4], [7, 2.2]]),
  '(': g(3.4, [[3.4, 9.4], [1, 7.4], [1, 2.6], [3.4, 0.6]]),
  ')': g(3.4, [[0, 9.4], [2.4, 7.4], [2.4, 2.6], [0, 0.6]]),
  '>': g(6, [[0.4, 9.2], [4.6, 5], [0.4, 0.8]]),
  '<': g(6, [[5.6, 9.2], [1.4, 5], [5.6, 0.8]]),
  ' ': g(3.6),
};
const UNKNOWN = g(6, [[1, 0], [1, 9], [5, 9], [5, 1], [2.4, 1]]);

const signedArea = (p: readonly P2[]): number => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
};
const ccw = (p: readonly P2[]): P2[] => (signedArea(p) < 0 ? [...p].reverse() : [...p]);

/** Offset a corner so both neighboring edges move by d to their left. */
function miter(a: P2, b: P2, c: P2, d: number): P2 {
  const n = (p: P2, q: P2): P2 => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
  };
  const n0 = n(a, b);
  const n1 = n(b, c);
  const k = 1 + n0[0] * n1[0] + n0[1] * n1[1];
  const s = d / Math.max(k, 0.35);
  return [b[0] + (n0[0] + n1[0]) * s, b[1] + (n0[1] + n1[1]) * s];
}

function strokeOutline(line: readonly P2[], half: number): P2[] {
  const side = (d: number): P2[] => line.map((p, i) => {
    const a: P2 = line[i - 1] ?? [2 * p[0] - line[i + 1][0], 2 * p[1] - line[i + 1][1]];
    const c: P2 = line[i + 1] ?? [2 * p[0] - line[i - 1][0], 2 * p[1] - line[i - 1][1]];
    return miter(a, p, c, d);
  });
  return ccw([...side(-half), ...side(half).reverse()]);
}

export interface Outline {
  /** Counterclockwise. */
  outer: P2[];
  /** Clockwise. The stencil bridges keep this empty for every built-in letter. */
  holes: P2[][];
}
export interface Glyph {
  shapes: Outline[];
  advance: number;
}

/** Outlines with cap height 1, baseline at 0. Lowercase uses the capitals. */
export function glyphPolygons(ch: string): Glyph {
  const def = GLYPHS[ch.toUpperCase()] ?? UNKNOWN;
  const shapes = def.s.map((piece): Outline => {
    const outer = 'p' in piece ? ccw(piece.p) : strokeOutline(piece, 1);
    return { outer: outer.map(([x, y]): P2 => [x / 10, y / 10]), holes: [] };
  });
  return { shapes, advance: def.w / 10 };
}

export interface TextShape {
  shapes: (Outline & { char: number })[];
  width: number;
}
/** Lay out a line of text, cap height 1, starting at x = 0. `spacing` is added between letters. */
export function textPolygons(str: string, spacing = 0.16): TextShape {
  const shapes: TextShape['shapes'] = [];
  let x = 0;
  [...str].forEach((ch, char) => {
    const gl = glyphPolygons(ch);
    for (const s of gl.shapes) shapes.push({ outer: s.outer.map(([a, b]): P2 => [a + x, b]), holes: [], char });
    x += gl.advance + spacing;
  });
  return { shapes, width: Math.max(0, x - spacing) };
}

/** Ear clipping for a simple counterclockwise polygon. Returns index triples. */
export function triangulate(p: readonly P2[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  const idx = p.map((_, i) => i);
  const area = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  let guard = p.length * p.length;
  while (idx.length > 3 && guard-- > 0) {
    let cut = -1;
    let best = -1;
    for (let i = 0; i < idx.length; i++) {
      const a = p[idx[(i + idx.length - 1) % idx.length]];
      const b = p[idx[i]];
      const c = p[idx[(i + 1) % idx.length]];
      const ar = area(a, b, c);
      if (ar <= 1e-12) continue;
      const blocked = idx.some((k) => {
        const q = p[k];
        return q !== a && q !== b && q !== c && area(a, b, q) >= -1e-12 && area(b, c, q) >= -1e-12 && area(c, a, q) >= -1e-12;
      });
      if (blocked) continue;
      // Prefer fat ears: flat shading and damage read better without slivers.
      const e = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1]), Math.hypot(a[0] - c[0], a[1] - c[1]));
      const q = ar / (e * e);
      if (q > best) {
        best = q;
        cut = i;
      }
    }
    if (cut < 0) { // only collinear points left on this ring
      cut = 0;
      idx.splice(cut, 1);
      continue;
    }
    out.push([idx[(cut + idx.length - 1) % idx.length], idx[cut], idx[(cut + 1) % idx.length]]);
    idx.splice(cut, 1);
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

export interface ExtrudeOptions {
  /** Cap height in meters. */
  size: number;
  /** Total thickness in meters. */
  depth: number;
  /** Width of the beveled edge in meters. Default 12 percent of the stroke. */
  bevel?: number;
  spacing?: number;
  align?: 'left' | 'center' | 'right';
  /** Position of the text origin: baseline height, and x by `align`. Default [0, 0, 0]. */
  at?: V3;
  /** Center vertically on `at` instead of standing on the baseline. */
  middle?: boolean;
  front: Attr;
  /** Bevel faces. Defaults to `front`. */
  edge?: Attr;
  /** Side walls and back. Defaults to `front`. */
  side?: Attr;
  /** Leave out the back face, for signs mounted on a wall. */
  noBack?: boolean;
  /** Extra attributes per letter, for example one ramp each. */
  perChar?: (index: number, ch: string) => Partial<Attr> | undefined;
}

/**
 * Add solid beveled letters. The text reads left to right for a viewer looking toward +z,
 * so the front face points to -z. Returns the width in meters.
 */
export function extrudeText(b: MeshBuilder, str: string, o: ExtrudeOptions): number {
  const layout = textPolygons(str, o.spacing);
  const chars = [...str];
  const bevel = Math.min(o.bevel ?? o.size * 0.024, o.size * 0.08, o.depth * 0.45);
  const width = layout.width * o.size;
  const [ox, oy, oz] = o.at ?? [0, 0, 0];
  const x0 = ox - (o.align === 'left' ? 0 : o.align === 'right' ? width : width / 2);
  const y0 = oy - (o.middle ? o.size / 2 : 0);
  const zf = oz - o.depth / 2;
  const zb = oz + o.depth / 2;
  for (const s of layout.shapes) {
    const extra = o.perChar?.(s.char, chars[s.char]);
    const front = { ...o.front, ...extra };
    const edge = { ...(o.edge ?? o.front), ...extra };
    const side = { ...(o.side ?? o.front), ...extra };
    const outer = s.outer.map(([x, y]): P2 => [x0 + x * o.size, y0 + y * o.size]);
    const n = outer.length;
    const inner = outer.map((p, i) => miter(outer[(i + n - 1) % n], p, outer[(i + 1) % n], bevel));
    const uv = (p: P2): [number, number] => [(p[0] - x0) / o.size, (p[1] - y0) / o.size];
    const at3 = (p: P2, z: number): V3 => [p[0], p[1], z];
    for (const [i, j, k] of triangulate(inner)) {
      b.tri(at3(inner[i], zf), at3(inner[k], zf), at3(inner[j], zf), front, [uv(inner[i]), uv(inner[k]), uv(inner[j])]);
      if (!o.noBack) b.tri(at3(inner[i], zb), at3(inner[j], zb), at3(inner[k], zb), side, [uv(inner[i]), uv(inner[j]), uv(inner[k])]);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      b.quad(at3(inner[i], zf), at3(inner[j], zf), at3(outer[j], zf + bevel), at3(outer[i], zf + bevel), edge);
      b.quad(at3(outer[i], zf + bevel), at3(outer[j], zf + bevel), at3(outer[j], zb - bevel), at3(outer[i], zb - bevel), side);
      if (!o.noBack) b.quad(at3(outer[i], zb - bevel), at3(outer[j], zb - bevel), at3(inner[j], zb), at3(inner[i], zb), side);
    }
  }
  return width;
}

// ------------------------------------------------------------------------------------------------
// Pixel face, drawn by hand. Each letter is a row list, most significant bit on the left.
// LARGE: 12 rows, 2-texel strokes with stencil bridges, up to 8 wide. SMALL: 7 rows, up to 5 wide.
const LARGE: Record<string, string> = {
  A: '3C7EE7C3C3C3DFDFC3C3C3C3', B: 'DCDEC7C3C7DEDEC7C3C7DEDC', C: '3C7EE7C3C0C0C0C0C3E77E3C', D: 'DCDEC7C3C3C3C3C3C3C7DEDC',
  E: 'FEFEC0C0C0DCDCC0C0C0FEFE', F: 'FEFEC0C0C0DCDCC0C0C0C0C0', G: '3C7EE7C3C0C0CFCFC3E77E3C', H: 'C3C3C3C3C3DFDFC3C3C3C3C3',
  I: 'C0C0C0C0C0C0C0C0C0C0C0C0', J: '03030303030303C3C3E77E3C', K: 'C3C3C6CCD8D0D0D8CCC6C3C3', L: 'C0C0C0C0C0C0C0C0C0C0FEFE',
  M: 'C3E7FFFFDBDBDBC3C3C3C3C3', N: 'C3E3E3F3F3DBDBCFCFC7C7C3', O: '3C7EE7C3C3C3C3C3C3E77E3C', P: 'DCDEC7C3C3C7DEDCC0C0C0C0',
  Q: '3C7EE7C3C3C3C3C3CBE67F3B', R: 'DCDEC7C3C3C7DEDCC6C6C3C3', S: '3C7EE7C0E07C3E0703E77E3C', T: 'FFFF00181818181818181818',
  U: 'C3C3C3C3C3C3C3C3C3E77E3C', V: 'C3C3C3C3C3C3C366667E3C18', W: 'C3C3C3C3C3DBDBDBFFFFE7C3', X: 'C3C3E7663C18183C66E7C3C3',
  Y: 'C3C3C3E77E3C001818181818', Z: 'FFFF03070E1C3870E0C0FFFF',
  '0': '3C7EE7C3C3DBDBC3C3E77E3C', '1': '3070F0B03030303030303030', '2': '3C7EE7C303070E1C3870FFFF', '3': '3C7EE703031E1E0303E77E3C',
  '4': 'C6C6C6C6C6C6FFFF00060606', '5': 'FFFFC0C0FCFE070303E77E3C', '6': '3C7EE0C0FCFEE7C3C3E77E3C', '7': 'FFFF030306060C0C18181818',
  '8': '3C7EC3C3C33C3CC3C3C37E3C', '9': '3C7EE7C3C3E77F3F03077E3C',
  '.': '00000000000000000000C0C0', ',': '000000000000000000C0C080', '!': 'C0C0C0C0C0C0C0C00000C0C0', '?': '3C7EE7C303060C0C0C000C0C',
  ':': '00000000C0C00000C0C00000', '-': '0000000000F8F80000000000', '/': '060606060C0C181830303030', "'": 'C0C0C0000000000000000000',
  '+': '000000303000FCFC00303000', '&': '386C6C6C3870DACECCCE7B31',
};
const SMALL: Record<string, string> = {
  A: '0E11111F111111', B: '1E11111E11111E', C: '0E11101010110E', D: '1E11111111111E', E: '1F10101E10101F', F: '1F10101E101010',
  G: '0E11101711110F', H: '1111111F111111', I: '1C08080808081C', J: '0301010111110E', K: '11121418141211', L: '1010101010101F',
  M: '111B1515111111', N: '11191915131311', O: '0E11111111110E', P: '1E11111E101010', Q: '0E11111115120D', R: '1E11111E141211',
  S: '0F10100E01011E', T: '1F040404040404', U: '1111111111110E', V: '111111110A0A04', W: '11111115151B11', X: '11110A040A1111',
  Y: '11110A04040404', Z: '1F01020408101F',
  '0': '0E11131519110E', '1': '0818080808081C', '2': '0E11010608101F', '3': '1E01010E01011E', '4': '1212121F020202',
  '5': '1F101E0101110E', '6': '0608101E11110E', '7': '1F010202040404', '8': '0E11110E11110E', '9': '0E11110F01020C',
  '.': '00000000001818', ',': '00000000181810', '!': '10101010100010', '?': '0E110106040004', ':': '00181800181800', '-': '0000001C000000',
  '/': '01020204080810', "'": '10100000000000', '+': '0004041F040400', '&': '0C12140C15120D',
};

interface PixelGlyph {
  w: number;
  h: number;
  on: (x: number, y: number) => boolean;
}
export function pixelGlyph(ch: string, large: boolean, shape?: string): PixelGlyph {
  const h = large ? 12 : 7;
  const cell = large ? 8 : 5;
  const hex = shape ?? (large ? LARGE : SMALL)[ch.toUpperCase()];
  if (!hex) return { w: ch === ' ' ? (large ? 5 : 3) : 3, h, on: () => false };
  const rows = Array.from({ length: h }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
  const all = rows.reduce((a, b) => a | b, 0);
  let lo = 0;
  while (!(all & (1 << (cell - 1 - lo)))) lo++;
  let hi = cell - 1;
  while (!(all & (1 << (cell - 1 - hi)))) hi--;
  return { w: hi - lo + 1, h, on: (x, y) => x >= 0 && y >= 0 && y < h && x <= hi - lo && (rows[y] & (1 << (cell - 1 - lo - x))) !== 0 };
}

/** A small canvas of tones 0..255. 0 means "no sign here, show the wall". */
export class Pix {
  readonly w: number;
  readonly h: number;
  readonly d: Uint8Array;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.d = new Uint8Array(w * h);
  }
  get(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.d[y * this.w + x];
  }
  set(x: number, y: number, v: number): void {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = v;
  }
  rect(x0: number, y0: number, w: number, h: number, v: number): void {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.set(x, y, v);
  }
  /** Lit top and left edges, dark bottom and right. */
  bevel(x0: number, y0: number, w: number, h: number, hi: number, lo: number): void {
    this.rect(x0, y0, w, 1, hi);
    this.rect(x0, y0, 1, h, hi);
    this.rect(x0, y0 + h - 1, w, 1, lo);
    this.rect(x0 + w - 1, y0, 1, h, lo);
  }
  rivet(x: number, y: number): void {
    this.set(x, y, 190);
    this.set(x + 1, y, 130);
    this.set(x, y + 1, 130);
    this.set(x + 1, y + 1, 26);
  }
}
const rnd = (a: number, b: number): number => {
  let v = (Math.imul(a + 91, 374761393) + Math.imul(b + 17, 668265263)) | 0;
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
};

const measure = (s: string, large: boolean): number =>
  [...s].reduce((w, c) => w + pixelGlyph(c, large).w + (large ? 2 : 1), 0) - (large ? 2 : 1);

function drawText(p: Pix, s: string, x: number, y: number, large: boolean, ink: (x: number, y: number) => number): void {
  for (const c of s) {
    const gl = pixelGlyph(c, large);
    for (let j = 0; j < gl.h; j++) for (let i = 0; i < gl.w; i++) if (gl.on(i, j)) p.set(x + i, y + j, ink(x + i, y + j));
    x += gl.w + (large ? 2 : 1);
  }
}

/**
 * panel: dark enameled plate, lit letters (tone 255, meant to glow)
 * warning: bright plate with dark letters and a striped edge
 * stencil: worn paint straight on the wall, no plate
 * plate: small riveted name plate
 * arrow: panel with a direction arrow; text starts with "<" or ">"
 * title: the big sign over the mine mouth
 * filesize: a number painted across the facade
 */
export type SignKind = 'panel' | 'warning' | 'stencil' | 'plate' | 'arrow' | 'title' | 'filesize';
export interface SignEntry {
  id: string;
  /** "|" breaks lines. */
  text: string;
  kind: SignKind;
  size?: 'small' | 'large';
}
export interface SignRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LIT = 255; // letters that should glow use exactly this value
const STRIPE = (x: number, y: number): number => ((x + y) % 8 < 4 ? 176 : 22);

function drawArrow(p: Pix, x: number, y: number, right: boolean, v: number): void { // 18 x 15
  for (let j = 0; j < 15; j++) {
    for (let i = 0; i < 18; i++) {
      const u = right ? i : 17 - i;
      const d = Math.abs(j - 7);
      if ((u < 10 && d < 3) || (u >= 9 && d <= 17 - u)) if (!(u === 4 || u === 5)) p.set(x + i, y + j, v);
    }
  }
}

function drawSign(e: SignEntry): { pix: Pix; letters: SignRect[] } {
  if (e.kind === 'title') return drawTitle(e.text);
  if (e.kind === 'filesize') return { pix: drawFilesize(e.text), letters: [] };
  const large = (e.size ?? 'large') === 'large';
  const arrow = e.kind === 'arrow' ? (e.text.startsWith('<') ? -1 : 1) : 0;
  const lines = (arrow ? e.text.slice(1).trim() : e.text).split('|');
  const lh = large ? 12 : 7;
  const gap = large ? 4 : 3;
  const tw = Math.max(...lines.map((l) => measure(l, large)));
  const th = lines.length * lh + (lines.length - 1) * gap;
  const pad = e.kind === 'stencil' ? 1 : e.kind === 'plate' ? 5 : large ? 8 : 6;
  const stripes = e.kind === 'warning' ? 6 : 0;
  const aw = arrow ? 24 : 0;
  const w = tw + pad * 2 + aw;
  const h = Math.max(th, arrow ? 15 : 0) + pad * 2 + stripes * 2;
  const p = new Pix(w, h);
  const seed = [...e.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
  let ink: (x: number, y: number) => number;
  if (e.kind === 'stencil') {
    // Paint lost in small clumps, more of it low down where carts scrape past.
    ink = (x, y) => (rnd(seed + (x >> 1), y >> 1) < 0.02 + (y / h) * 0.08 && rnd(seed + x, y + 40) < 0.75 ? 0 : 186);
  } else if (e.kind === 'warning') {
    p.rect(0, 0, w, h, 168);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (y < stripes || y >= h - stripes) p.set(x, y, STRIPE(x, y));
    p.rect(0, stripes, w, 1, 60);
    p.rect(0, h - stripes - 1, w, 1, 60);
    p.bevel(0, 0, w, h, 216, 40);
    p.rivet(2, stripes + 2);
    p.rivet(w - 4, stripes + 2);
    p.rivet(2, h - stripes - 4);
    p.rivet(w - 4, h - stripes - 4);
    for (let y = stripes + 1; y < h - stripes - 1; y++) for (let x = 1; x < w - 1; x++) if (p.get(x, y) === 168 && rnd(seed + (x >> 1), y >> 1) < 0.05) p.set(x, y, 128);
    ink = () => 18;
  } else {
    const plate = e.kind === 'plate';
    p.rect(0, 0, w, h, plate ? 96 : 34);
    p.bevel(0, 0, w, h, 170, 22);
    if (!plate) {
      p.rect(1, 1, w - 2, 1, 104);
      p.rect(1, 1, 1, h - 2, 104);
      p.bevel(2, 2, w - 4, h - 4, 20, 92); // sunk enamel field
      for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) p.set(x, y, y < h * 0.4 && (x + y) % 2 === 0 ? 44 : 34);
    } else {
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (rnd(seed + (x >> 2), y) < 0.12) p.set(x, y, 84);
      p.rivet(2, (h >> 1) - 1);
      p.rivet(w - 4, (h >> 1) - 1);
    }
    ink = plate ? () => 232 : () => LIT;
  }
  const letters: SignRect[] = [];
  const top = stripes + Math.floor((h - stripes * 2 - th) / 2);
  lines.forEach((l, i) => {
    const lw = measure(l, large);
    const x = pad + (arrow < 0 ? aw : 0) + Math.floor((tw - lw) / 2);
    const y = top + i * (lh + gap);
    if (e.kind === 'plate') drawText(p, l, x + 1, y + 1, large, () => 30); // engraved shadow
    drawText(p, l, x, y, large, ink);
  });
  if (arrow) drawArrow(p, arrow < 0 ? pad : w - pad - 18, Math.floor((h - 15) / 2), arrow > 0, LIT);
  return { pix: p, letters };
}

/** Scale2x: doubles pixel art while keeping its corners cut, never blurred. */
export function scale2x(on: (x: number, y: number) => boolean): (x: number, y: number) => boolean {
  return (x, y) => {
    const cx = x >> 1;
    const cy = y >> 1;
    const c = on(cx, cy);
    const v = on(cx, cy + ((y & 1) * 2 - 1));
    const h = on(cx + ((x & 1) * 2 - 1), cy);
    const vo = on(cx, cy - ((y & 1) * 2 - 1));
    const ho = on(cx - ((x & 1) * 2 - 1), cy);
    return v === h && v !== vo && h !== ho ? v : c;
  };
}

/**
 * The sign over the mine mouth: solid letters bolted to a trussed board, with a row of bulbs above and below.
 * Eight letters, eight bits. Each is painted with one tone fewer than the one before, down to a flat last letter.
 * `letters` lists every letter's box, left to right, so the scene can color and switch each one.
 */
export function drawTitle(text: string): { pix: Pix; letters: SignRect[] } {
  const words = text.split(' ');
  const laid = words.map((word) => {
    const s = 4;
    let x = 0;
    const gl = [...word].map((c) => {
      const base = pixelGlyph(c, true);
      let on = scale2x(base.on);
      on = scale2x(on);
      const item = { c, x, on, w: base.w * s, h: base.h * s };
      x += base.w * s + s * 2;
      return item;
    });
    return { gl, w: x - s * 2, h: 12 * s };
  });
  const gap = 26;
  const inner = laid.reduce((a, l) => a + l.w, 0) + gap * (laid.length - 1);
  const w = inner + 32;
  const H = Math.max(...laid.map((l) => l.h));
  const h = H + 34;
  const p = new Pix(w, h);
  p.rect(0, 5, w, h - 10, 30);
  for (let y = 7; y < h - 7; y++) { // ribbed backing board
    for (let x = 2; x < w - 2; x++) p.set(x, y, x % 8 === 0 ? 18 : x % 8 === 1 ? 52 : 34);
  }
  p.bevel(0, 5, w, h - 10, 150, 16);
  p.rect(1, 6, w - 2, 1, 96);
  p.rect(1, h - 7, w - 2, 1, 14);
  for (const [y0, dir] of [[0, 1], [h - 7, -1]] as const) { // bulb rails
    p.rect(0, y0, w, 7, 74);
    p.rect(0, y0, w, 1, 158);
    p.rect(0, y0 + 6, w, 1, 20);
    for (let x = 5; x < w - 6; x += 10) {
      p.rect(x, y0 + 2, 4, 3, LIT);
      p.rect(x + 1, y0 + 1, 2, 5, LIT);
      p.set(x - 1, y0 + 3, 180);
      p.set(x + 4, y0 + 3, 180);
      if (dir > 0) p.set(x + 1, y0 + 7, 90);
    }
  }
  const letters: SignRect[] = [];
  let x0 = 16;
  for (const l of laid) {
    const y0 = 17 + (H - l.h); // everything stands on one baseline
    for (const q of l.gl) {
      const ox = x0 + q.x;
      const depth = l.h > 30 ? 4 : 2;
      for (let y = 0; y < q.h; y++) for (let x = 0; x < q.w; x++) if (q.on(x, y)) for (let k = depth; k > 0; k--) p.set(ox + x + k, y0 + y + k, k === depth ? 10 : 66);
      for (let y = 0; y < q.h; y++) {
        for (let x = 0; x < q.w; x++) {
          if (!q.on(x, y)) continue;
          const t = l.h > 30 ? 2 : 1;
          const lit = !q.on(x - t, y) || !q.on(x, y - t);
          const dark = !q.on(x + t, y) || !q.on(x, y + t);
          const f = y / q.h;
          const tones = 8 - letters.length; // painted tones, top to bottom
          let v = 230 - Math.floor(Math.min(f * tones + ((x + y) & 1 ? 0.35 : 0), tones - 1)) * (76 / Math.max(1, tones - 1));
          if (lit && !dark) v = 250;
          else if (dark && !lit) v = 112;
          p.set(ox + x, y0 + y, v);
        }
      }
      letters.push({ x: ox, y: y0, w: q.w, h: q.h });
    }
    x0 += l.w + gap;
  }
  for (const x of [4, w - 6]) for (const y of [11, h - 13]) p.rivet(x, y);
  return { pix: p, letters };
}

/** The size of the whole demo, painted on the steel like a hangar number: tall digits, the unit under their right end. */
function drawFilesize(kb: string): Pix {
  const solid: Record<string, string> = { K: 'C3C7CEDCF8F0F0F8DCCEC7C3', B: 'FCFEC7C3C7FEFEC7C3C7FEFC' }; // no stencil gaps: with them KB reads as K13
  const rows = [{ text: kb, big: true }, { text: 'KB', big: false }].map(({ text, big }) => {
    const s = big ? 4 : 2;
    let x = 0;
    const gl = [...text].map((c) => {
      const base = pixelGlyph(c, true, solid[c]);
      const twice = scale2x(base.on);
      const item = { x, on: big ? scale2x(twice) : twice, w: base.w * s, h: base.h * s };
      x += (base.w + 2) * s;
      return item;
    });
    return { gl, w: x - 2 * s, h: 12 * s };
  });
  const w = rows[0].w;
  const p = new Pix(w, rows[0].h + 8 + rows[1].h);
  rows.forEach((r, i) => {
    for (const q of r.gl) for (let y = 0; y < q.h; y++) for (let x = 0; x < q.w; x++) {
      if (!q.on(x, y)) continue;
      const X = w - r.w + q.x + x, Y = (i ? rows[0].h + 8 : 0) + y;
      const lost = rnd(X >> 2, (Y >> 2) + 9) < 0.05 && rnd(X, Y) < 0.8; // paint chips off in clumps
      if (!lost) p.set(X, Y, 200);
    }
  });
  return p;
}

/** Everything the mine needs. Greetings get ids greet0, greet1, ... `kb` is painted beside the mouth. */
export function defaultSigns(kb?: string): SignEntry[] {
  const s = (id: string, text: string, kind: SignKind, size?: SignEntry['size']): SignEntry => ({ id, text, kind, size });
  return [
    s('title', TITLE, 'title'),
    ...(kb ? [s('filesize', kb, 'filesize')] : []),
    ...GREETINGS.map((name, i) => s(`greet${i}`, name, 'panel')),
    s('danger', 'DANGER', 'warning'),
    s('no_open_color', 'NO OPEN|COLOR', 'warning'),
    s('keep_clear', 'KEEP CLEAR', 'warning'),
    s('do_not_look', 'DO NOT LOOK|AT THE VEINS', 'warning', 'small'),
    s('wear_mask', 'LIVE COLOR|WEAR YOUR VISOR', 'warning', 'small'),
    s('drill_zone', 'DRILL ZONE', 'warning'),
    s('sector1', 'SECTOR 1', 'panel'),
    s('sector4', 'SECTOR 4', 'panel'),
    s('sector7', 'SECTOR 7', 'panel'),
    s('reactor', '> REACTOR', 'arrow'),
    s('surface', '< SURFACE', 'arrow'),
    s('exit', '> EXIT', 'arrow'),
    s('shaft', '> SHAFT B', 'arrow'),
    s('level_12', 'LEVEL 12', 'stencil'),
    s('level_40', 'LEVEL 40', 'stencil'),
    s('no_smoking', 'NO SPARKS', 'stencil'),
    s('up', 'THIS WAY UP', 'stencil'),
    s('days', '000 DAYS|SINCE LAST LEAK', 'panel', 'small'),
    s('pipe_magenta', 'MAGENTA', 'plate', 'small'),
    s('pipe_turquoise', 'TURQUOISE', 'plate', 'small'),
    s('pipe_violet', 'VIOLET', 'plate', 'small'),
    s('pump', 'PUMP 3', 'plate', 'small'),
    s('valve', 'MAIN VALVE', 'plate', 'small'),
    s('you_are_here', 'YOU ARE HERE', 'panel'),
    ...CREDITS.map((c, i) => s(`credit${i}`, `${c.role}|${c.name}`, 'panel', 'small')),
  ];
}

export const SIGN_ATLAS_SIZE = 1024;
export interface SignAtlasData {
  data: Uint8Array;
  rects: Map<string, SignRect>;
  /** Letter boxes inside the title, in atlas texels. */
  letters: Map<string, SignRect[]>;
}

/** Draw and pack the signs. Pure CPU work, usable in tests. Signs keep a 2-texel empty border. */
export function buildSignAtlas(entries: readonly SignEntry[] = defaultSigns()): SignAtlasData {
  const S = SIGN_ATLAS_SIZE;
  const data = new Uint8Array(S * S);
  const rects = new Map<string, SignRect>();
  const letters = new Map<string, SignRect[]>();
  const drawn = entries.map((e) => ({ e, ...drawSign(e) })).sort((a, b) => b.pix.h - a.pix.h || b.pix.w - a.pix.w);
  let x = 2;
  let y = 2;
  let row = 0;
  for (const { e, pix, letters: ls } of drawn) {
    if (x + pix.w + 2 > S) {
      x = 2;
      y += row + 2;
      row = 0;
    }
    if (pix.w + 4 > S || y + pix.h + 2 > S) throw new Error(`Sign atlas is full at "${e.id}"`);
    for (let j = 0; j < pix.h; j++) data.set(pix.d.subarray(j * pix.w, (j + 1) * pix.w), (y + j) * S + x);
    rects.set(e.id, { x, y, w: pix.w, h: pix.h });
    if (ls.length) letters.set(e.id, ls.map((r) => ({ x: x + r.x, y: y + r.y, w: r.w, h: r.h })));
    x += pix.w + 2;
    row = Math.max(row, pix.h);
  }
  return { data, rects, letters };
}

/**
 * The sign atlas, r8unorm 1024 x 1024, row 0 at the top. One texel matches one wall texel (6.25 cm).
 * Values: 0 = no sign, show the wall. 1.0 (exactly 255) = lit letter or bulb, give it emission.
 * Anything between is the perceived tone of paint or metal: albedo = value^1.7.
 */
export function createSignAtlas(gpu: Gpu, entries?: readonly SignEntry[]): SignAtlasData & { tex: GPUTexture } {
  const a = buildSignAtlas(entries);
  const S = SIGN_ATLAS_SIZE;
  const tex = gpu.device.createTexture({
    label: 'signs', size: [S, S], format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  gpu.queue.writeTexture({ texture: tex }, a.data as Uint8Array<ArrayBuffer>, { bytesPerRow: S }, [S, S]);
  return { ...a, tex };
}
