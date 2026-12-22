// The camera, as a function of song time. Riding missiles, circling frozen fire, one long move from the
// pilot's seat at bar 96 back into it at bar 151.
import { BAR } from '../../timeline.ts';
import { add, clamp, cross, invB, lookAt, mix, mul, noise1, norm, smooth, smoother, spring, sub, xform } from '../../engine/math.ts';
import type { V3 } from '../../engine/math.ts';
import { TARGETS, MEET, PORTALS, SHOT_DOWN, missile, shipPos, shipPose, shipVel, throughPortal, worldBar } from './stage.ts';
import type { Portal, Pose } from './stage.ts';
import { lensEye } from './stance.ts';
import { FlowTrack, slerpB } from './tracks.ts';

export interface CamShot extends Pose {
  fov: number; // degrees, horizontal
}
const D = 180 / Math.PI;
const cam = (pos: V3, look: V3, fov: number, roll = 0, up: V3 = [0, 1, 0]): CamShot => ({ pos, basis: lookAt(pos, look, up, roll), fov });
const behind = (p: Pose, back: number, up: number, side = 0): V3 =>
  add(p.pos, add(mul(p.basis.f, -back), add([0, up, 0], mul(p.basis.r, side))));
const mix3 = (a: V3, b: V3, k: number): V3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
/** A short, dying shake after a blow. */
const jolt = (b: number, at: number, size: number): V3 => {
  const x = b - at;
  if (x < 0 || x > 0.33) return [0, 0, 0];
  const k = size * Math.exp(-x * 11) * (1 - x / 0.33);
  return [Math.sin(x * 83) * k, Math.sin(x * 97) * k, Math.sin(x * 71) * k * 0.4];
};

/** A nod after the great ball as it leaves at 119. */
const dip = (b: number): number => smoother(118.9, 119.12, b) * (1 - smoother(119.3, 119.6, b));

// ---- Around our ship in bullet time -----------------------------------------------------------------
/** Four quad bolts hang around us at 112.5 and we roll between them. */
const quadOrbit = (b: number): V3 => {
  const s = shipPos(worldBar(b));
  const a = mix(-0.35, -2.95, smoother(112.15, 113.2, b)); // from our right, round behind us, to our left
  const R = mix(17, 11, smooth(112.2, 112.7, b));
  return add(s, [Math.cos(a) * R, mix(6, -2.2, smooth(112.2, 113, b)), Math.sin(a) * R]);
};
/** Ahead of our ship and on the wall's side of it, looking back: us, what hunts us, and the hunter. */
const lead = (b: number): V3 => {
  const w = worldBar(b);
  const s = shipPos(w + 0.02);
  const v = norm(shipVel(w));
  return add(s, add(mul(v, 8.5), mul(norm(s), 6.5)));
};
const swarmOrbit = (b: number): V3 => {
  // Half a turn around the ship, about the line that joins it to the middle of the room.
  const w = worldBar(b);
  const s = shipPos(w);
  const n = norm(s);
  const v = norm(shipVel(w));
  const t = norm(sub(v, mul(n, v[0] * n[0] + v[1] * n[1] + v[2] * n[2])));
  const q = cross(n, t);
  const a = mix(0.2, 3.5, smoother(126.12, 126.95, b));
  const R = 15.5;
  return add(s, add(add(mul(t, Math.cos(a) * R), mul(q, Math.sin(a) * R)), mul(n, mix(6, 2, smooth(126.2, 126.8, b)))));
};
/** Past everything that hangs in the air at 134: our ship, bolts, missiles, the star, both claws. */
const FROZEN = new FlowTrack([
  [133.9, 11.5, -12.5, -50], [134.15, 25, -15, -60], [134.7, 17, 3, -80], [135.25, -15, 13, -79], [135.85, -41, 9, -58], [136.45, -33, -17, -46], [137.05, -4, -35, -44], [137.6, 29, -20, -52], [138.05, 36, 4, -66],
], 1);

