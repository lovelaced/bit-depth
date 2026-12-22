// Lab pages: small test pages that render one module in isolation and expose it to tools/shot.ts.
import type { Gpu } from './device.ts';
import { blobToBase64, readTexture, toPng } from './readback.ts';

export interface LabApi {
  /** Render one moment and return a base64 PNG. */
  shot(t: number, w: number, h: number): Promise<string>;
  /** Render many moments into a labeled grid. */
  sheet(ts: number[], w: number, h: number, cols: number): Promise<string>;
  [extra: string]: unknown;
}

/**
 * Register a renderer with the screenshot tool.
 * `render(t, w, h)` draws song time t and returns the finished rgba8unorm/bgra8unorm texture
 * (it needs COPY_SRC usage).
 */
export function registerLab(
  gpu: Gpu, render: (t: number, w: number, h: number) => Promise<GPUTexture> | GPUTexture,
  extra: Record<string, unknown> = {},
): void {
  const api: LabApi = {
    async shot(t, w, h) {
      return toPng(await readTexture(gpu, await render(t, w, h)));
    },
    async sheet(ts, w, h, cols) {
      const rows = Math.ceil(ts.length / cols);
      const c = new OffscreenCanvas(w * cols, h * rows);
      const g = c.getContext('2d')!;
      for (let i = 0; i < ts.length; i++) {
        const img = await readTexture(gpu, await render(ts[i], w, h));
        const px = new Uint8ClampedArray(img.data);
        for (let k = 3; k < px.length; k += 4) px[k] = 255;
        const cell = new OffscreenCanvas(img.w, img.h);
        cell.getContext('2d')!.putImageData(new ImageData(px, img.w, img.h), 0, 0);
        const x = (i % cols) * w;
        const y = Math.floor(i / cols) * h;
        g.drawImage(cell, x, y, w, h);
        g.fillStyle = '#000';
        g.fillRect(x, y, 118, 15);
        g.fillStyle = '#fff';
        g.font = '11px monospace';
        g.fillText(`${ts[i].toFixed(3)}s b${(ts[i] / 1.5).toFixed(3)}`, x + 3, y + 11);
      }
      return blobToBase64(await c.convertToBlob({ type: 'image/png' }));
    },
    ...extra,
  };
  (globalThis as unknown as { lab: LabApi }).lab = api;
}

export function labFailed(e: unknown): void {
  const g = globalThis as unknown as { labError?: string; __gpuErrors?: string[] };
  g.labError = e instanceof Error ? `${e.message}\n${e.stack}` : String(e);
  console.error(g.labError);
}
