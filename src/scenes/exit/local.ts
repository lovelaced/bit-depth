// The ship, the lettering, flying rock, the crater and the frozen trail. Rasterized with 4x MSAA.
import { CREDITS, TITLE } from '../../credits.ts';
import type { Gpu } from '../../gpu/device.ts';
import { shader } from '../../gpu/shader.ts';
import { add, cross, dot, hash, mul, mulB, norm, smooth, xform } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { RAMP } from '../../engine/ramps.ts';
import { MeshBuilder, VERTEX_LAYOUT } from '../../meshes/mesh.ts';
import type { MeshData } from '../../meshes/mesh.ts';
import { buildPlume, buildShip } from '../../meshes/ship.ts';
import { BAR } from '../../timeline.ts';
import { extrudeText, textPolygons } from '../../world/lettering.ts';
import { KEY } from './camera.ts';
import type { ExitCam } from './camera.ts';
import { FLIGHT, MOON_NORMAL, PUFFS, ROCKS, letterDrift, localCam, rockAt, shipAt, signPose, writePuffs } from './stage.ts';
import type { Sign } from './stage.ts';

const HDR: GPUTextureFormat = 'rgba16float';
const NEAR = 0.12;
const SHADOW = 2048;
const MAX_INST = 96;
const FIRST_LETTER = 2;

export const SIGNS: Sign[] = [
  { role: null, text: TITLE, from: 177.05, to: 179.25, yaw: 1.5, pitch: -7.4, dist: 50, width: 37, turn: 12, lean: 11, side: 1 },
  { role: CREDITS[0].role, text: CREDITS[0].name, from: 179.6, to: 181.65, yaw: -25, pitch: -9.5, dist: 44, width: 17, turn: 25, lean: 9, side: -1 },
  { role: CREDITS[1].role, text: CREDITS[1].name, from: 181.95, to: 184, yaw: -35, pitch: -12, dist: 44, width: 25, turn: 25, lean: 9, side: -1 },
];

const metal = { ramp: RAMP.WHITE, albedo: 1, gloss: 0.7 };
interface Letter {
  part: string;
  sign: number;
  x: number; // m in the sign's frame
  y: number;
  size: number; // cap height, m
  order: number;
}
/** One mesh per distinct character, one placement per letter. */
function letters(meshes: [string, MeshData][]): Letter[] {
  const out: Letter[] = [];
  const have = new Set<string>();
  const lay = (sign: number, str: string, size: number, spacing: number, y: number) => {
    const s = str.toUpperCase();
    const total = textPolygons(s, spacing).width * size;
    [...s].forEach((ch, i) => {
      if (ch === ' ') return;
      const w = textPolygons(ch, spacing).width * size;
      const x1 = textPolygons(s.slice(0, i + 1), spacing).width * size;
      const part = `letter-${ch}`;
      if (!have.has(ch)) {
        have.add(ch);
        const b = new MeshBuilder();
        extrudeText(b, ch, { size: 1, depth: 0.30, bevel: 0.05, front: metal, middle: true });
        meshes.push([part, b.build()]);
      }
      out.push({ part, sign, x: x1 - w / 2 - total / 2, y, size, order: (x1 - w / 2) / total });
    });
  };
  SIGNS.forEach((s, i) => {
    const size = s.width / textPolygons(s.text.toUpperCase(), 0.17).width;
    lay(i, s.text, size, 0.17, 0);
    if (s.role) lay(i, s.role, Math.min(size * 0.36, 1.9), 0.3, size * 0.5 + 2.3);
  });
  return out;
}
function rock(): MeshData {
  const b = new MeshBuilder();
  const P: V3[] = [];
  const phi = (1 + Math.sqrt(5)) / 2;
  for (const s of [-1, 1]) for (const q of [-phi, phi]) P.push([0, s, q], [s, q, 0], [q, 0, s]);
  const v = P.map((p, i) => mul(norm(p), 0.55 + 0.5 * hash(i * 7 + 3)));
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) {
    const d = (a: number, c: number) => Math.hypot(P[a][0] - P[c][0], P[a][1] - P[c][1], P[a][2] - P[c][2]);
    if (d(i, j) > 2.1 || d(j, k) > 2.1 || d(i, k) > 2.1) continue;
    const n = cross(add(v[j], mul(v[i], -1)), add(v[k], mul(v[i], -1)));
    if (dot(n, v[i]) > 0) b.tri(v[i], v[j], v[k], { ramp: RAMP.ROCK });
    else b.tri(v[i], v[k], v[j], { ramp: RAMP.ROCK });
  }
  return b.build();
}

