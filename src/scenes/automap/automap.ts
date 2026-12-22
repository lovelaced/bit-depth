// Scene 4, bars 88 to 95. The pilot leans into the map display, the mine folds into our own ship, the ship
// powers up, and we dive through its canopy into the map screen in its cockpit. Behind that glass floats the
// same ship again. We fall through six of them, faster and faster, and out into the reactor chamber.
//
// The mine and the ship it folds into are drawn by MapDisplay into the display texture. This scene decides
// which camera looks at that: first the pilot's, through the cockpit glass, then none at all, once the glass
// fills the frame and the texture goes into the G-buffer one to one. NestLayer draws everything further in.
import type { Gpu } from '../../gpu/device.ts';
import { shader } from '../../gpu/shader.ts';
import { IDENT, add, mix, smooth, smoother, sub, xform } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { PALETTES, mixPalettes } from '../../engine/palettes.ts';
import type { Palette } from '../../engine/palettes.ts';
import { RAMP } from '../../engine/ramps.ts';
import { Shared } from '../../engine/shared.ts';
import { DEPTH_FORMAT, GBUFFER_TARGETS } from '../../engine/types.ts';
import type { CameraPose, FrameState, Layer } from '../../engine/types.ts';
import { SHIP } from '../../meshes/ship.ts';
import { score } from '../../score/index.ts';
import { BAR } from '../../timeline.ts';
import type { Arena } from '../arena/arena.ts';
import { camera as arenaCamera, shipPose, worldBar } from '../arena/choreo.ts';
import type { Ctx, Scene } from '../context.ts';
import { leanToGlass } from '../lean.ts';
import { GLASS_GAIN } from './display.ts';
import type { MapDisplay } from './display.ts';
import { HITS, NEST_FOV, PASS, SHIPS, UNIT, chamberPose, heroFov, levels, viewFrom } from './nest.ts';
import type { Pose } from './nest.ts';
import { NestLayer, lookOf } from './nestlayer.ts';
import { AT } from './view.ts';

export interface AutomapDeps {
  map: MapDisplay;
  /** The scene we lean out of. Asked for its state up to bar 89.25. */
  outer: Scene;
  /** The scene we arrive in. */
  arena: Arena;
}

/** For tests: draw the last outer frame or the first inner one whatever the time. */
export const automapDebug: { force: 'outer' | 'inner' | null } = { force: null };

/** True while the map fills the frame. */
export const mapInside = (bar: number): boolean =>
  automapDebug.force ? automapDebug.force === 'inner' : bar >= AT.inside && bar < AT.land;

/** The pilot's eye in the reactor scene. */
function arenaSeat(bar: number): Pose & { fovX: number } {
  const c = arenaCamera(bar);
  return { pos: add(c.pos, xform(shipPose(worldBar(bar)).basis, SHIP.eye)), basis: c.basis, fovX: (c.fov * Math.PI) / 180 };
}

/** Turn a palette inside out: every ramp runs from light to dark. Black becomes the lightest shade of `field`. */
function negative(p: Palette, field: number): void {
  const src = p.slice();
  for (let r = 0; r < 16; r++) {
    for (let i = 0; i < 16; i++) {
      const from = (i === 0 ? field : r) * 16 + 15 - i;
      for (let c = 0; c < 3; c++) p[(r * 16 + i) * 3 + c] = src[from * 3 + c];
    }
  }
}
/** Light up the darkness: the low shades take the color of `field`, the bright ones stay. */
function flood(p: Palette, field: number, k: number): void {
  if (k < 0.004) return;
  const tone = [0, 1, 2].map((c) => p[(field * 16 + 6) * 3 + c]);
  for (let r = 0; r < 16; r++) {
    for (let i = 0; i < 9; i++) {
      const a = k * (1 - i / 9);
      for (let c = 0; c < 3; c++) p[(r * 16 + i) * 3 + c] = mix(p[(r * 16 + i) * 3 + c], tone[c], a);
    }
  }
}

