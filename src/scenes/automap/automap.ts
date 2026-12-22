// Scene 4, bars 88 to 95. The pilot leans into the map display, the mine unfolds into a sleeping face,
// the face wakes, and we fall through its left pupil into the reactor chamber.
//
// The map itself is drawn by MapDisplay into the display texture, in every bar. This scene decides which
// camera looks at it: first the pilot's, through the cockpit glass, then none at all, once the glass
// fills the frame and the texture goes into the G-buffer one to one.
import type { Gpu } from '../../gpu/device.ts';
import { shader } from '../../gpu/shader.ts';
import { add, invB, mix, mulB, smooth, smoother, sub, xform } from '../../engine/math.ts';
import type { Basis, V3 } from '../../engine/math.ts';
import { PALETTES, mixPalettes } from '../../engine/palettes.ts';
import { RAMP } from '../../engine/ramps.ts';
import { Shared } from '../../engine/shared.ts';
import { DEPTH_FORMAT, GBUFFER_TARGETS } from '../../engine/types.ts';
import type { CameraPose, FrameState, Layer } from '../../engine/types.ts';
import { COCKPIT_GLASS, glassFillPose } from '../../meshes/cockpit.ts';
import { BAR } from '../../timeline.ts';
import type { Arena } from '../arena/arena.ts';
import { slerpB } from '../arena/tracks.ts';
import type { Ctx, Scene } from '../context.ts';
import { GLASS_GAIN } from './display.ts';
import type { MapDisplay } from './display.ts';
import { ShellLayer } from './shell.ts';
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