/** Round the dying warship, 138.3 to 149. */
const WRECK = new FlowTrack([
  [138.2, -7, -12, -83], [138.6, -4, -18, -72], [139.0, 3, -29, -55], [139.4, 13, -37, -34], [139.8, 38, -39, -4], [140.15, 53, -24, 32], [140.5, 40, 3, 61], [140.9, 10, 22, 68], [141.35, -28, 32, 50],
  [141.8, -55, 30, 18], [142.2, -62, 14, -14], [142.6, -50, -6, -42], [143.0, -31, -9, -63], [143.45, -14, 3, -78], [144.0, -3, 4, -86], [144.7, 0, 4, -85], [145.4, 7, 5, -79],
  [145.95, 21, 5, -69], [146.5, 26, 8, -58], [147.05, 16, 15, -50], [147.6, 0, 16, -43], [148.05, -16, 9, -39], [148.45, -18, -3, -43], [149.0, -8, -3, -50],
], 1);
const WRECK_LOOK = new FlowTrack([
  [138.2, -3, -2, 0], [138.6, -2, -4, -8], [139.0, -2, -7, -16], [139.4, -1, -8, -14], [139.8, 0, -5, -6], [140.15, 0, -1, 2], [140.5, 0, 0, 0], [140.9, -3, -2, -10], [141.35, -14, 0, -20],
  [141.8, -28, 0, -24], [142.2, -28, -4, -26], [142.6, -14, -6, -26], [143.0, -5, -6, -16], [143.45, -1, -3, -8], [144.0, -1, 0, 0], [144.7, 0, 0, 0], [145.4, 0, 0, 0],
  [145.95, 1, 0, -2], [146.5, 1, 0, -3], [147.05, 0, 0, -2], [147.6, 0, 0, 0], [148.1, 0, 0, 0], [148.5, 0, 0, 0], [149.0, 0, 0, 0],
], 1);
/** Lens in degrees, and bank. */
const WRECK_LENS = new FlowTrack([
  [138.2, 82, 0], [139.0, 88, 0.10], [139.4, 92, 0.16], [139.8, 90, 0.06], [140.5, 84, -0.12], [141.35, 86, -0.16], [142.0, 92, -0.10], [142.6, 88, 0.06], [143.45, 80, 0.04], [144.0, 74, 0], [145.2, 72, 0], [146.5, 74, -0.14], [147.6, 70, -0.10], [148.5, 70, 0], [149.0, 70, 0],
]);

/** The hull is out of the frame from here on, and the cockpit is drawn instead. */
const SEAT_FROM = 151.18;

