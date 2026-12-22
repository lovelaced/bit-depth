// The start screen is the opening shot itself with the power off. We hover at the mouth of the mine while the
// demo builds. Eight letters, eight bits: they count from 0 to 255 in binary as it loads, and the bulbs around
// them fill up. The ship's lamp follows the pointer. A click throws the main switch, and the last bar of the
// song carries us into bar 0 without a cut.
import type { Demo } from '../demo.ts';
import { add, clamp, dot, mix, smooth, sub, xform } from '../engine/math.ts';
import type { Basis, V3 } from '../engine/math.ts';
import { PALETTES, paletteToSrgb } from '../engine/palettes.ts';
import { RAMP } from '../engine/ramps.ts';
import { baseState } from '../engine/state.ts';
import type { FrameState } from '../engine/types.ts';
import { COCKPIT_GLASS } from '../meshes/cockpit_model.ts';
import type { Ctx, Prelude } from '../scenes/context.ts';
import { sit } from '../scenes/seat.ts';
import { BAR, BEAT, DURATION } from '../timeline.ts';
import { SIGN_ATLAS_SIZE, buildSignAtlas, defaultSigns } from '../world/lettering.ts';
import { FILESIZE_AT } from '../world/filesize.ts';
import { YARD_LEN, buildMine } from '../world/route.ts';
import { LINE, drawPixelText, textWidth, wrap } from './pixeltext.ts';

/** The last bar of the song plays before bar 0. */
export const LEAD = BAR;
const HOVER_FROM = -3; // seconds: where in the opening the ship idles
const FOV = (80 * Math.PI) / 180;
const TEXEL = 0.0625;
const SIGN_AT: readonly [number, number] = [0, 7.2];

interface View { pos: V3; basis: Basis; glass: { pos: V3; basis: Basis } }
interface Box { x: number; y: number; w: number; h: number }

const srgb = new Float32Array(1024);
paletteToSrgb(PALETTES.mine, srgb, 0);
const rgb = (ramp: number, shade: number): [number, number, number] => {
  const o = (ramp * 16 + Math.round(clamp(shade, 0, 15))) * 4;
  return [srgb[o] * 255, srgb[o + 1] * 255, srgb[o + 2] * 255];
};
const css = (ramp: number, shade: number): string => `rgb(${rgb(ramp, shade).map(Math.round).join(' ')})`;
const LETTERS = [RAMP.VEIN_A, RAMP.SODIUM, RAMP.ACID, RAMP.VEIN_B, RAMP.VEIN_C, RAMP.COLD, RAMP.HULL, RAMP.WHITE];

export class StartScreen {
  private ink: HTMLCanvasElement;
  private c: CanvasRenderingContext2D;
  private picture: HTMLElement;
  private button: HTMLButtonElement;
  private status: HTMLElement;
  private gridW: number;
  private gridH: number;
  private outW: number;
  private outH: number;
  private about: string;
  private warning: string;
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private touch = matchMedia('(hover: none)').matches;

  private demo?: Demo;
  private draw?: (t: number) => void;
  private sat: Ctx; // just enough of the world to know where the seat is
  private signs = buildSignAtlas(defaultSigns());
  private message = '';
  private failed = false;
  private goal = 0;
  private shown = 0;
  private count = 0;
  private countedAt = 0;
  private readyAt = Infinity;
  private liveAt = Infinity;
  private aim: [number, number] = [FILESIZE_AT[0], FILESIZE_AT[1]];
  private target: [number, number] = [FILESIZE_AT[0], FILESIZE_AT[1]];
  private last = performance.now() / 1000;
  private launched?: { pose: number; speed: number; prelude: Prelude };
  private running = true;
  private closed = false;
  private now = 0;
  /** Text goes on the map glass, or below the picture when the picture is too small to read. */
  private onGlass = true;
  private press: Box = { x: 0, y: 0, w: 1, h: 1 };

  constructor(picture: HTMLCanvasElement, grid: { w: number; h: number }, out: { w: number; h: number }) {
    const $ = (id: string): HTMLElement => document.getElementById(id)!;
    this.picture = picture;
    this.ink = $('ink') as HTMLCanvasElement;
    this.c = this.ink.getContext('2d')!;
    this.button = $('start') as HTMLButtonElement;
    this.status = $('status');
    this.about = $('about').textContent!.trim();
    this.warning = $('warning').textContent!.trim();
    if (this.touch) this.button.textContent = 'Tap to start';
    this.gridW = grid.w;
    this.gridH = grid.h;
    this.outW = out.w;
    this.outH = out.h;
    this.sat = { world: buildMine(), mine: { fx: {} }, cockpit: { view: {} } } as unknown as Ctx;
    addEventListener('resize', this.layout);
    addEventListener('pointermove', this.point);
    this.layout();
    requestAnimationFrame(this.frame);
  }

