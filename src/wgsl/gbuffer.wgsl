// What every piece of geometry writes. Nothing here is a color: brightness and ramp numbers only.
//#include "frame"

struct GOut {
  @location(0) lum: vec4f, // r brightness, g glow (feeds bloom), b tint weight 0..1, a view-space distance along the ray
  @location(1) idx: vec4u, // r ramp, g tint ramp (from colored light), b flags, a surface dither 0..255
  @location(2) nrm: vec4f, // rg octahedral normal (camera-local space), b object id 0..1, a line strength 0..1
}
const FLAG_NOFOG = 1u;       // skip fog (cockpit, displays)
const FLAG_ANCHOR = 2u;      // idx.a holds a surface-anchored dither threshold
const FLAG_NOBLOOM = 4u;
const FLAG_NOEDGE = 8u;      // no outline in line-drawing modes
const FLAG_GLASS = 16u;      // cockpit map display: the exit scene is composited here
const FLAG_COCKPIT = 32u;    // excluded from feedback trails
const FLAG_ALT = 64u;        // use palette B

fn octEncode(n: vec3f) -> vec2f {
  let p = n.xy / (abs(n.x) + abs(n.y) + abs(n.z));
  let q = select((1.0 - abs(p.yx)) * select(vec2f(-1.0), vec2f(1.0), p >= vec2f(0.0)), p, n.z >= 0.0);
  return q * 0.5 + 0.5;
}
fn octDecode(e: vec2f) -> vec3f {
  let f = e * 2.0 - 1.0;
  var n = vec3f(f, 1.0 - abs(f.x) - abs(f.y));
  let t = max(-n.z, 0.0);
  n.x += select(t, -t, n.x >= 0.0);
  n.y += select(t, -t, n.y >= 0.0);
  return normalize(n);
}

// Accumulates brightness while remembering which colored light contributed most.
struct Lit { lum: f32, tintLum: f32, tintRamp: u32, }
fn litAdd(l: ptr<function, Lit>, amount: f32, ramp: u32, saturation: f32) {
  (*l).lum += amount;
  let c = amount * saturation;
  if (ramp == (*l).tintRamp) { (*l).tintLum += c; }
  else if (c > (*l).tintLum) { (*l).tintRamp = ramp; (*l).tintLum = c; }
}
fn litWeight(l: Lit) -> f32 { return clamp(l.tintLum / max(l.lum, 1e-5), 0.0, 1.0); }

// Lambert + tight specular from the camera-local light list. Shared by every mesh.
fn lightAt(l: Light, p: vec3f) -> vec2f { // x: attenuated luminance, y unused
  let d = l.pos - p; let r = length(d);
  let win = saturate(1.0 - pow(r / l.range, 4.0));
  var a = l.lum * win * win / (1.0 + r * r * 0.25);
  if (l.cosOuter > -0.999) {
    a *= smoothstep(l.cosOuter, l.cosInner, dot(normalize(p - l.pos), l.dir));
  }
  return vec2f(a, r);
}
fn lightMesh(p: vec3f, n: vec3f, v: vec3f, albedo: f32, gloss: f32) -> Lit { // v: unit vector toward the camera
  var o = Lit(F.ambient * albedo * (0.6 + 0.4 * n.y), 0.0, 255u);
  for (var i = 0u; i < F.lightCount; i++) {
    let l = lights[i]; let a = lightAt(l, p).x;
    if (a < 0.0005) { continue; }
    let L = normalize(l.pos - p); let ndl = max(dot(n, L), 0.0);
    let h = normalize(L + v);
    let sp = pow(max(dot(n, h), 0.0), mix(8.0, 90.0, gloss)) * gloss * 1.6;
    litAdd(&o, a * ndl * (albedo + sp), l.ramp, 0.85);
  }
  return o;
}