/** Shot functions. Each is defined a little outside its own range so neighbors can blend. */
const shots: readonly { start: number; blend: number; at(b: number, w: number): CamShot }[] = [
  { // Pilot's seat
    start: 90, blend: 0,
    at: (b, w) => {
      const s = shipPose(w);
      const lag = shipPose(w - 0.05);
      const fov = mix(80, 58, smoother(98, 102, b)) - 16 * smoother(103.35, 103.95, b) + 26 * smooth(104, 104.3, b);
      return { pos: s.pos, basis: slerpB(s.basis, lag.basis, 0.6), fov };
    },
  },
  { // Knocked out. The ship in front of us, the warship slamming itself together behind it.
    start: 105.0, blend: 0.3,
    at: (b, w) => {
      const p = shipPose(w).pos;
      const c: V3 = [p[0] + mix(5, 6.5, smooth(105, 107.6, b)), p[1] + mix(4.5, 6.4, smooth(105, 107, b)), p[2] - mix(10, 17, smooth(105.1, 106.8, b))];
      const kick = Math.exp(-Math.max(0, b - 105) * 3.4) * Math.sin(Math.max(0, b - 105) * 9);
      return cam(add(c, jolt(b, 107.02, 1.2)), [mix(0, 0.5, smooth(105, 107, b)), mix(-3, 2, smooth(105.2, 107, b)), 0], mix(80, 86, smooth(105, 106, b)), kick * 0.45);
    },
  },
  { // First shots: on our tail, with the left guns opening up
    start: 108.2, blend: 0.4,
    at: (b, w) => {
      const s = shipPose(w - 0.07).pos;
      const c = add(s, [mix(9, 5, smooth(108.2, 109, b)), mix(4.5, 3, smooth(108, 109, b)), -15]);
      return cam(c, mix3(shipPos(w + 0.05), [-6, 1, -12], 0.42), 84, -0.08);
    },
  },
  { // Riding the first missile until it is shot out from under us
    start: 109.12, blend: 0.28,
    at: (b) => {
      const m = missile(1, Math.min(b, SHOT_DOWN - 0.002)), c = missile(1, b - 0.09);
      return cam(behind(c, 5.6, 1.9), mix3(add(m.pos, mul(m.basis.f, 16)), [-3, 8, -12], 0.35 * smooth(109.1, 109.3, b) + 0.65 * smooth(109.45, 109.75, b)), 88);
    },
  },
  { // Round behind our ship. The wheel of plasma opens around the core, fills the picture, and we fly through it.
    start: 109.8, blend: 0.22,
    at: (b, w) => {
      const s = shipPos(w);
      const hub: V3 = [0, 0, -12];
      const tail = add(s, add(mul(norm(sub(s, hub)), 15), [0, 3.8, 0]));
      const p = mix3(new FlowTrack([[109.55, 14, 13, -50], [109.8, 12, 15, -58], [110.1, 0, 15, -66]], 1).v3(b), tail, smoother(109.75, 110.35, b));
      const over = new FlowTrack([[110.75, -14, 19, -64], [110.95, -17, 23, -52], [111.2, -39, 38, -16], [111.45, -42, 40, 26], [111.7, -24, 32, 52]], 1).v3(b);
      return cam(add(mix3(p, over, smoother(110.72, 111, b)), jolt(b, SHOT_DOWN, 0.6)), mix3(mix3(mix3(lensEye(w), hub, smooth(109.9, 110.4, b)), [-2, 4, 10], smooth(110.95, 111.3, b)), s, 0.3 * smooth(109.9, 110.3, b) * (1 - smooth(110.75, 110.95, b))), 88, -0.05);
    },
  },
  { // Whip onto the second missile, round the back, past the engines
    start: 111.42, blend: 0.36,
    at: (b) => {
      const m = missile(2, Math.max(110.05, Math.min(b, 112.5))), c = missile(2, Math.max(110.02, Math.min(b, 112.5) - 0.1));
      const ahead = missile(2, Math.min(b + 0.18, 112.5)).pos;
      const look = mix3(add(m.pos, mul(sub(ahead, m.pos), 0.8)), [4, 2, 14], mix(0.5, 0.42, smooth(111.5, 111.8, b)));
      return cam(behind(c, 6.2, 2.2), look, 90, clamp((ahead[0] - m.pos[0]) * -0.012, -0.4, 0.4));
    },
  },
  { // Bullet time. Four bolts around us, and we roll between them.
    start: 112.08, blend: 0.46,
    at: (b, w) => cam(quadOrbit(b), mix3(shipPos(w), [6, 0, -20], 0.1 * (1 - smooth(112.6, 112.9, b))), mix(82, 74, smooth(112.4, 112.9, b))),
  },
  { // Hit. Thrown wide: our ship spinning on one side, its burning wing on the other
    start: 113.08, blend: 0.2,
    at: (b, w) => {
      const p = new FlowTrack([[112.95, 13.5, 1, -51], [113.2, 15, 1, -60], [113.6, 30, -4, -77], [114.1, 41, -12, -67]], 1).v3(b);
      return cam(add(p, jolt(b, 113, 1.1)), mix3(shipPos(w), TARGETS.wing, 0.42), 88);
    },
  },
  { // Third missile, between the quads, straight at the hull
    start: 114.0, blend: 0.4,
    at: (b) => {
      const m = missile(3, Math.max(113.55, b)), c = missile(3, Math.max(113.52, b - 0.09));
      return cam(behind(c, 5.8, 2.0), mix3(add(m.pos, mul(sub(missile(3, b + 0.2).pos, m.pos), 0.9)), [-3, 6, -12], 0.5 * smooth(114.05, 114.3, b) * (1 - smooth(115.1, 115.4, b))), 90, 0.1);
    },
  },
  { // Blown back to the far wall
    start: 115.5, blend: 0.2,
    at: (b) => {
      const p = new FlowTrack([[115.4, 8, 23, -36], [115.7, 14, 18, -56], [116.2, 6, 3, -84], [116.6, 1, -2, -92], [117, 0, -2, -92]], 0).v3(b);
      return cam(add(p, jolt(b, 115.5, 1.4)), [mix(-3, 0, smooth(115.6, 116.3, b)), mix(12, 1, smooth(115.6, 116.3, b)), 0], mix(84, 70, smooth(115.7, 116.5, b)));
    },
  },
  { // Dolly zoom: 80 m of warship stays put while the room runs away
    start: 116.55, blend: 0.2,
    at: (b) => {
      const z = mix(-92, -58, smoother(116.5, 119.5, b));
      const half = 66 * (1 + 0.02 * Math.sin(b * 5));
      return cam(add([mix(1, -1.5, smooth(116.5, 119.5, b)), mix(-2, 2, smooth(116.5, 119.5, b)), z], jolt(b, 119, 0.8)), [0, -9 * dip(b), 0], 2 * Math.atan(half / -z) * D);
    },
  },
  { // As the great ball goes by below us, we go the other way: into its lens
    start: 119.5, blend: 0.2,
    at: (b, w) => {
      const e = lensEye(w);
      const k = clamp((b - 119.4) / 0.6);
      const a: V3 = [-1.5, 2, -58];
      const kk = k * k * k * 0.94 + k * 0.06;
      return cam(mix3(a, add(e, [0, 0, -0.5]), kk), mix3([-1, 1 - 9 * dip(b), 0], add(e, [0, 0, 6]), smooth(0, 0.45, k)), mix(97, 62, smooth(0.25, 1, k)));
    },
  },
  { // Out of the lens: hunting us
    start: 120.0, blend: 0,
    at: (b, w) => {
      const e = lensEye(w);
      const s = shipPose(w - 0.12).pos, q = shipPose(w - 0.3).pos;
      const snap = [120.0, 121, 122, 123].reduce((a, k) => a + (b > k ? 9 * spring((b - k) * BAR, 1.6, 7) * (1 - smooth(k + 0.62, k + 0.95, b)) : 0), 0);
      const look: V3 = mix3(mix3(q, s, 0.6), [2, -29, -90], 0.55 * (1 - smooth(120.2, 121, b)));
      // Clear of its hood once we are out, then wider: they are on every side.
      return cam(add(e, mul(norm(sub(look, e)), mix(0.6, 6.5, smooth(120.1, 120.8, b)))), look, mix(74, 98, smoother(120.75, 121.5, b)) - snap * 1.7, noise1(b * 1.4, 41) * 0.07);
    },
  },
  { // Out of the hunter with its first salvo, past our ship, and round to the front: it all comes at us
    start: 123.85, blend: 0.4,
    at: (b, w) => {
      const p = new FlowTrack([[123.6, -4, 12, -20], [124.0, 0, 19, -27], [124.4, 1, 9, -36], [124.8, -8, -16, -44], [125.2, -14, -34, -50]], 1).v3(b);
      const k = smoother(124.45, 125.2, b);
      const s = shipPos(w);
      const wide = mul(norm(cross(norm(s), norm(shipVel(w)))), 190 * k * k * (1 - k) * (1 - k)); // round our ship, not through it
      return cam(add(add(mix3(p, lead(b), k), wide), jolt(b, 125.86, 0.8)), mix3(s, [0, 0, -10], 0.045 * k), mix(82, 92, k), noise1(b, 43) * 0.05);
    },
  },
  { // Bullet time again: sixteen missiles, half a turn
    start: 126.2, blend: 0.24,
    at: (b, w) => cam(swarmOrbit(b), mix3(shipPos(w), [20, -10, -20], 0.06), 86),
  },
  { // We fire back, and ride it to the claw
    start: 126.95, blend: 0.3,
    at: (b, w) => {
      const m = missile(4, Math.min(w, 127.49)), c = missile(4, clamp(w - 0.1, 126.33, 127.3));
      const back = new FlowTrack([[127.2, 55, -14, -44], [127.5, 53, -3, -40], [128, 52, 8, -52], [128.6, 43, 12, -56]], 1).v3(b);
      const k = smooth(127.2, 127.45, b);
      return cam(add(mix3(behind(c, 6.5, 2.2), back, k), jolt(b, 127.5, 1.2)), mix3(add(m.pos, mul(m.basis.f, 10)), add(TARGETS.claw, [2 + 9 * Math.max(0, b - 127.5), -4 * Math.max(0, b - 127.5), 0]), k), mix(84, 80, k));
    },
  },
  { // The fifth missile leaves through walls and we go with it. Handled in portal space.
    start: 128.72, blend: 0.3,
    at: (b) => foldCam(b),
  },
  { // The long freeze
    start: 133.93, blend: 0.22,
    at: (b) => {
      const c = add(MEET, [2 * Math.sin((b - 134) * 1.7), 3 + 2 * Math.sin((b - 134) * 2.3), 3]);
      return cam(add(FROZEN.v3(b), jolt(b, 134, 0.8)), c, mix(84, 78, smooth(134, 135, b)), 0.12 * Math.sin((b - 134) * 1.8));
    },
  },
  { // Time slams back; the blast throws us across the room
    start: 138.0, blend: 0.14,
    at: (b) => {
      const x = Math.max(0, b - 138);
      const k = 1 - Math.exp(-x * 4.5);
      return cam(add(mix3(FROZEN.v3(138), [-7, -11, -84], k), jolt(b, 138, 1.4)), mix3(MEET, [-3, -2, 0], k), mix(88, 82, smooth(138.1, 138.6, b)), Math.sin(x * 5) * 0.4 * Math.exp(-x * 2.2));
    },
  },
  { // Once round the wreck while the renderer is taken away: under the cannon, behind the engines, down one
    // claw, the whole silhouette as it turns to wire, then a spiral in to the core
    start: 138.3, blend: 0.36,
    at: (b) => cam(add(WRECK.v3(b), jolt(b, 139.75, 0.7)), WRECK_LOOK.v3(b), WRECK_LENS.at(b), WRECK_LENS.at(b, 1)),
  },
  { // One missile, through everything that hangs in its way
    start: 148.6, blend: 0.6,
    at: (b) => {
      const w = worldBar(Math.min(b, 149.985));
      const m = missile(6, w), c = missile(6, worldBar(Math.min(b, 149.985) - 0.06));
      const p = behind(c, mix(6.5, 4.6, smooth(148.5, 149.8, b)), mix(6.5, 1.1, smoother(148.5, 149.5, b)), mix(1.8, 0.4, smooth(148.4, 149.7, b)));
      return cam(p, [m.pos[0], m.pos[1] * 0.4, m.pos[2] + 12], mix(66, 80, smooth(149, 150, b)));
    },
  },
  { // Blown back onto the ship's tail, high over the canopy, then down into the seat. Never through the hull:
    // it leaves the frame at the bottom before the cockpit comes up around us.
    start: 150.02, blend: 0.2,
    at: (b, w) => {
      const s = shipPose(w);
      const back = mix(15, 0, smoother(150.55, SEAT_FROM + 0.14, b));
      const up = mix(mix(4.6, 2.1, smoother(150.55, 151.1, b)), 0, smoother(SEAT_FROM - 0.12, 151.42, b));
      const x = Math.max(0, b - 150);
      const shake = Math.exp(-x * 6) * 0.6;
      const p = add(s.pos, add(mul(s.basis.f, -back), add(mul(s.basis.u, up), [Math.sin(x * 77) * shake, Math.sin(x * 91) * shake, 0])));
      const c = cam(p, add(s.pos, [0, 1.5, 34]), mix(78, 80, smooth(150.4, 151.4, b)));
      return { ...c, basis: slerpB(c.basis, s.basis, smoother(150.9, 151.45, b)) };
    },
  },
];