  say(text: string): void {
    this.message = text;
    this.status.textContent = text;
  }

  progress(x: number): void {
    this.goal = Math.max(this.goal, x);
  }

  /** The real picture is available from here on. */
  attach(demo: Demo, draw: (t: number) => void): void {
    this.demo = demo;
    this.draw = draw;
    if (this.liveAt < Infinity) return; // the graphics had to start over: carry on
    this.liveAt = performance.now() / 1000;
    document.body.classList.add('live');
  }

  /** The picture has moved to another element. */
  show(picture: HTMLElement): void {
    this.picture = picture;
    this.layout();
  }

  /** Resolves when the visitor starts the demo. */
  ready(): Promise<void> {
    this.progress(1);
    this.say('Ready');
    this.readyAt = performance.now() / 1000 + (this.still ? 0 : 0.5); // let the count reach 255
    this.button.disabled = false;
    return new Promise((go) => {
      const anywhere = (e: Event): void => {
        if (e.target !== this.button) this.button.click();
      };
      const key = (e: KeyboardEvent): void => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && e.target !== this.button) this.button.click();
      };
      addEventListener('click', anywhere);
      addEventListener('keydown', key);
      this.button.addEventListener('click', () => {
        removeEventListener('click', anywhere);
        removeEventListener('keydown', key);
        go();
      }, { once: true });
    });
  }

  /** From here `lead` draws the frames, driven by the song. */
  launch(): void {
    const t = this.pose();
    this.launched = { pose: t, speed: this.still ? 0 : (this.pose(0.02) - t) / 0.02, prelude: this.prelude() };
    this.running = false;
  }

  /** Draw song time t of the last bar. */
  lead(t: number): void {
    const { pose, speed, prelude: p } = this.launched!;
    const left = clamp(t - DURATION, -LEAD, 0); // the sound card is a moment behind the click
    const u = clamp(1 + left / LEAD);
    // From wherever the hover was to exactly where bar 0 begins, at the speed bar 0 begins with.
    const at = (2 * u ** 3 - 3 * u ** 2 + 1) * pose + (u ** 3 - 2 * u ** 2 + u) * LEAD * speed + (u ** 3 - u ** 2) * LEAD;
    // The lights come back on the beat: a try, a stronger try, then for good.
    const age = left + LEAD;
    const beat = Math.min(3, Math.floor(age / BEAT));
    const into = age - beat * BEAT;
    const level = [0.55, 0.8, 1, 1][beat];
    const strike = beat < 2 ? level * Math.max(1 - smooth(0.05, 0.3, into), 0.3) : mix(1, 1 - 0.5 * (into > 0.05 && into < 0.09 ? 1 : 0), beat === 2 ? 1 : 0);
    const back = smooth(0.25, 0.95, u);
    this.demo!.ctx.prelude = {
      clock: left,
      bulbs: 1, bits: 255, digits: -1, dash: 1,
      power: Math.max(mix(p.power, 0, smooth(0, 0.1, u)), strike),
      glow: 0.5 * Math.exp(-into * 7) * (1 - u),
      lamp: 1,
      aim: p.aim,
      hold: p.hold * (1 - back),
    };
    this.draw!(at);
    this.demo!.ctx.prelude = undefined;
    this.clear();
    if (u < 0.3) this.text(1 - u / 0.3);
  }

  /** The demo owns the screen now. */
  close(): void {
    this.running = false;
    this.closed = true; // `layout` keeps fitting the picture to the window
    this.clear();
    removeEventListener('pointermove', this.point);
  }

  fail(text: string): void {
    this.failed = true;
    this.closed = false;
    this.say(text);
    this.demo = undefined;
    document.body.classList.remove('live', 'playing');
    this.button.hidden = true;
    if (!this.running) {
      this.running = true;
      requestAnimationFrame(this.frame);
    }
    this.layout();
  }

  // ---- Where things are -------------------------------------------------------------------------

  private pose(ahead = 0): number {
    if (this.still || this.liveAt === Infinity) return HOVER_FROM;
    return -1.5 - 1.5 * Math.cos(((this.now + ahead - this.liveAt) / 11) * Math.PI * 2);
  }

  private view(t: number): View {
    const s = baseState(t) as FrameState;
    sit(this.sat, s, t, FOV);
    const v = this.sat.cockpit.view;
    return { pos: s.cam.pos, basis: s.cam.basis, glass: { pos: v.pos, basis: v.basis } };
  }

  private project(v: View, p: V3): [number, number] {
    const d = sub(p, v.pos);
    const k = 1 / (dot(d, v.basis.f) * Math.tan(FOV / 2));
    return [(0.5 + dot(d, v.basis.r) * k * 0.5) * this.gridW, this.gridH / 2 - dot(d, v.basis.u) * k * 0.5 * this.gridW];
  }

  /** The point on the facade behind a grid pixel. */
  private facade(v: View, x: number, y: number): [number, number] {
    const k = Math.tan(FOV / 2) / (this.gridW / 2);
    const a = (x - this.gridW / 2) * k;
    const b = (this.gridH / 2 - y) * k;
    const { r, u, f } = v.basis;
    const d: V3 = [f[0] + r[0] * a + u[0] * b, f[1] + r[1] * a + u[1] * b, f[2] + r[2] * a + u[2] * b];
    const z = (YARD_LEN - v.pos[2]) / d[2];
    return [v.pos[0] + d[0] * z, v.pos[1] + d[1] * z];
  }

  private glass(v: View): Box {
    const G = COCKPIT_GLASS;
    const corner = (x: number, y: number): [number, number] =>
      this.project(v, add(v.glass.pos, xform(v.glass.basis, add(G.center, xform(G.basis, [x * G.halfW, y * G.halfH, 0])))));
    const [tl, tr, bl, br] = [corner(-1, 1), corner(1, 1), corner(-1, -1), corner(1, -1)];
    const x = Math.ceil(Math.max(tl[0], bl[0]));
    const y = Math.ceil(Math.max(tl[1], tr[1]));
    return { x, y, w: Math.floor(Math.min(tr[0], br[0])) - x, h: Math.floor(Math.min(bl[1], br[1], this.gridH)) - y };
  }

  private point = (e: PointerEvent): void => {
    const r = this.picture.getBoundingClientRect();
    const [x, y] = this.facade(this.view(this.pose()), ((e.clientX - r.left) / r.width) * this.gridW, ((e.clientY - r.top) / r.height) * this.gridH);
    this.target = [clamp(x, -19, 19), clamp(y, -5, 14)];
  };

  private layout = (): void => {
    const k = Math.min(innerWidth / this.outW, innerHeight / this.outH);
    const w = this.outW * k;
    const h = this.outH * k;
    this.picture.style.width = `${w}px`;
    this.picture.style.height = `${h}px`;
    this.picture.style.transform = '';
    if (this.closed) return;
    const px = w / this.gridW; // CSS pixels per picture pixel
    this.onGlass = px >= 1.3 && !this.failed;
    if (this.onGlass) {
      this.ink.width = this.gridW;
      this.ink.height = this.gridH;
      Object.assign(this.ink.style, { left: `${(innerWidth - w) / 2}px`, top: `${(innerHeight - h) / 2}px`, width: `${w}px`, height: `${h}px` });
    } else { // the ink covers the window, and its pixels are big enough to read
      const dpr = devicePixelRatio || 1;
      const dot = Math.max(1, Math.round(dpr * 1.5)) / dpr;
      this.ink.width = Math.ceil(innerWidth / dot);
      this.ink.height = Math.ceil(innerHeight / dot);
      Object.assign(this.ink.style, { left: '0', top: '0', width: `${this.ink.width * dot}px`, height: `${this.ink.height * dot}px` });
      const room = (innerHeight - h) / 2;
      const need = this.block().h * dot;
      if (room < need) this.picture.style.transform = `translateY(${-Math.min(room, Math.max(0, need - room))}px)`;
    }
    this.placeButton();
  };

  private placeButton(): void {
    const k = this.ink.getBoundingClientRect().width / this.ink.width;
    const o = this.ink.getBoundingClientRect();
    const b = this.press;
    Object.assign(this.button.style, { left: `${o.left + b.x * k}px`, top: `${o.top + b.y * k}px`, width: `${b.w * k}px`, height: `${b.h * k}px` });
  }

  // ---- Text -------------------------------------------------------------------------------------

  private lines(width: number): { text: string; size: number; color: string; gap: number }[] {
    const isReady = this.readyAt < Infinity && this.now >= this.readyAt;
    const at = (s: string, size: number, color: string, gap: number) => wrap(s, width, size).map((text, i) => ({ text, size, color, gap: i ? 0 : gap }));
    if (this.failed) return at(this.message, 2, css(RAMP.SODIUM, 13), 0);
    if (!isReady) return at(this.message === 'Ready' ? '' : this.message, 1, css(RAMP.PHOSPHOR, 11), 0);
    return [
      ...at(this.button.textContent!.trim(), 2, css(RAMP.WHITE, 15), 0),
      ...at(this.about, 1, css(RAMP.PHOSPHOR, 12), 3),
      ...at(this.warning, 1, css(RAMP.SODIUM, 12), 4),
    ];
  }

  private block(): { x: number; y: number; w: number; h: number; lines: ReturnType<StartScreen['lines']> } {
    const pad = 7;
    const g: Box = this.onGlass ? this.glass(this.view(this.pose())) : { x: 0, y: 0, w: Math.min(this.ink.width, this.failed ? 520 : 330), h: 0 };
    const lines = this.lines(g.w - pad * 2);
    const h = lines.reduce((a, l) => a + LINE * l.size + l.gap, 0) + pad * 2;
    if (this.onGlass) return { ...g, lines };
    return { x: Math.floor((this.ink.width - g.w) / 2), y: this.ink.height - h, w: g.w, h, lines };
  }

  private text(alpha: number): void {
    const c = this.c;
    const b = this.block();
    if (!b.lines.length) return;
    if (!this.onGlass) {
      const k = this.ink.width / this.ink.getBoundingClientRect().width;
      const r = this.picture.getBoundingClientRect();
      const below = Math.ceil(r.bottom * k);
      if (this.failed) b.y = Math.floor((this.ink.height - b.h) * 0.62);
      else if (below + b.h <= this.ink.height) b.y = below;
      else {
        c.globalAlpha = alpha;
        c.fillStyle = '#000';
        c.fillRect(0, b.y, this.ink.width, b.h);
      }
    }
    c.globalAlpha = alpha;
    if (this.onGlass) { // the planet is a single pixel in the middle of the map, right where the words go
      const v = this.view(this.pose());
      const [x, y] = this.project(v, add(v.glass.pos, xform(v.glass.basis, COCKPIT_GLASS.center)));
      c.fillStyle = '#000';
      c.fillRect(Math.floor(x) - 2, Math.floor(y) - 2, 5, 5);
    }
    const tall = b.lines.reduce((a, l) => a + LINE * l.size + l.gap, 0);
    let y = b.y + (this.onGlass ? Math.max(5, Math.floor((b.h - tall) / 2)) : 7);
    const shownLines = this.still || this.readyAt === Infinity ? 99 : Math.floor((this.now - this.readyAt) / 0.045) + 1;
    b.lines.forEach((l, i) => {
      y += l.gap;
      if (i < shownLines) drawPixelText(c, l.text, b.x + Math.floor((b.w - textWidth(l.text, l.size)) / 2), y, l.size, l.color);
      y += LINE * l.size;
    });
    c.globalAlpha = 1;
    const p = this.press;
    if (p.x !== b.x || p.y !== b.y || p.w !== b.w || p.h !== b.h) {
      this.press = { x: b.x, y: b.y, w: b.w, h: b.h };
      this.placeButton();
    }
  }

  private clear(): void {
    this.c.clearRect(0, 0, this.ink.width, this.ink.height);
  }

  // ---- The picture ------------------------------------------------------------------------------

  /** The title sign on its own, for the moments before the graphics card can draw it. Same place, same letters. */
  private sign(alpha: number): void {
    const v = this.view(this.pose());
    const r = this.signs.rects.get('title')!;
    const letters = this.signs.letters.get('title')!;
    const hw = (r.w * TEXEL) / 2;
    const hh = (r.h * TEXEL) / 2;
    const q = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => this.project(v, [SIGN_AT[0] + x * hw, SIGN_AT[1] + y * hh, YARD_LEN]));
    const x0 = Math.floor(Math.min(...q.map((p) => p[0])));
    const x1 = Math.ceil(Math.max(...q.map((p) => p[0])));
    const y0 = Math.floor(Math.min(...q.map((p) => p[1])));
    const y1 = Math.ceil(Math.max(...q.map((p) => p[1])));
    const dead = this.failed ? 2 : 0; // no power, but you can still read it
    const img = this.c.createImageData(x1 - x0, y1 - y0);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const [fx, fy] = this.facade(v, x + 0.5, y + 0.5);
        const tx = Math.floor((fx - SIGN_AT[0] + hw) / TEXEL);
        const ty = Math.floor((SIGN_AT[1] + hh - fy) / TEXEL);
        if (tx < 0 || ty < 0 || tx >= r.w || ty >= r.h) continue;
        const tone = this.signs.data[(r.y + ty) * SIGN_ATLAS_SIZE + r.x + tx] / 255;
        let ramp: number = RAMP.STEEL;
        let shade = 0;
        if (tone > 0.995) {
          ramp = RAMP.SODIUM;
          shade = tx / r.w < this.shown ? 14 : dead;
        } else if (tone > 0.42 && ty > r.h * 0.13 && ty < r.h * 0.87 && tx > r.w * 0.03 && tx < r.w * 0.97) {
          let k = 0;
          while (k < 7 && tx + r.x > (letters[k].x + letters[k].w + letters[k + 1].x) / 2) k++;
          ramp = LETTERS[k];
          shade = (this.count >> (7 - k)) & 1 ? 4 + 7 * tone : dead && 1 + 3 * tone;
        }
        if (shade === 0) continue;
        img.data.set([...rgb(ramp, shade), 255 * alpha], ((y - y0) * (x1 - x0) + x - x0) * 4);
      }
    }
    if (this.onGlass) this.c.putImageData(img, x0, y0);
    else { // small windows: the ink has its own grid, so go through a bitmap
      const tmp = new OffscreenCanvas(img.width, img.height);
      tmp.getContext('2d')!.putImageData(img, 0, 0);
      const p = this.picture.getBoundingClientRect();
      const k = (p.width / this.gridW) * (this.ink.width / this.ink.getBoundingClientRect().width);
      const o = this.ink.width / this.ink.getBoundingClientRect().width;
      this.c.drawImage(tmp, p.left * o + x0 * k, p.top * o + y0 * k, img.width * k, img.height * k);
    }
  }

  private prelude(): Prelude {
    const t = this.now;
    const live = t - this.liveAt;
    const done = Math.max(0, t - this.readyAt);
    const isReady = t >= this.readyAt;
    // Our own lamp comes on first. When everything is ready the yard gets a trickle of power.
    const lamp = this.still ? 1 : smooth(0.25, 0.32, live) * (live > 0.38 && live < 0.44 ? 0.3 : 1);
    const trickle = isReady ? 0.3 * (this.still ? 1 : done < 0.05 || done > 0.12 ? 1 : 0.2) : 0;
    return {
      clock: t,
      bulbs: this.shown >= 0.999 ? 1 : this.shown,
      bits: this.count,
      glow: isReady && !this.still ? 0.6 * Math.exp(-done * 2.5) : 0,
      power: trickle,
      dash: this.still ? 1 : clamp(smooth(0.5, 0.9, live)),
      lamp,
      aim: this.aim,
      hold: 1,
      digits: isReady ? -1 : this.count,
    };
  }

  private frame = (): void => {
    if (!this.running) return;
    this.now = performance.now() / 1000;
    const dt = Math.min(0.1, this.now - this.last);
    this.last = this.now;
    this.shown = this.failed ? 0 : mix(this.shown, this.goal, 1 - Math.exp(-dt * 7));
    if (this.goal >= 1 && this.shown > 0.995) this.shown = 1;
    if (this.still) { // no counting: each letter lights once, left to right
      const lit = Math.floor(this.shown * 8 + 1e-6);
      this.count = 255 & ~(255 >> lit);
    } else if (this.shown === 1 || this.now - this.countedAt > 0.07) {
      this.count = Math.floor(this.shown * 255);
      this.countedAt = this.now;
    }
    const f = this.still ? 1 : 1 - Math.exp(-dt * 8);
    this.aim = [mix(this.aim[0], this.target[0], f), mix(this.aim[1], this.target[1], f)];

    this.clear();
    if (this.demo && this.draw) {
      this.demo.ctx.prelude = this.prelude();
      this.draw(this.pose());
      this.demo.ctx.prelude = undefined;
    }
    const handover = 1 - smooth(0.1, 0.3, this.now - this.liveAt);
    if (!this.demo || handover > 0) this.sign(this.demo ? handover : 1);
    this.text(1);
    requestAnimationFrame(this.frame);
  };
}