interface Part {
  first: number;
  count: number;
}

export class LocalScene {
  readonly view: GPUTextureView; // resolved, premultiplied
  private gpu: Gpu;
  private ms: GPUTextureView;
  private depth: GPUTextureView;
  private shadow: GPUTextureView;
  private vb!: GPUBuffer;
  private inst: GPUBuffer;
  private instData = new Float32Array(MAX_INST * 16);
  private puffBuf: GPUBuffer;
  private puffData = new Float32Array(PUFFS * 8);
  private parts: Record<string, Part> = {};
  private letters: Letter[] = [];
  private poses = SIGNS.map(signPose);
  private g1!: GPUBindGroup;
  private g2!: GPUBindGroup;
  private pipes!: { main: GPURenderPipeline; add: GPURenderPipeline; shadow: GPURenderPipeline; moon: GPURenderPipeline; puff: GPURenderPipeline };
  private firstRock = 0;
  private showMoon = true;
  private showAny = true;

  private constructor(gpu: Gpu, w: number, h: number) {
    this.gpu = gpu;
    const d = gpu.device;
    const RT = GPUTextureUsage.RENDER_ATTACHMENT;
    this.view = d.createTexture({ label: 'exit-local', size: [w, h], format: HDR, usage: RT | GPUTextureUsage.TEXTURE_BINDING }).createView();
    this.ms = d.createTexture({ label: 'exit-local-ms', size: [w, h], format: HDR, usage: RT, sampleCount: 4 }).createView();
    this.depth = d.createTexture({ label: 'exit-local-depth', size: [w, h], format: 'depth32float', usage: RT, sampleCount: 4 }).createView();
    this.shadow = d.createTexture({ label: 'exit-shadow', size: [SHADOW, SHADOW], format: 'depth32float', usage: RT | GPUTextureUsage.TEXTURE_BINDING }).createView();
    const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    this.inst = d.createBuffer({ label: 'exit-inst', size: this.instData.byteLength, usage: S });
    this.puffBuf = d.createBuffer({ label: 'exit-puffs', size: this.puffData.byteLength, usage: S });
  }