/** Number of portals the camera has crossed at song bar b (camera follows the missile with a lag). */
const LAG = 0.1;
export const cameraSpace = (b: number): number => (b < 128.7 || b > 134 ? 0 : PORTALS.filter((p) => b >= p.pass + camDelay(p)).length);
const camDelay = (p: Portal): number => LAG + p.radius * 0; // the camera is on the missile's own path, LAG bars behind
function foldCam(b: number): CamShot {
  const bb = clamp(b, 128.62, 133.93);
  const c = missile(5, bb - LAG); // the camera sits exactly on the path, so it goes through the same hole
  const m = missile(5, bb);
  // Look at the missile, in the space the camera is in.
  let ahead: V3 = m.pos;
  if (m.space > c.space) ahead = throughPortal(PORTALS[c.space], m).pos;
  const up = 1.1 * Math.min(1, ...PORTALS.map((p) => Math.abs(bb - LAG - p.pass) * 6));
  const pos = add(c.pos, [0, up, 0]);
  // On the second leg we fall past its whole front, and keep it in the picture.
  const front = 0.42 * smoother(129.85, 130.2, bb) * (1 - smoother(130.6, 131, bb));
  return cam(pos, mix3(add(ahead, mul(c.basis.f, 10)), [4, 2, -16], front), 92);
}

