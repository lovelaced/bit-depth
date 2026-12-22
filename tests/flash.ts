// Flash analysis on a coarse luminance grid, following the limits in the brief (section 8):
// no region larger than a quarter of the frame may flash more than three times in any one second.
// A flash is a pair of opposing changes of at least 10% of full brightness whose darker state is below 80%.
//
// Two measures:
//   together  cells that change in the same direction within 100 ms count as one region (the usual definition).
//             This is the pass or fail result.
//   local     every cell counted on its own, whatever its neighbors do. Fast motion scores high here even
//             when nothing flashes as a whole. Advisory: lower is calmer.

export const GRID = 576;
const WINDOW = 6; // frames

export interface FlashReport {
  /** Most flashes in any one second of any region larger than a quarter of the frame. */
  flashes: number;
  flashesAt: number; // frame
  /** Flashes of large regions in each second. */
  perSecond: number[];
  redFlashes: number;
  redAt: number;
  /** Share of the frame whose cells flashed more than three times in a second, at worst. */
  local: number;
  localAt: number;
  localPerSecond: number[];
}

interface Turn { at: number; up: boolean }

/** Changes of at least `step` from the last extreme, for one cell. */
export function turns(v: Float32Array, step = 0.1, darkBelow = 0.8): Turn[] {
  const out: Turn[] = [];
  let dir = 0;
  let ext = v[0];
  for (let i = 1; i < v.length; i++) {
    const x = v[i];
    if (dir !== 0 && (x - ext) * dir > 0) ext = x;
    else if (Math.abs(x - ext) >= step && Math.min(x, ext) < darkBelow) {
      dir = Math.sign(x - ext);
      ext = x;
      out.push({ at: i, up: dir > 0 });
    }
  }
  return out;
}

function together(all: Turn[][], frames: number): { up: Float32Array; down: Float32Array } {
  const up = new Float32Array(frames);
  const down = new Float32Array(frames);
  for (const cell of all) {
    let u = -1;
    let d = -1;
    for (const e of cell) { // each cell counts once per window
      const a = e.up ? up : down;
      const last = e.up ? u : d;
      for (let k = Math.max(e.at, last + 1); k < Math.min(frames, e.at + WINDOW); k++) a[k] += 1 / GRID;
      if (e.up) u = e.at + WINDOW - 1;
      else d = e.at + WINDOW - 1;
    }
  }
  return { up, down };
}

function worstSecond(area: { up: Float32Array; down: Float32Array }, frames: number, fps: number): [number, number, number[]] {
  const seq: number[] = []; // frames at which the whole region turned
  let dir = 0;
  for (let k = 0; k < frames; k++) {
    if (dir <= 0 && area.up[k] > 0.25 && area.up[k] >= area.down[k]) { dir = 1; seq.push(k); } 
    else if (dir >= 0 && area.down[k] > 0.25 && area.down[k] >= area.up[k]) { dir = -1; seq.push(k); }
  }
  let worst = 0;
  let at = 0;
  for (let i = 0, j = 0; j < seq.length; j++) {
    while (seq[j] - seq[i] >= fps) i++;
    const n = Math.floor((j - i + 1) / 2);
    if (n > worst) { worst = n; at = seq[j]; }
  }
  const per = Array.from({ length: Math.ceil(frames / fps) }, (_, i) => Math.floor(seq.filter((k) => k >= i * fps && k < (i + 1) * fps).length / 2));
  return [worst, at, per];
}

export function analyzeFlashes(luma: Uint8Array, frames: number, fps = 60): FlashReport {
  const v = new Float32Array(frames);
  const cells = (plane: 0 | 1, step: number, dark: number) => Array.from({ length: GRID }, (_, c) => {
    for (let k = 0; k < frames; k++) v[k] = luma[(k * 2 + plane) * GRID + c] / 255;
    return turns(v, step, dark);
  });
  const light = cells(0, 0.1, 0.8);
  const red = cells(1, 0.5, 2);
  const [flashes, flashesAt, perSecond] = worstSecond(together(light, frames), frames, fps);
  const [redFlashes, redAt] = worstSecond(together(red, frames), frames, fps);
  const over = new Uint16Array(frames);
  for (const t of light) {
    const mark = new Uint8Array(frames);
    for (let i = 7; i < t.length; i++) if (t[i].at - t[i - 7].at < fps) mark.fill(1, t[i].at, Math.min(frames, t[i - 7].at + fps));
    for (let k = 0; k < frames; k++) over[k] += mark[k];
  }
  let localAt = 0;
  over.forEach((x, k) => { if (x > over[localAt]) localAt = k; });
  const localPerSecond: number[] = [];
  for (let k = 0; k < frames; k += fps) localPerSecond.push(Math.max(...over.subarray(k, k + fps)) / GRID);
  return { flashes, flashesAt, perSecond, redFlashes, redAt, local: over[localAt] / GRID, localAt, localPerSecond };
}