export async function createAutomap(ctx: Ctx, deps: AutomapDeps): Promise<Scene> {
  const { gpu } = ctx;
  const { map, outer, arena } = deps;
  const blit = await BlitLayer.create(gpu, map.view);
  const shell = await ShellLayer.create(gpu, ctx.world);
  const inside: Layer[] = [blit];
  const falling: Layer[] = [shell, blit];
  let landing: Layer[] | null = null;
  let landed: Layer[] = [];
  const palette = PALETTES.reactor;

  /** Where the pilot's head is, in the cockpit's own space, k = 0 upright, 1 nose to the glass. */
  const lean = (bar: number, seat: CameraPose, at: { pos: V3; basis: Basis }): CameraPose => {
    const k = smoother(AT.lean + 0.05, AT.inside, bar);
    const back = invB(at.basis);
    const p0 = xform(back, sub(seat.pos, at.pos));
    const b0 = mulB(back, seat.basis);
    const fill = glassFillPose(seat.fovX);
    const G = COCKPIT_GLASS.center;
    // Close in evenly: the glass grows by the same factor in equal steps of k.
    const o0 = sub(p0, G), o1 = sub(fill.pos, G);
    const l0 = Math.hypot(...o0), l1 = Math.hypot(...o1);
    const L = Math.exp(mix(Math.log(l0), Math.log(l1), k));
    const dir: V3 = [mix(o0[0] / l0, o1[0] / l1, k), mix(o0[1] / l0, o1[1] / l1, k), mix(o0[2] / l0, o1[2] / l1, k)];
    const dl = Math.hypot(...dir);
    const pos: V3 = k >= 1 ? fill.pos : [G[0] + (dir[0] / dl) * L, G[1] + (dir[1] / dl) * L, G[2] + (dir[2] / dl) * L];
    const basis = slerpB(b0, fill.basis, smoother(0, 0.75, k));
    return { pos: add(at.pos, xform(at.basis, pos)), basis: mulB(at.basis, basis), fovX: seat.fovX, seg: seat.seg };
  };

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

  return {
    layers(t) {
      const bar = t / BAR;
      if (!mapInside(bar)) return outer.layers(t);
      if (bar >= AT.arena) {
        // The cockpit comes back from behind us: we catch up with our own ship.
        if (!landing) {
          landed = arena.layers(t).map((l): Layer => ({
            prepare(enc, f) {
              l.prepare?.(enc, f);
              const v = ctx.cockpit.view;
              const gap = 1.1 * (1 - smoother(AT.arena, AT.land, f.bar));
              ctx.cockpit.visible = f.bar > AT.arena + 0.05;
              // Our eye is not in the ship yet. Keep the cockpit just behind us instead.
              v.pos = sub(f.cam.pos, [v.basis.f[0] * gap, v.basis.f[1] * gap, v.basis.f[2] * gap]);
              ctx.cockpit.prepare();
            },
            draw: (pass, f) => l.draw?.(pass, f),
            ...(l.volume ? { volume: (pass: GPURenderPassEncoder, f: FrameState) => l.volume!(pass, f) } : {}),
          }));
          // Blank panels cover the chamber wall at first and drop out one by one.
          landing = [...landed, shell];
        }
        return bar < AT.arena + 0.5 ? landing : landed;
      }
      return bar >= AT.pupil - 0.08 ? falling : inside;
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
      const cam = (b: number): CameraPose => {
        const v = map.camera.shot(b, null, s.calm);
        return { pos: v.pos, basis: v.basis, fovX: v.fovX, seg: 0 };
      };
      if (bar >= AT.arena) {
        const f = arena.state(t, s);
        f.cam = cam(bar);
        f.prevCam = cam(bar - 1 / 90);
        shell.front = -1e4;
        shell.open = smooth(AT.arena, AT.arena + 0.45, bar);
        return f;
      }
      s.cam = cam(bar);
      s.prevCam = cam(bar - 1 / 90);
      s.fog = 0;
      s.ambient = 0;
      s.lights = [];
      s.palette.a.set(palette);
      s.palette.b.set(palette);
      innerPost(s);
      const p = s.post;
      blit.glow = smooth(AT.inside + 0.02, AT.inside + 0.5, bar);
      blit.fade = 1 - smooth(AT.pupil - 0.02, AT.pupil + 0.1, bar);
      blit.over = bar >= AT.pupil - 0.08;
      if (blit.over) {
        // From here outlines come from solid geometry, the way the reactor scene draws them.
        p.line = smooth(AT.pupil - 0.06, AT.pupil + 0.04, bar);
        p.lineOnly = 0;
        p.lineRamp = RAMP.PHOSPHOR;
        p.lineLum = mix(0.75, 1.5, smooth(AT.pupil, AT.arena, bar));
        p.exposure = mix(1.3, 1.35, smooth(AT.pupil, AT.arena, bar));
        p.bloom = mix(0.42, 0.55, smooth(AT.pupil, AT.arena, bar));
        p.bloomThreshold = mix(4, 1.1, smooth(AT.pupil, AT.arena, bar));
        // Steel fills the frame of lines, from beside us toward the far end.
        shell.front = s.cam.pos[2] + mix(-5, 170, smooth(AT.pupil + 0.05, AT.arena - 0.08, bar));
        shell.light = smooth(AT.pupil + 0.06, AT.pupil + 0.36, bar);
        shell.open = 0;
      }
      return s;
    },
  };
}

/** Copies the display texture into the G-buffer. */
class BlitLayer implements Layer {
  glow = 0;
  fade = 1;
  over = false;
  private gpu: Gpu;
  private ub: GPUBuffer;
  private u = new Float32Array(4);
  private group!: GPUBindGroup;
  private pipe!: GPURenderPipeline;
  private constructor(gpu: Gpu) {
    this.gpu = gpu;
    this.ub = gpu.device.createBuffer({ label: 'map blit', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }
  static async create(gpu: Gpu, map: GPUTextureView): Promise<BlitLayer> {
    const self = new BlitLayer(gpu);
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
    this.u.set([GLASS_GAIN, this.glow, this.fade, this.over ? 1 : 0]);
    this.gpu.queue.writeBuffer(this.ub, 0, this.u);
  }
  draw(pass: GPURenderPassEncoder): void {
    pass.setPipeline(this.pipe);
    pass.setBindGroup(1, this.group);
    pass.draw(3);
  }
}

