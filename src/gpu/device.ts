export interface Gpu {
  device: GPUDevice;
  queue: GPUQueue;
  adapterInfo: string;
  canvasFormat: GPUTextureFormat;
  timestamps: boolean;
  /** Counts resources created after `sealed` is set. The test suite requires zero. */
  late: { sealed: boolean; count: number; what: string[] };
}

export class NoWebGpuError extends Error {}

export async function requestGpu(onLost?: (reason: string) => void): Promise<Gpu> {
  if (!('gpu' in navigator) || !navigator.gpu) throw new NoWebGpuError('WebGPU is not available');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new NoWebGpuError('No WebGPU adapter');
  const timestamps = adapter.features.has('timestamp-query');
  const want = (k: 'maxStorageBufferBindingSize' | 'maxBufferSize', v: number) => Math.min(v, adapter.limits[k]);
  const device = await adapter.requestDevice({
    requiredFeatures: timestamps ? ['timestamp-query'] : [],
    requiredLimits: {
      maxStorageBufferBindingSize: want('maxStorageBufferBindingSize', 256 * 1024 * 1024),
      maxBufferSize: want('maxBufferSize', 256 * 1024 * 1024),
    },
  });
  const late: Gpu['late'] = { sealed: false, count: 0, what: [] };
  // Watch for anything created mid-demo. A pipeline compile during playback is a visible hitch.
  for (const k of [
    'createRenderPipeline', 'createRenderPipelineAsync', 'createComputePipeline', 'createComputePipelineAsync',
    'createShaderModule', 'createTexture', 'createBuffer', 'createBindGroup',
  ] as const) {
    const orig = (device[k] as (...a: unknown[]) => unknown).bind(device);
    (device as unknown as Record<string, unknown>)[k] = (...a: unknown[]) => {
      if (late.sealed) {
        late.count++;
        if (late.what.length < 40) late.what.push(`${k}: ${(a[0] as { label?: string })?.label ?? '?'}`);
      }
      return orig(...a);
    };
  }
  device.addEventListener('uncapturederror', (e) => {
    const msg = (e as GPUUncapturedErrorEvent).error.message;
    const g = globalThis as unknown as { __gpuErrors?: string[] };
    (g.__gpuErrors ??= []).push(msg);
    console.error('[webgpu]', msg);
  });
  void device.lost.then((i) => {
    if (i.reason !== 'destroyed') onLost?.(i.message);
  });
  return {
    device,
    queue: device.queue,
    adapterInfo: `${adapter.info.vendor} ${adapter.info.architecture} ${adapter.info.description}`.trim(),
    canvasFormat: navigator.gpu.getPreferredCanvasFormat(),
    timestamps,
    late,
  };
}
