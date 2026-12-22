// The picture on the cockpit's map display, and the same picture full screen from bar 89.25 to 94.
// Red holds brightness, green holds ramp / 15, blue holds glow (only the full-screen scene uses it).
import type { Gpu } from '../../gpu/device.ts';
import { shader } from '../../gpu/shader.ts';
import { IDENT, add, clamp, mix, mul, smooth, xform, xformInv } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { RAMP } from '../../engine/ramps.ts';
import type { FrameState } from '../../engine/types.ts';
import { COCKPIT_GLASS } from '../../meshes/cockpit_model.ts';
import type { CockpitView } from '../../meshes/cockpit.ts';
import { SHIP } from '../../meshes/ship.ts';
import { score } from '../../score/index.ts';
import { BAR } from '../../timeline.ts';
import { MOUTH } from '../../world/route.ts';
import type { MineWorld } from '../../world/route.ts';
import { metersToMouth } from '../../world/speed.ts';
import { cells, wallPoint } from '../arena/cells.ts';
import { RUN, buildChart } from './chart.ts';
import type { Chart } from './chart.ts';
import { FREE, Folder, lockOf } from './fold.ts';
import { UNIT, compose, inverse, levels, placed, reach } from './nest.ts';
import type { Mat, Window } from './nest.ts';
import { plainShip } from './wires.ts';
import { VERTEX_LAYOUT } from '../../meshes/mesh.ts';
import { AT, MapCamera, travelled } from './view.ts';
import type { Shot } from './view.ts';

const MAX_LINES = 6000;
const LINE_FLOATS = 12;
/** Lines are this wide on screen, in internal pixels. */
const LINE_PX = 1.35;
/** The glass shows red x GLASS_GAIN. More than 1, so lines can reach the brightest shade. */
export const GLASS_GAIN = 2;

/** How to draw one segment. */
interface Box { lum: number; ramp: number; grow: number; wide: number; glow: number; hidden: number; first: boolean; door: number }

export class MapDisplay {
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly chart: Chart;
  readonly camera: MapCamera;
  readonly w: number;
  readonly h: number;
  /** Number of lines drawn in the last frame. */
  count = 0;
  private gpu: Gpu;
  private world: MineWorld;
  private folder: Folder;
  private depth: GPUTextureView;
  private hullDepth: GPUTextureView;
  private hullPipe!: GPURenderPipeline;
  private hull: { vb: GPUBuffer; n: number };
  private pipe!: GPURenderPipeline;
  private group!: GPUBindGroup;
  private hullGroup!: GPUBindGroup;
  private lineBuf: GPUBuffer;
  private viewBuf: GPUBuffer;
  private L = new Float32Array(MAX_LINES * LINE_FLOATS);
  private u = new Float32Array(40);
  private hot: Float32Array;
  /** Bar at which each tube locks onto the hull. */
  private lock: Float32Array;
  /** Map space to view space while the mine folds. Null when the line shader does it. */
  private toView: Mat | null = null;
  /** The view through the folded ship's own screen. Corridors behind it are left out. */
  private hole: Window | null = null;
  private fromShip: Mat;
  private escBox: Float32Array;
  private escS: Float32Array;
  private escDoor: Int8Array;
  private shell: Float32Array;
  private box: Box = { lum: 0, ramp: 0, grow: 1, wide: 1, glow: 0, hidden: 0.25, first: false, door: -1 };
  private cam: V3 = [0, 0, 0];