  static async create(gpu: Gpu, layout0: GPUBindGroupLayout, w: number, h: number): Promise<LocalScene> {
    const s = new LocalScene(gpu, w, h);
    const d = gpu.device;
    const meshes: [string, MeshData][] = [['ship', buildShip()], ['plume', buildPlume()], ['rock', rock()]];
    s.letters = letters(meshes);
    const total = meshes.reduce((n, [, m]) => n + m.count, 0);
    s.vb = d.createBuffer({ label: 'exit-verts', size: total * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    let at = 0;
    for (const [name, m] of meshes) {
      gpu.queue.writeBuffer(s.vb, at * 32, m.vertices);
      s.parts[name] = { first: at, count: m.count };
      at += m.count;
    }
    const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const l1 = d.createBindGroupLayout({
      entries: [0, 1].map((binding) => ({ binding, visibility: VF, buffer: { type: 'read-only-storage' as const } })),
    });
    const l2 = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
      ],
    });
    s.g1 = d.createBindGroup({ layout: l1, entries: [{ binding: 0, resource: { buffer: s.inst } }, { binding: 1, resource: { buffer: s.puffBuf } }] });
    s.g2 = d.createBindGroup({
      layout: l2,
      entries: [{ binding: 0, resource: s.shadow }, { binding: 1, resource: d.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' }) }],
    });
    const module = await shader(gpu, 'exit_local');
    const layout = d.createPipelineLayout({ bindGroupLayouts: [layout0, l1, l2] });
    const over: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    };
    const make = (label: string, vs: string, fs: string, mesh: boolean, blend: GPUBlendState | undefined, write: boolean) =>
      d.createRenderPipelineAsync({
        label: `exit-${label}`, layout,
        vertex: { module, entryPoint: vs, buffers: mesh ? [VERTEX_LAYOUT] : [] },
        fragment: { module, entryPoint: fs, targets: [{ format: HDR, blend }] },
        primitive: { cullMode: 'none' },
        multisample: { count: 4 },
        depthStencil: { format: 'depth32float', depthCompare: 'greater', depthWriteEnabled: write },
      });
    const [main, addP, moon, puff, shadow] = await Promise.all([
      make('ship', 'vs', 'fs', true, undefined, true),
      make('plume', 'vs', 'fs', true, over, false),
      make('moon', 'vsMoon', 'fsMoon', false, undefined, true),
      make('puff', 'vsPuff', 'fsPuff', false, over, false),
      d.createRenderPipelineAsync({
        label: 'exit-shadow',
        layout: d.createPipelineLayout({ bindGroupLayouts: [layout0, l1] }),
        vertex: { module, entryPoint: 'vsShadow', buffers: [VERTEX_LAYOUT] },
        depthStencil: { format: 'depth32float', depthCompare: 'less', depthWriteEnabled: true, depthBias: 2, depthBiasSlopeScale: 2 },
      }),
    ]);
    s.pipes = { main, add: addP, moon, puff, shadow };
    return s;
  }

  private put(i: number, pos: V3, b: Basis, scale: number, kind: number, damage: number, emit: number, seed: number, sz = scale): void {
    const o = i * 16;
    for (let r = 0; r < 3; r++) {
      this.instData[o + r * 4] = b.r[r] * scale;
      this.instData[o + r * 4 + 1] = b.u[r] * scale;
      this.instData[o + r * 4 + 2] = b.f[r] * sz;
      this.instData[o + r * 4 + 3] = pos[r];
    }
    this.instData.set([kind, damage, emit, seed], o + 12);
  }