function rawCamera(b: number): CamShot {
  const w = worldBar(b);
  let i = 0;
  while (i + 1 < shots.length && b >= shots[i + 1].start - shots[i + 1].blend / 2) i++;
  const s = shots[i];
  const cur = s.at(b, w);
  if (i === 0 || s.blend === 0) return cur;
  const k = smoother(s.start - s.blend / 2, s.start + s.blend / 2, b);
  if (k >= 1) return cur;
  const p = shots[i - 1].at(b, w);
  return {
    pos: [mix(p.pos[0], cur.pos[0], k), mix(p.pos[1], cur.pos[1], k), mix(p.pos[2], cur.pos[2], k)],
    basis: slerpB(p.basis, cur.basis, k),
    fov: mix(p.fov, cur.fov, k),
  };
}
// ---- Horizon ----------------------------------------------------------------------------------------
// The shots above say where to look; aiming straight down or whipping round makes "up" flip. So the up
// vector is worked out once at load: it is carried along with the view, through portals too, and eases
// back to the shot's own horizon at no more than ROLL_MAX. The camera stays a pure function of time.
const ROLL_MAX = (150 * Math.PI) / 180; // rad/s, under the brief's 180 degrees
const ROLL_ACC = (900 * Math.PI) / 180;
const UP_FROM = 95;
const UP_STEP = 1 / 360; // bars, 240 a second
const UP_COUNT = Math.round((152.3 - UP_FROM) / UP_STEP);
const EYE_ENTRY = 120; // through the pupil: a new place, so a new horizon
const upTrack = (() => {
  const out = new Float32Array(UP_COUNT * 3);
  let up: V3 = [0, 1, 0];
  let rate = 0;
  let space = 0;
  const dt = UP_STEP * BAR;
  for (let i = 0; i < UP_COUNT; i++) {
    const b = UP_FROM + i * UP_STEP;
    const { f, u: want } = rawCamera(b).basis;
    const s = cameraSpace(b);
    if (i === 0 || (b >= EYE_ENTRY && b - UP_STEP < EYE_ENTRY)) {
      up = want;
      rate = 0;
    } else if (s > space) up = xform(PORTALS[space].b.basis, xform(invB(PORTALS[space].a.basis), up));
    space = s;
    const along = up[0] * f[0] + up[1] * f[1] + up[2] * f[2];
    const carry = norm(sub(up, mul(f, along)));
    const side = cross(f, carry);
    const off = Math.atan2(want[0] * side[0] + want[1] * side[1] + want[2] * side[2], want[0] * carry[0] + want[1] * carry[1] + want[2] * carry[2]);
    rate += clamp(clamp(off * 7, -ROLL_MAX, ROLL_MAX) - rate, -ROLL_ACC * dt, ROLL_ACC * dt);
    up = norm(add(mul(carry, Math.cos(rate * dt)), mul(side, Math.sin(rate * dt))));
    out.set(up, i * 3);
  }
  return out;
})();
export function camera(b: number): CamShot {
  const c = rawCamera(b);
  // In the seat the view belongs to the ship.
  const free = smooth(104.8, 104.95, b) * (1 - smooth(151.15, 151.36, b));
  if (free <= 0) return c;
  const x = clamp((b - UP_FROM) / UP_STEP, 0, UP_COUNT - 1.001);
  const i = Math.floor(x);
  const b0 = UP_FROM + i * UP_STEP, b1 = b0 + UP_STEP;
  // Never blend across a portal or the pupil.
  const cut = cameraSpace(b0) !== cameraSpace(b1) || (b0 < EYE_ENTRY && b1 >= EYE_ENTRY);
  const after = cameraSpace(b) === cameraSpace(b1) && (b >= EYE_ENTRY) === (b1 >= EYE_ENTRY);
  const k = cut ? (after ? 1 : 0) : x - i;
  const { f, u } = c.basis;
  const at = (n: number): number => mix(u[n], mix(upTrack[i * 3 + n], upTrack[i * 3 + 3 + n], k), free);
  const r = norm(cross([at(0), at(1), at(2)], f));
  return { ...c, basis: { r, u: cross(f, r), f } };
}
/** True while the camera sits in the pilot's seat. */
export const inCockpit = (b: number): boolean => b < 105.0 || b > SEAT_FROM;