export async function createAutomap(ctx: Ctx, deps: AutomapDeps): Promise<Scene> {
  const { gpu } = ctx;
  const { map, outer, arena } = deps;
  const under = await BlitLayer.create(gpu, map.view);
  const over = await BlitLayer.create(gpu, map.view, true);
  const nest = await NestLayer.create(gpu);
  const flat: Layer[] = [under];
  const folded: Layer[] = [under, nest, over];
  let landing: Layer[] | null = null;
  let landed: Layer[] = [];
  const palette = PALETTES.reactor;

  const lean = (bar: number, seat: CameraPose, at: { pos: V3; basis: Basis }): CameraPose =>
    leanToGlass(seat, at, smoother(AT.lean + 0.05, AT.inside, bar));

  /** Post settings while only the map is on screen. The lean ends on exactly these. */
  const innerPost = (s: FrameState): void => {
    const p = s.post;
    p.exposure = 1.3;
    p.gamma = 1.7;
    p.bloom = 0.42;
    p.bloomThreshold = 4;
    p.dither = 1;
    p.shades = 16;
    p.persist = p.mosh = p.melt = 0;
    p.line = 0;
  };

  /**
   * The hits: the power coming on, then each screen as we break through it. The palette turns inside out for
   * a few frames. Then the darkness glows in the color of the ship we have reached, and drains back to black.
   */
  const hits = (s: FrameState, bar: number): void => {
    let hit = -1;
    let at: number = AT.power;
    HITS.forEach((b, i) => { if (bar >= b - 1e-6) { hit = i; at = b; } });
    const x = (bar - at) * BAR;
    if (x < 0) return;
    const field = hit < 0 ? RAMP.PHOSPHOR : hit + 1 < SHIPS ? lookOf(hit + 1).ramp : RAMP.PHOSPHOR;
    const hold = (hit < 0 ? 2 : 3) / 60;
    if (x < hold - 0.002) {
      negative(s.palette.a, field);
      s.post.bloom = 0;
    } else flood(s.palette.a, field, Math.exp(-(x - hold) * (hit < 0 ? 9 : 8 + 2.4 * hit)));
  };

  /** State of the running lights: they answer the lead, one flash for each blip. */
  const blink = (t: number): number => {
    const lane = score.lanes.lead;
    const e = lane.events[lane.index(t)];
    const x = (t / BAR - AT.power) * BAR;
    if (x < 0) return 0;
    return 0.25 + Math.max(Math.exp(-x * 4), e && e.t >= AT.power * BAR - 1e-6 ? Math.exp(-(t - e.t) * 7) : 0);
  };

  return {
    layers(t) {
      const bar = t / BAR;
      if (!mapInside(bar)) return outer.layers(t);
      if (bar < AT.arena) return bar < AT.fold1 ? flat : folded;
      // The cockpit comes back from behind us: we catch up with our own ship.
      if (!landing) {
        landed = arena.layers(t).map((l): Layer => ({
          prepare(enc, f) {
            l.prepare?.(enc, f);
            const v = ctx.cockpit.view;
            const gap = 1.1 * (1 - smoother(AT.arena + 0.1, AT.land, f.bar));
            ctx.cockpit.visible = f.bar > AT.arena + 0.12;
            // Our eye is not in the ship yet. Keep the cockpit just behind us instead.
            v.pos = sub(f.cam.pos, [v.basis.f[0] * gap, v.basis.f[1] * gap, v.basis.f[2] * gap]);
            ctx.cockpit.prepare();
          },
          draw: (pass, f) => l.draw?.(pass, f),
          ...(l.volume ? { volume: (pass: GPURenderPassEncoder, f: FrameState) => l.volume!(pass, f) } : {}),
        }));
        // Blank panels cover the chamber wall at first and drop out one by one.
        landing = [...landed, nest];
      }
      return bar < AT.arena + 0.5 ? landing : landed;
    },
    state(t, s) {
      const bar = t / BAR;
      ctx.cockpit.visible = true;
      if (!mapInside(bar)) {
        const f = outer.state(t, s);
        const at = ctx.cockpit.view;
        const was = f.prevCam;
        f.cam = lean(bar, f.cam, at);
        f.prevCam = lean(bar - 1 / 90, was, at);
        const k = smooth(AT.lean + 0.2, AT.inside - 0.05, bar);
        const p = f.post;
        const keep = { exposure: p.exposure, gamma: p.gamma, bloom: p.bloom, th: p.bloomThreshold, persist: p.persist, mosh: p.mosh, melt: p.melt };
        innerPost(f);
        p.exposure = mix(keep.exposure, p.exposure, k);
        p.gamma = mix(keep.gamma, p.gamma, k);
        p.bloom = mix(keep.bloom, p.bloom, k);
        p.bloomThreshold = mix(keep.th, p.bloomThreshold, k);
        p.persist = keep.persist * (1 - k);
        p.mosh = keep.mosh * (1 - k);
        p.melt = keep.melt * (1 - k);
        if (k > 0) mixPalettes(f.palette.a, f.palette.a.slice(), palette, k);
        return f;
      }
      nest.clear();
      if (bar >= AT.arena) {
        const f = arena.state(t, s);
        const cam = (b: number): CameraPose => {
          const seat = arenaSeat(b);
          return { ...chamberPose(b, seat), fovX: seat.fovX, seg: 0 };
        };
        f.cam = cam(bar);
        f.prevCam = cam(bar - 1 / 90);
        nest.addChamber(viewFrom(f.cam, 1), [], smooth(AT.arena + 0.04, AT.arena + 0.48, bar));
        hits(f, bar);
        return f;
      }
      // Everything is drawn in view space, so the renderer's own camera stays put.
      s.cam = { pos: [0, 0, 0], basis: IDENT, fovX: bar < AT.fold1 ? NEST_FOV : heroFov(bar), seg: 0 };
      s.prevCam = s.cam;
      s.fog = 0;
      s.ambient = 0;
      s.lights = [];
      s.palette.a.set(palette);
      innerPost(s);
      under.glow = over.glow = smooth(AT.inside + 0.02, AT.inside + 0.5, bar);
      if (bar >= AT.fold1) {
        const pose = bar < AT.through ? map.camera.aboard(map.camera.folding(bar)) : null;
        const x = (bar - AT.power) * BAR;
        const power = x < 0 ? 0 : 1 - Math.exp(-x * 9) * Math.cos(x * 16);
        const ships = levels(bar, pose, 3);
        for (const l of ships) nest.addShip(l, t, power, blink(t), l.k === 0 ? smooth(AT.power - 0.02, AT.power + 0.35, bar) : 1);
        const last = ships[ships.length - 1];
        if (last && last.k === SHIPS - 1 && last.own) {
          const c = chamberPose(bar, arenaSeat(bar));
          nest.addChamber(viewFrom(c, UNIT / c.far), [...last.through, last.own].slice(-2), 0);
        }
        // The chamber's outlines come from its solid walls, the way the reactor scene draws them.
        const p = s.post;
        p.line = smooth(PASS[SHIPS - 2] - 0.06, PASS[SHIPS - 2] + 0.02, bar);
        p.lineOnly = 0;
        p.lineRamp = RAMP.PHOSPHOR;
        p.lineLum = 1.5;
        hits(s, bar);
      }
      s.palette.b.set(s.palette.a);
      return s;
    },
  };
}

