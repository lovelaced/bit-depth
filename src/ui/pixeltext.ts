// Sentence-case text in the same hand-drawn pixel letters as the signs in the mine.
import { pixelGlyph, scale2x } from '../world/lettering.ts';

// Rows 0 to 8, two hex digits each, most significant of 5 bits on the left. Rows 7 and 8 hang below the line.
const LOWER: Record<string, string> = {
  a: '00000E010F110F0000', b: '10101E1111111E0000', c: '00000E1110110E0000', d: '01010F1111110F0000', e: '00000E111F100E0000',
  f: '06081E080808080000', g: '00000F1111110F010E', h: '10101E111111110000', i: '10001010101010' + '0000', j: '04000404040404' + '1408',
  k: '10101214181412' + '0000', l: '10101010101010' + '0000', m: '00001A151515150000', n: '00001E111111110000', o: '00000E1111110E0000',
  p: '00001E1111111E1010', q: '00000F1111110F0101', r: '00001618101010' + '0000', s: '00000F100E011E0000', t: '00081E080808060000',
  u: '0000111111110F0000', v: '000011110A0A040000', w: '00001115151B110000', x: '0000110A040A110000', y: '0000111111110F010E',
  z: '00001F0204081F0000', '(': '040808080808040000', ')': '080404040404080000', '"': '141400000000000000', _: '0000000000001F0000',
};
export const LINE = 10; // rows from one line to the next at size 1

interface Glyph { w: number; on: (x: number, y: number) => boolean }
const cache = new Map<string, Glyph>();
function glyph(c: string): Glyph {
  let g = cache.get(c);
  if (g) return g;
  const hex = LOWER[c];
  if (hex) {
    const rows = Array.from({ length: 9 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
    const all = rows.reduce((a, b) => a | b, 0);
    const lo = 4 - Math.floor(Math.log2(all));
    const hi = 4 - Math.log2(all & -all);
    g = { w: hi - lo + 1, on: (x, y) => x >= 0 && y >= 0 && y < 9 && x <= hi - lo && (rows[y] & (16 >> (lo + x))) !== 0 };
  } else g = pixelGlyph(c, false);
  cache.set(c, g);
  return g;
}

/** Width in pixels, without the gap after the last letter. */
export const textWidth = (s: string, size = 1): number => ([...s].reduce((a, c) => a + glyph(c).w + 1, 0) - 1) * size;

export function wrap(s: string, width: number, size = 1): string[] {
  const out: string[] = [];
  for (const word of s.split(' ')) {
    const longer = out.length ? `${out[out.length - 1]} ${word}` : word;
    if (out.length && textWidth(longer, size) <= width) out[out.length - 1] = longer;
    else out.push(word);
  }
  return out;
}

/** Sizes are 1, 2 or 4. Bigger letters keep their cut corners. */
export function drawPixelText(c: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string): void {
  c.fillStyle = color;
  for (const ch of s) {
    const g = glyph(ch);
    let on = g.on;
    for (let k = size; k > 1; k >>= 1) on = scale2x(on);
    for (let j = 0; j < 9 * size; j++) {
      for (let i = 0; i < g.w * size; i++) {
        let n = 0;
        while (i + n < g.w * size && on(i + n, j)) n++;
        if (n) c.fillRect(x + i, y + j, n, 1);
        i += n;
      }
    }
    x += (g.w + 1) * size;
  }
}
