import type { Gpu } from './device.ts';

/** Copy an rgba8unorm / bgra8unorm / r8uint / rg8uint texture to the CPU. For tools and tests only. */
export async function readTexture(gpu: Gpu, tex: GPUTexture): Promise<{ data: Uint8Array; w: number; h: number; bpp: number }> {
  const w = tex.width;
  const h = tex.height;
  const bpp = tex.format === 'r8uint' ? 1 : tex.format === 'rg8uint' ? 2 : 4;
  const stride = Math.ceil((w * bpp) / 256) * 256;
  const buf = gpu.device.createBuffer({ label: 'readback', size: stride * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = gpu.device.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: stride }, [w, h]);
  gpu.queue.submit([enc.finish()]);
  await buf.mapAsync(GPUMapMode.READ);
  const src = new Uint8Array(buf.getMappedRange());
  const data = new Uint8Array(w * h * bpp);
  for (let y = 0; y < h; y++) data.set(src.subarray(y * stride, y * stride + w * bpp), y * w * bpp);
  buf.unmap();
  buf.destroy();
  if (tex.format.startsWith('bgra')) {
    for (let i = 0; i < data.length; i += 4) {
      const b = data[i];
      data[i] = data[i + 2];
      data[i + 2] = b;
    }
  }
  return { data, w, h, bpp };
}

export async function toPng(img: { data: Uint8Array; w: number; h: number }): Promise<string> {
  const c = new OffscreenCanvas(img.w, img.h);
  const g = c.getContext('2d')!;
  const px = new Uint8ClampedArray(img.data);
  for (let i = 3; i < px.length; i += 4) px[i] = 255;
  g.putImageData(new ImageData(px, img.w, img.h), 0, 0);
  return blobToBase64(await c.convertToBlob({ type: 'image/png' }));
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