  private constructor(gpu: Gpu, world: MineWorld, w: number, h: number) {
    this.gpu = gpu;
    this.world = world;
    this.w = w;
    this.h = h;
    const d = gpu.device;
    this.texture = d.createTexture({
      label: 'map display', size: [w, h], format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.view = this.texture.createView();
    this.depth = d.createTexture({ label: 'map brightness', size: [w, h], format: 'depth16unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT }).createView();
    // The body of the folded ship: only its distances, so lines behind it can be dimmed.
    this.hullDepth = d.createTexture({ label: 'map hull', size: [w, h], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }).createView();
    const body = plainShip();
    this.hull = { n: body.count, vb: d.createBuffer({ label: 'map hull', size: body.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }) };
    gpu.queue.writeBuffer(this.hull.vb, 0, body.vertices);
    this.lineBuf = d.createBuffer({ label: 'map lines', size: this.L.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.viewBuf = d.createBuffer({ label: 'map view', size: this.u.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.chart = buildChart(world);
    this.folder = new Folder(this.chart);
    this.camera = new MapCamera(world, this.chart);
    this.hot = new Float32Array(this.chart.tubes.length);
    this.lock = Float32Array.from(this.chart.tubes, (q) => lockOf(Math.max(this.chart.round[q.a * 3 + 2], this.chart.round[q.b * 3 + 2])));

    const { ship } = this.chart;
    this.fromShip = inverse(placed(ship.at, ship.basis, ship.scale));
    // The way out never folds: its corners are fixed.
    const esc = world.escape;
    this.escBox = new Float32Array(esc.length * 24);
    this.escS = new Float32Array(esc.length);
    this.escDoor = new Int8Array(esc.length).fill(-1);
    esc.forEach((id, i) => {
      const s = world.mine.segs[id];
      const f = this.chart.frames[id];
      const put = (o: number, p: V3) => this.escBox.set(add(f.pos, xform(f.basis, p)), o);
      s.entry.forEach((p, c) => put(i * 24 + c * 3, [p[0], p[1], 0]));
      s.exit.forEach((p, c) => put(i * 24 + 12 + c * 3, add(s.exitPos, xform(s.exitBasis, [p[0], p[1], 0]))));
      this.escS[i] = s.s0;
      if (s.access) this.escDoor[i] = s.doorRamp;
    });
    // The reactor chamber, for bars 96 to 103: every other panel seam is plenty at this size.
    const seams: number[] = [];
    for (const c of cells) {
      const ix = c.id % 8, iy = Math.floor(c.id / 8) % 8;
      if (iy % 2 === 0) seams.push(...wallPoint(c.id, 0, 0), ...wallPoint(c.id, 1, 0));
      if (ix % 2 === 0) seams.push(...wallPoint(c.id, 0, 0), ...wallPoint(c.id, 0, 1));
    }
    this.shell = Float32Array.from(seams);
  }

  static async create(gpu: Gpu, world: MineWorld, w: number, h: number): Promise<MapDisplay> {
    const self = new MapDisplay(gpu, world, w, h);
    const d = gpu.device;
    const module = await shader(gpu, 'automap_lines');
    const layout = d.createBindGroupLayout({
      label: 'map lines',
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
      ],
    });
    self.group = d.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: self.viewBuf } }, { binding: 1, resource: { buffer: self.lineBuf } }, { binding: 2, resource: self.hullDepth }] });
    // The hull pass writes the texture the lines read, so its layout leaves that out.
    const bare = d.createBindGroupLayout({ label: 'map hull', entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }] });
    self.hullGroup = d.createBindGroup({ layout: bare, entries: [{ binding: 0, resource: { buffer: self.viewBuf } }] });
    self.hullPipe = await d.createRenderPipelineAsync({
      label: 'map hull', layout: d.createPipelineLayout({ bindGroupLayouts: [bare] }),
      vertex: { module, entryPoint: 'vsHull', buffers: [VERTEX_LAYOUT] },
      primitive: { cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthCompare: 'greater', depthWriteEnabled: true },
    });
    self.pipe = await d.createRenderPipelineAsync({
      label: 'map lines',
      layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
      primitive: { topology: 'triangle-strip' },
      depthStencil: { format: 'depth16unorm', depthCompare: 'greater', depthWriteEnabled: true },
    });
    return self;
  }

