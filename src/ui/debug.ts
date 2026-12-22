import type { Demo } from '../demo.ts';
import type { Gpu } from '../gpu/device.ts';
import { score } from '../score/index.ts';
import { MARKERS } from '../score/markers.ts';
import type { LaneName } from '../score/types.ts';
import { BAR, BEAT, DURATION, sceneAt } from '../timeline.ts';

/** Scrubber, bar counter, GPU time and event lanes. Shown with ?debug=1. */
export class DebugPanel {
  private now: () => { gpu: Gpu; demo: Demo } | null;
  private text = document.createElement('div');
  private range = document.createElement('input');
  private lanes = document.createElement('canvas');
  private frames: number[] = [];

  constructor(now: () => { gpu: Gpu; demo: Demo } | null, seek: (t: number) => void) {
    this.now = now;
    const root = document.createElement('div');
    root.id = 'debug';
    this.range.type = 'range';
    this.range.min = '0';
    this.range.max = String(DURATION);
    this.range.step = '0.01';
    this.range.setAttribute('aria-label', 'Song position');
    this.range.addEventListener('input', () => seek(Number(this.range.value)));
    this.lanes.width = 1600;
    this.lanes.height = 140;
    root.append(this.text, this.range, this.lanes);
    document.body.append(root);
    document.body.style.cursor = 'default';
  }

  update(t: number): void {
    const stage = this.now();
    if (!stage) return;
    const now = performance.now();
    this.frames.push(now);
    while (this.frames.length && this.frames[0] < now - 1000) this.frames.shift();
    const bar = Math.floor(t / BAR);
    const s = sceneAt(t);
    const { w, h, scale } = stage.demo.renderer.size;
    this.text.textContent = `${t.toFixed(2)} s   bar ${bar}.${Math.floor((t % BAR) / BEAT) + 1}   ${s.name}   ${this.frames.length} fps   `
      + `indexed ${stage.demo.renderer.gpuMs.toFixed(1)} ms GPU   ${w}x${h} x${scale}   late resources ${stage.gpu.late.count}`;
    if (document.activeElement !== this.range) this.range.value = String(t);
    const g = this.lanes.getContext('2d')!;
    const W = this.lanes.width;
    g.clearRect(0, 0, W, 140);
    const span = 4 * BAR;
    const names = Object.keys(score.lanes) as LaneName[];
    names.forEach((n, i) => {
      g.fillStyle = '#777';
      g.fillText(n, 2, 11 + i * 12);
      g.fillStyle = '#ff9a3c';
      const L = score.lanes[n];
      for (let k = Math.max(0, L.index(t - 1)); k < L.events.length && L.events[k].t < t + span; k++) {
        const e = L.events[k];
        g.fillRect(50 + ((e.t - t + 1) / (span + 1)) * (W - 50), 3 + i * 12, Math.max(2, (e.dur / (span + 1)) * W - 1), 9);
      }
    });
    g.fillStyle = '#7fd6ff';
    for (const m of MARKERS) {
      const x = 50 + ((m.bar * BAR - t + 1) / (span + 1)) * (W - 50);
      if (x > 50 && x < W) g.fillText(m.kind, x, 134);
    }
    g.fillStyle = '#fff';
    g.fillRect(50 + (1 / (span + 1)) * (W - 50), 0, 1, 124);
  }
}
