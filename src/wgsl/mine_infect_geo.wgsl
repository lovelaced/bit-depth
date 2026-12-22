// Shapes for scenes 2 and 3: the breathing panel and the eyes that doors turn into. Included by mine_core.

/** How far the breathing panel stands out from its wall at route distance s, w across the wall. */
fn panelSwell(s: f32, w: f32) -> f32 {
  let x = abs(s - U.breatheAt) / max(U.panel.x, 0.01); let y = abs(w - U.panel.y) / max(U.panel.z, 0.01);
  if (x >= 1.0 || y >= 1.0) { return 0.0; }
  // A pillow: flat on top, falling to nothing exactly at the plate's own rim.
  let k = (1.0 - x * x * x) * (1.0 - y * y * y);
  return smoothstep(0.0, 0.75, k);
}

const EYE_R = 4.6;   // radius of the ball
const EYE_C = 3.1;   // how far its center sits behind the door plane
/** Where on the ball the pupil points, as a unit vector. z is toward the viewer. */
fn eyeDir(open: f32) -> vec3f { return normalize(vec3f(U.look.xy * (1.0 - open), 1.0)); }
/** Upper and lower lid edge at x. Both retreat as the pupil opens to let us through. */
fn eyeLids(x: f32, open: f32) -> vec2f {
  let c = 1.0 - (x * x) / 13.0; let shut = U.look.z;
  let up = mix(mix(2.45, -0.42, shut), 4.6, open); let lo = mix(mix(2.0, 0.46, shut), 4.6, open);
  return vec2f(up * c + 0.12 * sin(x * 1.3) * (1.0 - shut), -lo * c);
}
/** Distance and part (0 socket, 1 ball, 2 lid) of an eye in a door frame. k: door height / 7 m. Looks both ways. */
fn eyeD(q0: vec2f, along0: f32, open: f32, k: f32) -> vec2f {
  let q = q0 / k; let a = abs(along0) / k; let r = length(q);
  let b = length(vec3f(q, a + EYE_C));
  var o = vec2f(b - EYE_R, 1.0);
  let lid = eyeLids(q.x, open); let gap = min(lid.x - q.y, q.y - lid.y);
  let shell = max(b - EYE_R - 0.26 - 0.10 * smoothstep(0.35, 0.0, abs(gap + 0.22)), gap * 0.75);
  if (shell < o.x) { o = vec2f(shell, 2.0); }
  let socket = max(a - 0.34 - 0.5 * smoothstep(4.9, 3.3, r), 3.15 - r);
  if (socket < o.x) { o = vec2f(socket, 0.0); }
  if (open > 0.0) { o.x = max(o.x, open * 3.75 - length(q - eyeDir(open).xy * EYE_R * (1.0 - open))); }
  return vec2f(o.x * k * 0.86, o.y);
}