  /**
   * Draw the display for song time t. `s` is this frame's state, `cockpit` where the glass is.
   * `inner` is true once the picture fills the frame.
   */
  render(enc: GPUCommandEncoder, t: number, s: FrameState, cockpit: CockpitView, inner: boolean): void {
    const bar = t / BAR;
    this.count = 0;
    this.toView = this.hole = null;
    let shot: Shot | null = null;
    let power = 1;
    let texels = 1; // display pixels per screen pixel
    let spot: { x: number; y: number } | null = null;
    let body: Mat | null = null; // the ship's hull hides lines by this share
    let dimmed = 0;
    if (!inner && (bar < AT.lean + 3 || (bar >= 96 && bar < 105.5) || bar >= 151)) {
      // The arena seats its cockpit only when it draws, so work out the same seat from the ship.
      const seated = bar < 96 || bar >= 151.9;
      const g = this.onScreen(s, seated ? cockpit : { ...cockpit, pos: add(s.shipPos, xform(s.shipBasis, SHIP.eye)), basis: s.shipBasis });
      texels = clamp(this.w / Math.max(1, g.width), 1, 12);
      spot = g;
    }
    if (bar < 0.001 + AT.wake || bar >= 176) {
      if (spot) this.pixel(spot, 1, RAMP.PHOSPHOR);
    } else if (bar < AT.through) {
      power = bar < AT.lean ? cockpit.power : 1;
      const folding = bar >= AT.fold0;
      this.folder.update(bar);
      shot = folding ? this.camera.folding(bar, this.folder.middle) : this.camera.shot(bar, s);
      this.cam = shot.pos;
      if (folding) {
        const [ship] = levels(bar, this.camera.aboard(shot), 1);
        this.toView = compose(ship.m, this.fromShip);
        body = ship.m;
        dimmed = 0.7 * smooth(AT.fold0 + 0.7, AT.fold1 + 0.1, bar);
        this.hole = ship.own;
      }
      this.mineLines(t, bar);
      if (bar < AT.fold0 + 0.12) {
        const ship = this.camera.ship(bar, s);
        const k = smooth(AT.wake + 0.15, AT.wake + 0.8, bar);
        this.marker(ship.pos, ship.basis, shot, k, 1 - smooth(AT.fold0, AT.fold0 + 0.12, bar));
        if (k < 0.6 && spot) this.pixel(spot, 1, RAMP.PHOSPHOR);
      }
    } else if (bar < 96) {
      // Inside the ships there is no map any more. NestLayer draws them.
    } else if (bar < 106) {
      power = smooth(96.1, 96.9, bar);
      shot = this.reactorLines(bar, s);
    } else if (bar >= 151) {
      shot = this.escapeLines(t, bar, s);
    }

    const { u, w, h, toView } = this;
    if (shot && toView) {
      // The lines are in view space already.
      const k = UNIT / reach(bar, 0) / this.chart.ship.scale;
      shot = { pos: [0, 0, 0], basis: IDENT, fovX: shot.fovX, near: shot.near * k, far: shot.far * k, dim: shot.dim };
    }
    if (shot) writeView(u, shot, w, h);
    else u.fill(0, 0, 16);
    u[16] = w;
    u[17] = h;
    u[18] = LINE_PX * texels;
    u[19] = power / GLASS_GAIN;
    u[20] = shot?.near ?? 0;
    u[21] = shot?.far ?? 1;
    u[22] = shot?.dim ?? 1;
    u[23] = toView ? 0.02 : 0.6;
    if (body) u.set(body, 24);
    u[36] = dimmed;
    this.gpu.queue.writeBuffer(this.viewBuf, 0, u);
    if (this.count) this.gpu.queue.writeBuffer(this.lineBuf, 0, this.L, 0, this.count * LINE_FLOATS);
    if (dimmed > 0) {
      const hull = enc.beginRenderPass({
        label: 'map hull', colorAttachments: [],
        depthStencilAttachment: { view: this.hullDepth, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },
      });
      hull.setPipeline(this.hullPipe);
      hull.setBindGroup(0, this.hullGroup);
      hull.setVertexBuffer(0, this.hull.vb);
      hull.draw(this.hull.n);
      hull.end();
    }
    const pass = enc.beginRenderPass({
      label: 'map display',
      colorAttachments: [{ view: this.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, RAMP.PHOSPHOR / 15, 0, 1] }],
      depthStencilAttachment: { view: this.depth, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    if (this.count) {
      pass.setPipeline(this.pipe);
      pass.setBindGroup(0, this.group);
      pass.draw(4, this.count);
    }
    pass.end();
  }

  /** How wide the glass is on screen, and which display texel the screen pixel over its middle shows. */
  private onScreen(s: FrameState, cv: CockpitView): { width: number; x: number; y: number } {
    const G = COCKPIT_GLASS;
    const W = this.w, H = this.h;
    const tanX = Math.tan(s.cam.fovX / 2), tanY = (tanX * H) / W;
    const toCam = (p: V3): V3 => {
      const q = add(cv.pos, xform(cv.basis, p));
      return xformInv(s.cam.basis, [q[0] - s.cam.pos[0], q[1] - s.cam.pos[1], q[2] - s.cam.pos[2]]);
    };
    const px = (v: V3): [number, number] => [(v[0] / v[2] / tanX + 1) * 0.5 * W, (1 - v[1] / v[2] / tanY) * 0.5 * H];
    const c = toCam(G.center);
    const right = toCam(add(G.center, mul(G.basis.r, G.halfW)));
    const up = toCam(add(G.center, mul(G.basis.u, G.halfH)));
    if (c[2] < 0.02 || right[2] < 0.02) return { width: W, x: W / 2, y: H / 2 };
    const a = px(c), b = px(right);
    const width = 2 * Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Cast a ray through the middle of that pixel onto the glass.
    const sx = ((Math.floor(a[0]) + 0.5) / W) * 2 - 1, sy = 1 - ((Math.floor(a[1]) + 0.5) / H) * 2;
    const d: V3 = [sx * tanX, sy * tanY, 1];
    const r: V3 = [right[0] - c[0], right[1] - c[1], right[2] - c[2]];
    const v: V3 = [up[0] - c[0], up[1] - c[1], up[2] - c[2]];
    const n: V3 = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
    const k = (c[0] * n[0] + c[1] * n[1] + c[2] * n[2]) / (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]);
    const q: V3 = [d[0] * k - c[0], d[1] * k - c[1], d[2] * k - c[2]];
    const uu = (q[0] * r[0] + q[1] * r[1] + q[2] * r[2]) / (r[0] ** 2 + r[1] ** 2 + r[2] ** 2);
    const vv = (q[0] * v[0] + q[1] * v[1] + q[2] * v[2]) / (v[0] ** 2 + v[1] ** 2 + v[2] ** 2);
    return { width, x: (uu * 0.5 + 0.5) * W, y: (0.5 - vv * 0.5) * H };
  }

  /** One screen pixel. The block is smaller than the gap between two samples, so only one can hit it. */
  private pixel(at: { x: number; y: number }, lum: number, ramp: number): void {
    const o = this.next();
    if (o < 0) return;
    const L = this.L;
    L[o] = Math.floor(at.x) + 0.5; L[o + 1] = Math.floor(at.y) + 0.5; L[o + 2] = 0; L[o + 3] = lum * GLASS_GAIN;
    L[o + 4] = 1.5; L[o + 5] = 1.5; L[o + 6] = 0; L[o + 7] = 0;
    L[o + 8] = ramp; L[o + 9] = 1; L[o + 10] = 1; L[o + 11] = 0;
  }

  private next(): number {
    return this.count < MAX_LINES ? this.count++ * LINE_FLOATS : -1;
  }
  private line(ax: number, ay: number, az: number, la: number, bx: number, by: number, bz: number, lb: number, ramp: number, wide: number, glow: number): void {
    if (la < 0.004 && lb < 0.004) return;
    const m = this.toView;
    if (m) {
      const x0 = m[0] * ax + m[1] * ay + m[2] * az + m[3], y0 = m[4] * ax + m[5] * ay + m[6] * az + m[7], z0 = m[8] * ax + m[9] * ay + m[10] * az + m[11];
      const x1 = m[0] * bx + m[1] * by + m[2] * bz + m[3], y1 = m[4] * bx + m[5] * by + m[6] * bz + m[7], z1 = m[8] * bx + m[9] * by + m[10] * bz + m[11];
      const w = this.hole;
      if (w) {
        // Which part of the line lies behind the glass?
        let t0 = 0, t1 = 1;
        for (let i = 0; i < 20 && t0 < t1; i += 4) {
          const a = w[i] * x0 + w[i + 1] * y0 + w[i + 2] * z0 + w[i + 3], b = w[i] * x1 + w[i + 1] * y1 + w[i + 2] * z1 + w[i + 3];
          if (a < 0 && b < 0) t1 = -1;
          else if (a < 0) t0 = Math.max(t0, a / (a - b));
          else if (b < 0) t1 = Math.min(t1, a / (a - b));
        }
        if (t0 < t1) {
          if (t0 > 0) this.store(x0, y0, z0, la, mix(x0, x1, t0), mix(y0, y1, t0), mix(z0, z1, t0), mix(la, lb, t0), ramp, wide, glow);
          if (t1 < 1) this.store(mix(x0, x1, t1), mix(y0, y1, t1), mix(z0, z1, t1), mix(la, lb, t1), x1, y1, z1, lb, ramp, wide, glow);
          return;
        }
      }
      this.store(x0, y0, z0, la, x1, y1, z1, lb, ramp, wide, glow);
    } else this.store(ax, ay, az, la, bx, by, bz, lb, ramp, wide, glow);
  }
  private store(ax: number, ay: number, az: number, la: number, bx: number, by: number, bz: number, lb: number, ramp: number, wide: number, glow: number): void {
    const o = this.next();
    if (o < 0) return;
    const L = this.L;
    L[o] = ax; L[o + 1] = ay; L[o + 2] = az; L[o + 3] = la;
    L[o + 4] = bx; L[o + 5] = by; L[o + 6] = bz; L[o + 7] = lb;
    L[o + 8] = ramp; L[o + 9] = wide; L[o + 10] = 0; L[o + 11] = glow;
  }

  private vis = [0, 0, 0, 0];
  /** The edges of one segment. Edges at the back of the box are dim, which reads as solid. */
  private edges(C: Float32Array, a: number, b: number, o: Box): void {
    const { vis, cam } = this;
    let mx = 0, my = 0, mz = 0;
    for (let c = 0; c < 4; c++) {
      mx += C[a + c * 3] + C[b + c * 3];
      my += C[a + c * 3 + 1] + C[b + c * 3 + 1];
      mz += C[a + c * 3 + 2] + C[b + c * 3 + 2];
    }
    mx /= 8; my /= 8; mz /= 8;
    for (let w = 0; w < 4; w++) {
      const p = w * 3, q = ((w + 1) & 3) * 3;
      const x = (C[a + p] + C[a + q] + C[b + p] + C[b + q]) / 4, y = (C[a + p + 1] + C[a + q + 1] + C[b + p + 1] + C[b + q + 1]) / 4;
      const z = (C[a + p + 2] + C[a + q + 2] + C[b + p + 2] + C[b + q + 2]) / 4;
      const nx = x - mx, ny = y - my, nz = z - mz;
      const vx = cam[0] - x, vy = cam[1] - y, vz = cam[2] - z;
      const d = (nx * vx + ny * vy + nz * vz) / (Math.hypot(nx, ny, nz) * Math.hypot(vx, vy, vz) + 1e-6);
      vis[w] = mix(o.hidden, 1, smooth(-0.04, 0.2, d));
    }
    const g = o.grow;
    for (let c = 0; c < 4; c++) {
      const k = c * 3;
      const l = o.lum * Math.max(vis[c], vis[(c + 3) & 3]);
      this.line(C[a + k], C[a + k + 1], C[a + k + 2], l, mix(C[a + k], C[b + k], g), mix(C[a + k + 1], C[b + k + 1], g), mix(C[a + k + 2], C[b + k + 2], g), l, o.ramp, o.wide, o.glow);
    }
    for (let e = 0; e < 2; e++) {
      if (e === 0 && !o.first) continue;
      const at = e ? b : a;
      const lit = e ? smooth(0.8, 1, g) : 1;
      const door = e && o.door >= 0;
      for (let c = 0; c < 4; c++) {
        const p = at + c * 3, q = at + ((c + 1) & 3) * 3;
        const l = door ? Math.max(o.lum, 0.9) * lit * Math.max(0.5, vis[c]) : o.lum * lit * vis[c];
        this.line(C[p], C[p + 1], C[p + 2], l, C[q], C[q + 1], C[q + 2], l, door ? o.door : o.ramp, door ? o.wide * 1.5 : o.wide, o.glow);
      }
    }
  }

  /** The mine on the way in, and the ship it folds into. */
  private mineLines(t: number, bar: number): void {
    const { chart, folder, hot, box } = this;
    // Each blip of the lead lights one segment, further along the route than the last. Ticks and bass get no answer.
    // While the mine folds, the lead slams the hull together. From bar 92 on it blinks the running lights.
    hot.fill(0);
    if (bar >= AT.lean && bar < AT.power) {
      const lane = score.lanes.lead;
      const last = lane.index(t);
      for (let q = 0; q < 12 && last - q >= 0; q++) {
        const e = lane.events[last - q];
        if (e.t < AT.lean * BAR - 1e-6) break;
        const k = ((last - q) * 29 + e.note * 3) % this.world.inbound.length;
        hot[k] = Math.max(hot[k], Math.exp(-(t - e.t) * 4.5));
      }
    }
    const rest = 1 - smooth(FREE, FREE + 0.2, bar) + smooth(91.3, 91.4, bar);
    const S = travelled(bar);
    const all = smooth(AT.lean, AT.inside, bar); // from here on every known corridor is equally present
    const ship = smooth(AT.fold0, AT.fold1, bar);
    const hush = 1 - 0.5 * smooth(91.5, 91.95, bar); // the breath before the power comes on
    const since = (bar - AT.power) * BAR;
    const on = since < 0 ? 0 : 1 - Math.exp(-since * 14);
    const surge = since < 0 ? 0 : Math.exp(-since * 3.2);
    const lit = mix(hush, 1 + 1.1 * surge, on) * (bar > AT.dive ? smooth(0.55, 1.1, reach(bar, 0)) : 1);
    chart.tubes.forEach((tube, i) => {
      let r = clamp((S - tube.seen + 5) / 9);
      if (bar < 6) r = Math.min(r, clamp((bar - AT.wake - 0.1 - tube.seen / 60) / 0.7));
      if (r <= 0) return;
      const kind = chart.runs[tube.run].kind;
      const age = Math.max(0, S - tube.seen);
      const near = mix(0.4 + 0.6 * Math.exp(-age / 45), 0.72, all) * (tube.depth ? mix(0.42, 0.62, all) / (1 + 0.4 * (tube.depth - 1) * (1 - all)) : 1);
      box.ramp = RAMP.PHOSPHOR;
      box.wide = 1;
      box.glow = 0;
      box.hidden = mix(0.2, 0.3, ship);
      box.lum = near;
      if (ship > 0) {
        const part = kind === RUN.HULL ? 0.8 : kind === RUN.ENGINE ? mix(0.5, 1.5, on) : kind === RUN.LAMP ? mix(0.4, 1.4, on) : 0.7;
        box.lum = mix(near, part, ship) * lit;
        if (on > 0 && kind === RUN.ENGINE) box.ramp = RAMP.SODIUM;
        if (on > 0 && kind === RUN.LAMP) { box.ramp = RAMP.WHITE; box.glow = 0.5 * on; }
        box.glow = Math.max(box.glow, 0.5 * surge * on);
        // Side passages slip into the cable and come out again where the hull needs them.
        if (kind !== RUN.HULL && bar < this.lock[i]) box.lum *= 1 - smooth(0.25, 0.8, folder.wound[tube.a]);
        // The doors we flew through are the only colored parts of the hull.
        if (tube.door >= 0) { box.ramp = tube.door; box.lum = Math.max(box.lum, 1.15 * lit * ship); box.wide = 1 + 0.35 * ship; }
      }
      const x = bar >= AT.fold1 ? -1 : (bar - this.lock[i]) * BAR;
      const slam = x < 0 ? 0 : Math.exp(-x * 13) * (1 - smooth(91.33, 91.4, bar));
      const flash = Math.max(hot[i] * rest, slam);
      if (flash > 0.02) {
        box.lum = Math.max(box.lum, 1.7 * flash);
        if (hot[i] * rest > 0.25 || slam > 0.5) box.ramp = RAMP.WHITE;
        box.glow = Math.max(box.glow, 0.5 * flash);
      }
      box.grow = r;
      box.first = tube.first;
      box.door = tube.door;
      this.edges(folder.corner, tube.a * 12, tube.b * 12, box);
    });
  }

  /** Our ship: a small arrow that keeps its size on the display. */
  private marker(pos: V3, basis: Basis, shot: Shot, grow: number, lum: number): void {
    if (grow <= 0 || lum <= 0) return;
    const d = Math.hypot(shot.pos[0] - pos[0], shot.pos[1] - pos[1], shot.pos[2] - pos[2]);
    const k = Math.min(3.4, d * 0.034) * grow;
    const P = (x: number, y: number, z: number): V3 => add(pos, xform(basis, [x * k, y * k, z * k]));
    const nose = P(0, 0, 1.7), l = P(-1.1, -0.2, -1), r = P(1.1, -0.2, -1), top = P(0, 0.7, -0.8);
    for (const [a, b] of [[nose, l], [nose, r], [l, r], [nose, top], [l, top], [r, top]] as const) {
      this.line(a[0], a[1], a[2], 2 * lum, b[0], b[1], b[2], 2 * lum, RAMP.WHITE, 1.15, 0.4 * lum);
    }
  }

  /** The chamber as the map sees it: a globe of wall panels, the reactor, and us. */
  private reactorLines(bar: number, s: FrameState): Shot {
    const a = (bar - 96) * 0.16;
    const shot: Shot = { pos: [0, 0, 0], basis: IDENT, fovX: 1.05, near: 0, far: 1, dim: 0.12 };
    const d = 330;
    const f: V3 = [Math.sin(a) * 0.94, -0.34, Math.cos(a) * 0.94];
    const r: V3 = [Math.cos(a), 0, -Math.sin(a)];
    shot.basis = { r, u: [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]], f };
    shot.pos = mul(f, -d);
    shot.near = d - 97;
    shot.far = d + 110;
    const S = this.shell;
    for (let i = 0; i < S.length; i += 6) this.line(S[i], S[i + 1], S[i + 2], 0.42, S[i + 3], S[i + 4], S[i + 5], 0.42, RAMP.PHOSPHOR, 0.8, 0);
    const pulse = 0.8 + 0.5 * score.lanes.kick.env(s.t, 0.2);
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < 12; i++) {
        const p = (j: number): V3 => {
          const q = (j / 12) * Math.PI * 2;
          const x = Math.cos(q) * 9, y = Math.sin(q) * 9;
          return k === 0 ? [x, y, 0] : k === 1 ? [x, 0, y] : [0, x, y];
        };
        const [A, B] = [p(i), p(i + 1)];
        this.line(A[0], A[1], A[2], pulse * 1.4, B[0], B[1], B[2], pulse * 1.4, RAMP.SODIUM, 1, 0);
      }
    }
    this.marker(s.shipPos, s.shipBasis, { ...shot, pos: add(s.shipPos, [0, 0, -240]) }, 1, 1);
    return shot;
  }

  /** The way out. Lit ahead of us, dark behind. */
  private escapeLines(t: number, bar: number, s: FrameState): Shot {
    const shot = this.camera.escape(Math.max(152, bar));
    this.cam = shot.pos;
    const here = MOUTH + metersToMouth(Math.max(152, bar));
    const { box, escS, escDoor } = this;
    const run = (t * 2.667) % 1;
    for (let i = 0; i < escS.length; i++) {
      const ahead = here - escS[i];
      const behind = clamp(-ahead / 45);
      const wave = Math.max(0, 1 - Math.abs(((ahead / 160 + run) % 1) - 0.5) * 5); // the way to go, running ahead
      box.ramp = ahead > 0 ? RAMP.PHOSPHOR : RAMP.TRIM;
      box.lum = ahead > 0 ? 0.75 + 0.5 * wave : 0.75 * (1 - behind) ** 2 + 0.03;
      box.grow = 1;
      box.wide = 1;
      box.glow = 0;
      box.hidden = 0.3;
      box.first = i === 0;
      box.door = ahead > 0 ? escDoor[i] : -1;
      this.edges(this.escBox, i * 24, i * 24 + 12, box);
    }
    if (bar >= 152) {
      const p = this.camera.place(s.cam.seg, s.shipPos, s.shipBasis);
      this.marker(p.pos, p.basis, { ...shot, pos: add(p.pos, mul(shot.basis.f, -400)) }, 1.6, 1);
    }
    return shot;
  }
}

/** Column-major clip matrix with w = view depth, the same as the renderer's. */
function writeView(out: Float32Array, c: Shot, w: number, h: number): void {
  const tx = Math.tan(c.fovX / 2), ty = (tx * h) / w;
  const p = c.pos;
  const row = (a: V3, k: number, s: number) => {
    out[k] = a[0] * s;
    out[4 + k] = a[1] * s;
    out[8 + k] = a[2] * s;
    out[12 + k] = -(a[0] * p[0] + a[1] * p[1] + a[2] * p[2]) * s;
  };
  row(c.basis.r, 0, 1 / tx);
  row(c.basis.u, 1, 1 / ty);
  out[2] = out[6] = out[10] = 0;
  out[14] = 0.05;
  row(c.basis.f, 3, 1);
}