  /** Fills the local part of the shared uniforms and this frame's instances. */
  update(t: number, cam: ExitCam, u: Float32Array, tanX: number, tanY: number): void {
    const bar = t / BAR;
    const p = localCam(t);
    u.set([...p, NEAR], 20);
    const b = cam.basis;
    const row = (a: V3, k: number, s: number) => {
      u[24 + k] = a[0] * s;
      u[28 + k] = a[1] * s;
      u[32 + k] = a[2] * s;
      u[36 + k] = -dot(a, p) * s;
    };
    row(b.r, 0, 1 / tanX);
    row(b.u, 1, 1 / tanY);
    u[24 + 14] = NEAR;
    row(b.f, 3, 1);

    const ship = shipAt(t);
    this.put(0, ship.pos, ship.basis, 1, 0, 0.9, 1, ship.thrust);
    this.put(1, add(ship.pos, add(mul(ship.basis.r, 1.78), mul(ship.basis.f, -2.5))), ship.basis, 0.36, 0, 0, ship.thrust * 1.2, 1, 0.5 + 5 * ship.thrust);
    this.letters.forEach((l, i) => {
      const q = this.poses[l.sign];
      const d = letterDrift(SIGNS[l.sign], i + 1, l.order, t);
      const at = add(q.pos, xform(q.basis, [l.x + d.offset[0], l.y + d.offset[1], d.offset[2]]));
      this.put(FIRST_LETTER + i, at, mulB(q.basis, d.spin), d.away ? 0 : l.size, 1, 0, 0, i);
    });
    this.firstRock = FIRST_LETTER + this.letters.length;
    for (let i = 0; i < ROCKS; i++) {
      const r = rockAt(i, t);
      this.put(this.firstRock + i, r.pos, r.basis, r.scale, 2, 0, 0, i);
    }
    this.gpu.queue.writeBuffer(this.inst, 0, this.instData);
    writePuffs(this.puffData, t);
    this.gpu.queue.writeBuffer(this.puffBuf, 0, this.puffData);

    // Sun camera, centered on whatever the shot is about.
    const focusSign = this.poses[bar < 179.5 ? 0 : bar < 181.85 ? 1 : 2].pos;
    const k = smooth(176.8, 177.6, bar) * 0.55;
    const c = add(mul(ship.pos, 1 - k), mul(focusSign, k));
    const R = 26 + 6 * smooth(176.8, 177.6, bar) + Math.hypot(...add(ship.pos, mul(focusSign, -1))) * 0.35;
    const D = 160;
    const r = norm(cross([0, 1, 0], KEY));
    const up = cross(KEY, r);
    const put = (a: V3, k2: number, s: number, off: number) => {
      u[40 + k2] = a[0] * s;
      u[44 + k2] = a[1] * s;
      u[48 + k2] = a[2] * s;
      u[52 + k2] = -dot(a, c) * s + off;
    };
    put(r, 0, 1 / R, 0);
    put(up, 1, 1 / R, 0);
    put(mul(KEY, -1), 2, 0.5 / D, 0.5);
    u[55] = 1;

    u.set([...KEY, 0], 76);
    u.set([...MOON_NORMAL, 0], 68);
    u.set([...mul(FLIGHT, 74), 0], 72); // the bowl's lip, 44 m ahead of where we start
    this.showMoon = bar < 178.5;
    this.showAny = bar < 186.5;
  }

  draw(enc: GPUCommandEncoder, group0: GPUBindGroup, times: GPUQuerySet | undefined, q: number): void {
    const sh = enc.beginRenderPass({
      label: 'exit-shadow', colorAttachments: [],
      depthStencilAttachment: { view: this.shadow, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 },
      ...(times ? { timestampWrites: { querySet: times, beginningOfPassWriteIndex: q } } : {}),
    });
    const { parts, pipes } = this;
    const one = (pass: GPURenderPassEncoder, name: string, inst: number, n = 1) => pass.draw(parts[name].count, n, parts[name].first, inst);
    if (this.showAny) {
      sh.setPipeline(pipes.shadow);
      sh.setBindGroup(0, group0);
      sh.setBindGroup(1, this.g1);
      sh.setVertexBuffer(0, this.vb);
      one(sh, 'ship', 0);
      this.letters.forEach((l, i) => one(sh, l.part, FIRST_LETTER + i));
    }
    sh.end();
    const pass = enc.beginRenderPass({
      label: 'exit-local',
      colorAttachments: [{ view: this.ms, resolveTarget: this.view, loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: this.depth, depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 0 },
      ...(times ? { timestampWrites: { querySet: times, endOfPassWriteIndex: q + 1 } } : {}),
    });
    if (this.showAny) {
      pass.setBindGroup(0, group0);
      pass.setBindGroup(1, this.g1);
      pass.setBindGroup(2, this.g2);
      pass.setVertexBuffer(0, this.vb);
      pass.setPipeline(pipes.main);
      one(pass, 'ship', 0);
      this.letters.forEach((l, i) => one(pass, l.part, FIRST_LETTER + i));
      one(pass, 'rock', this.firstRock, ROCKS);
      if (this.showMoon) {
        pass.setPipeline(pipes.moon);
        pass.draw(200 * 360 * 6);
      }
      pass.setPipeline(pipes.add);
      one(pass, 'plume', 1);
      pass.setPipeline(pipes.puff);
      pass.draw(6, PUFFS);
    }
    pass.end();
  }
}
