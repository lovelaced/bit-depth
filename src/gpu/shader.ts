import type { Gpu } from './device.ts';

// Every .wgsl file in src/ is available to `//#include "name"` by its base name.
const files = import.meta.glob('../**/*.wgsl', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const lib = new Map<string, string>();
for (const [path, src] of Object.entries(files)) lib.set(path.split('/').pop()!.replace('.wgsl', ''), src);

export interface LinkedShader {
  code: string;
  /** For each output line, "file:line". */
  origin: string[];
}

/** Expand includes. Each file is included at most once. `defines` become `const NAME = value;`. */
export function link(name: string, defines: Record<string, string | number | boolean> = {}): LinkedShader {
  const seen = new Set<string>();
  const out: string[] = [];
  const origin: string[] = [];
  const header: string[] = [];
  const add = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = lib.get(file);
    if (src === undefined) throw new Error(`Shader not found: ${file}`);
    src.split('\n').forEach((line, i) => {
      const inc = line.match(/^\s*\/\/#include\s+"([\w-]+)"/);
      if (inc) add(inc[1]);
      else if (/^\s*(enable|requires|diagnostic)\b/.test(line)) header.push(line);
      else {
        out.push(line);
        origin.push(`${file}.wgsl:${i + 1}`);
      }
    });
  };
  add(name);
  const defs = Object.entries(defines).map(([k, v]) => `const ${k} = ${v};`);
  return {
    code: [...header, ...defs, ...out].join('\n'),
    origin: [...header.map(() => 'header'), ...defs.map(() => 'define'), ...origin],
  };
}

export async function shader(
  gpu: Gpu, name: string, defines: Record<string, string | number | boolean> = {},
): Promise<GPUShaderModule> {
  const l = link(name, defines);
  const module = gpu.device.createShaderModule({ label: name, code: l.code });
  const info = await module.getCompilationInfo();
  const errs = info.messages.filter((m) => m.type === 'error');
  if (errs.length) {
    const lines = l.code.split('\n');
    const text = errs.slice(0, 8)
      .map((m) => `${l.origin[m.lineNum - 1] ?? '?'}  ${m.message}\n    ${lines[m.lineNum - 1]?.trim()}`)
      .join('\n');
    const g = globalThis as unknown as { __gpuErrors?: string[] };
    (g.__gpuErrors ??= []).push(text);
    throw new Error(`WGSL errors in ${name}:\n${text}`);
  }
  return module;
}