/** Copies the display texture into the G-buffer. */
class BlitLayer implements Layer {
  glow = 0;
  private over: boolean;
  private gpu: Gpu;
  private ub: GPUBuffer;
  private u = new Float32Array(4);
  private group!: GPUBindGroup;
  private pipe!: GPURenderPipeline;
  private constructor(gpu: Gpu, over: boolean) {
    this.gpu = gpu;
    this.over = over;
    this.ub = gpu.device.createBuffer({ label: 'map blit', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }
  /** `over`: draw only the lines, on top of whatever is there. */
  static async create(gpu: Gpu, map: GPUTextureView, over = false): Promise<BlitLayer> {
    const self = new BlitLayer(gpu, over);
    const d = gpu.device;
    const module = await shader(gpu, 'automap_blit');
    const layout = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      ],
    });
    self.group = d.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: self.ub } }, { binding: 1, resource: map }] });
    self.pipe = await d.createRenderPipelineAsync({
      label: 'map blit', layout: d.createPipelineLayout({ bindGroupLayouts: [Shared.layout(gpu), layout] }),
      vertex: { module }, fragment: { module, targets: GBUFFER_TARGETS },
      depthStencil: { format: DEPTH_FORMAT, depthCompare: 'always', depthWriteEnabled: false },
    });
    return self;
  }
  prepare(): void {
    this.u.set([GLASS_GAIN, this.glow, 1, this.over ? 1 : 0]);
    this.gpu.queue.writeBuffer(this.ub, 0, this.u);
  }
  draw(pass: GPURenderPassEncoder): void {
    pass.setPipeline(this.pipe);
    pass.setBindGroup(1, this.group);
    pass.draw(3);
  }
}

