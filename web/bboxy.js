// Copyright 2026 Boxy (bboxy450) and contributors.
// SPDX-License-Identifier: LicenseRef-bboxy450-Software-License-1.0-Draft
// Project: bboxy450-wasm — https://github.com/bboxy450/bboxy450-wasm
// License: https://github.com/bboxy450/bboxy450-wasm/blob/main/LICENSE
// Credit copied/adapted/translated reuse accurately; independent inspiration credit requested.
// Policy: https://github.com/bboxy450/bboxy450-wasm/blob/main/ATTRIBUTION.md

// The web host for bboxy450-wasm artifacts. The browser runs the cartridge with its own WebAssembly; this
// file provides the same "bboxy" imports as the native host (src/host.rs) and draws the frame the same way
// as src/render.rs + src/render.wgsl + src/post.wgsl, in WebGL2: lit, fogged boxes with depth (or, under a
// Look, lit in HDR and finished: tilt-shift, bloom, tone, dither, hard pixels), then rectangles and 5x7 text.
//
//   import { play } from './bboxy.js'
//   const game = await play(canvas, 'cart.wasm', { ports: ['chat'] })
//   game.port('chat').inbox.push(bytes); game.swap(newBytes); game.stop()
//
// Differences from native, on purpose: no call deadline (a browser tab is its own sandbox) and translucent
// rectangles blend in sRGB, not linear light.

const KEYS = { Enter: 13, Escape: 27, ' ': 32, ArrowLeft: 256, ArrowRight: 257, ArrowUp: 258, ArrowDown: 259, Shift: 260, Backspace: 261, Tab: 262 };
const GLYPHS = new Uint8Array([0,0,0,0,0,0,0,95,0,0,0,7,0,7,0,20,127,20,127,20,36,42,127,42,18,35,19,8,100,98,54,73,85,34,80,0,5,3,0,0,0,28,34,65,0,0,65,34,28,0,8,42,28,42,8,8,8,62,8,8,0,80,48,0,0,8,8,8,8,8,0,96,96,0,0,32,16,8,4,2,62,81,73,69,62,0,66,127,64,0,66,97,81,73,70,33,65,69,75,49,24,20,18,127,16,39,69,69,69,57,60,74,73,73,48,1,113,9,5,3,54,73,73,73,54,6,73,73,41,30,0,54,54,0,0,0,86,54,0,0,8,20,34,65,0,20,20,20,20,20,0,65,34,20,8,2,1,81,9,6,50,73,121,65,62,126,17,17,17,126,127,73,73,73,54,62,65,65,65,34,127,65,65,34,28,127,73,73,73,65,127,9,9,1,1,62,65,65,81,50,127,8,8,8,127,0,65,127,65,0,32,64,65,63,1,127,8,20,34,65,127,64,64,64,64,127,2,4,2,127,127,4,8,16,127,62,65,65,65,62,127,9,9,9,6,62,65,81,33,94,127,9,25,41,70,70,73,73,73,49,1,1,127,1,1,63,64,64,64,63,31,32,64,32,31,127,32,24,32,127,99,20,8,20,99,3,4,120,4,3,97,81,73,69,67,0,127,65,65,0,2,4,8,16,32,0,65,65,127,0,4,2,1,2,4,64,64,64,64,64,0,1,2,4,0,32,84,84,84,120,127,72,68,68,56,56,68,68,68,32,56,68,68,72,127,56,84,84,84,24,8,126,9,1,2,8,84,84,84,60,127,8,4,4,120,0,68,125,64,0,32,64,68,61,0,127,16,40,68,0,0,65,127,64,0,124,4,24,4,120,124,8,4,4,120,56,68,68,68,56,124,20,20,20,8,8,20,20,24,124,124,8,4,4,8,72,84,84,84,32,4,63,68,64,32,60,64,64,32,124,28,32,64,32,28,60,64,48,64,60,68,40,16,40,68,12,80,80,80,60,68,100,84,76,68,0,8,54,65,0,0,0,127,0,0,0,65,54,8,0,2,1,2,4,2]);

/** Lay out text as rectangles: the host's one font, five columns a letter, bit 0 at the top. */
function layout(s, x, y, px, out) {
  let cx = x, cy = y;
  for (const ch of s) {
    if (ch === '\n') { cx = x; cy += px * 9; continue; }
    let g = ch.codePointAt(0) - 32;
    if (g < 0 || g >= 95) g = 31;
    for (let col = 0; col < 5; col++) {
      const bits = GLYPHS[g * 5 + col];
      let row = 0;
      while (row < 7) {
        if (!((bits >> row) & 1)) { row++; continue; }
        const start = row;
        while (row < 7 && (bits >> row) & 1) row++;
        out(cx + col * px, cy + start * px, px, (row - start) * px);
      }
    }
    cx += px * 6;
  }
}
const lin = (rgb) => [((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255].map((c) => Math.pow(c, 2.2));
// Under a Look colours go to linear light by the exact sRGB curve (as three.js does).
const linExact = (rgb) => [((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255].map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
// The fields of a Look (src/lib.rs), in order, and their defaults.
const LOOK = ['lines', 0, 'exposure', 1, 'saturation', 1.08, 'vignette', 0.5, 'levels', 20, 'bloom', 1, 'blur', 1, 'focus', 4.8, 'grain', 0.2, 'grainCells', 16, 'film', 0.028, 'faces', 1,
  'skyRgb', 0x7890d8, 'groundRgb', 0x1c1826, 'hemi', 0.8, 'sunRgb', 0xa9bcff, 'sun', 1.5, 'sunX', -0.42, 'sunY', 0.9, 'sunZ', 0.27, 'shadow', 0];

/** What one frame drew. */
class Frame {
  constructor() { this.boxes = []; this.rects = []; this.sky = 0x05050a; this.cam = [0, 0, 0, 0.6, 0.75, 14, 40]; this.lights = []; this.look = null; }
}

/** The bboxy section of a wasm module, as an object. */
export function meta(module) {
  const s = WebAssembly.Module.customSections(module, 'bboxy')[0];
  if (!s) return {};
  try { return JSON.parse(new TextDecoder().decode(s)); } catch { return {}; }
}

/** Run the artifact at `src` (a URL or bytes) in `canvas`. Returns { stop, swap, port, state, meta }. */
export async function play(canvas, src, opts = {}) {
  const bytes = typeof src === 'string' ? new Uint8Array(await (await fetch(src)).arrayBuffer()) : src;
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) throw new Error('this browser has no WebGL2');
  const draw = renderer(gl);
  const ports = new Map((opts.ports || []).map((p) => [p, { inbox: [], outbox: [] }]));
  const input = { t: 0, w: 1, h: 1, x: 0, y: 0, down: 0, tap: 0, keys: new Set() };
  let cur = input; // this frame's input: the keyboard and pointer with the pad folded in
  let frame = new Frame(), inst = null, mem = null, info = {};
  const utf8 = new TextDecoder();
  const view = () => new DataView(mem.buffer);
  const str = (p, n) => utf8.decode(new Uint8Array(mem.buffer, p, n));
  const imports = { bboxy: {
    box: (x, y, z, w, h, d, rgb, glow) => frame.boxes.push(x, y, z, w, h, d, rgb, glow, 0),
    box_yaw: (x, y, z, w, h, d, rgb, glow, yaw) => frame.boxes.push(x, y, z, w, h, d, rgb, glow, yaw),
    light: (x, y, z, rgb, power, range, decay) => { if (frame.lights.length < 16) frame.lights.push([x, y, z, rgb, power, range, decay]); },
    look: (p, n) => {
      const v = view(), l = {};
      for (let k = 0; k < LOOK.length / 2; k++) l[LOOK[k * 2]] = k * 4 + 4 <= n ? v.getFloat32(p + k * 4, true) : LOOK[k * 2 + 1];
      frame.look = l.lines > 0 ? l : null;
    },
    rect: (x, y, w, h, rgb, a) => frame.rects.push(x, y, w, h, ...lin(rgb), a),
    text: (x, y, p, n, size, rgb, a) => { const c = lin(rgb); layout(str(p, n), x, y, size, (rx, ry, rw, rh) => frame.rects.push(rx, ry, rw, rh, c[0], c[1], c[2], a)); },
    camera: (x, y, z, yaw, pitch, dist, fov) => { frame.cam = [x, y, z, yaw, pitch, dist, fov]; },
    sky: (rgb) => { frame.sky = rgb; },
    log: (p, n) => (opts.log || console.log)(str(p, n)),
    input: (p) => {
      const v = view();
      v.setFloat64(p, cur.t, true);
      [cur.w, cur.h, cur.x, cur.y].forEach((f, k) => v.setFloat32(p + 8 + k * 4, f, true));
      v.setUint32(p + 24, cur.down, true);
      v.setUint32(p + 28, cur.tap, true);
    },
    key: (code) => (cur.keys.has(code) ? 1 : 0),
    send: (pp, pl, mp, ml) => {
      const port = ports.get(str(pp, pl));
      if (!port) return -1;
      if (port.outbox.length >= 256) return -2;
      port.outbox.push(new Uint8Array(mem.buffer, mp, ml).slice());
      return 0;
    },
    recv: (pp, pl, bp, cap) => {
      const port = ports.get(str(pp, pl));
      if (!port) return -1;
      const msg = port.inbox[0];
      if (!msg) return -2;
      if (msg.length > cap) return -3 - msg.length;
      new Uint8Array(mem.buffer, bp, msg.length).set(port.inbox.shift());
      return msg.length;
    },
  } };
  async function load(b, keep) {
    const module = await WebAssembly.compile(b);
    const next = await WebAssembly.instantiate(module, imports);
    const old = keep && inst ? state() : null;
    inst = next; mem = inst.exports.memory; info = meta(module);
    inst.exports.init?.();
    if (old && !setState(old)) return 'fresh';
    return old ? 'kept' : 'new';
  }
  function state() {
    const e = inst.exports;
    if (!e.state || !e.state_size) return null;
    return new Uint8Array(mem.buffer, e.state(), e.state_size()).slice();
  }
  function setState(b) {
    const e = inst.exports;
    if (!e.state || e.state_size() !== b.length) return false;
    new Uint8Array(mem.buffer, e.state(), b.length).set(b);
    return true;
  }
  await load(bytes, false);

  // Input: points are CSS pixels from the top left.
  const at = (e) => { const r = canvas.getBoundingClientRect(); input.x = e.clientX - r.left; input.y = e.clientY - r.top; };
  const on = (t, n, f, o) => { t.addEventListener(n, f, o); return () => t.removeEventListener(n, f, o); };
  const off = [
    on(canvas, 'pointerdown', (e) => { at(e); input.down = 1; input.tap = 1; canvas.setPointerCapture?.(e.pointerId); e.preventDefault(); }),
    on(canvas, 'pointermove', (e) => { at(e); padPointer = false; }),
    on(canvas, 'pointerup', (e) => { at(e); input.down = 0; }),
    on(window, 'keydown', (e) => {
      const k = KEYS[e.key] ?? (e.key.length === 1 ? e.key.toLowerCase().charCodeAt(0) : null);
      if (k == null || e.metaKey || e.ctrlKey) return;
      input.keys.add(k);
      if (k >= 256 || k === 32 || k === 261 || k === 262) e.preventDefault();
    }),
    on(window, 'keyup', (e) => { const k = KEYS[e.key] ?? (e.key.length === 1 ? e.key.toLowerCase().charCodeAt(0) : null); input.keys.delete(k); }),
    on(window, 'blur', () => input.keys.clear()),
  ];

  // A game pad, folded in as Input::pad does in the Rust hosts: buttons are keys 512 + n (W3C standard
  // layout), the left stick and the cross are the arrows, the right stick moves the pointer, A holds it down.
  let padWas = { buttons: 0, axes: [0, 0, 0, 0] }, padPointer = false;
  function readPad() {
    for (const g of navigator.getGamepads?.() ?? []) {
      if (!g || !g.connected) continue;
      let buttons = 0;
      g.buttons.forEach((b, n) => { if (n < 17 && (b.pressed || b.value > 0.5)) buttons |= 1 << n; });
      return { buttons, axes: [0, 1, 2, 3].map((k) => g.axes[k] ?? 0) };
    }
    return { buttons: 0, axes: [0, 0, 0, 0] };
  }
  function foldPad(i, p, was, dt) {
    const held = (n) => (p.buttons >> n) & 1;
    for (let n = 0; n < 17; n++) if (held(n)) i.keys.add(512 + n);
    const [lx, ly, rx, ry] = p.axes;
    if (lx < -0.5 || held(14)) i.keys.add(256);
    if (lx > 0.5 || held(15)) i.keys.add(257);
    if (ly < -0.5 || held(12)) i.keys.add(258);
    if (ly > 0.5 || held(13)) i.keys.add(259);
    if (held(0)) { i.down = 1; if (!(was.buttons & 1)) i.tap = 1; }
    const lean = Math.hypot(rx, ry);
    if (lean <= 0.15) return false;
    const v = (Math.min(1, (lean - 0.15) / 0.85) ** 2 * Math.max(i.w, i.h) * dt) / lean;
    i.x = Math.min(i.w, Math.max(0, i.x + rx * v));
    i.y = Math.min(i.h, Math.max(0, i.y + ry * v));
    return true;
  }
  // Where the pad's pointer is, while it is the pad that moves it: a small cross.
  function mark(f, x, y) {
    for (const [o, c] of [[1, lin(0x0a0806)], [0, lin(0xfff4d6)]]) f.rects.push(x - 9 - o, y - 2 - o, 18 + 2 * o, 4 + 2 * o, ...c, 0.9, x - 2 - o, y - 9 - o, 4 + 2 * o, 18 + 2 * o, ...c, 0.9);
  }

  // Hold Backspace to rewind: the host keeps the last ten seconds of worlds.
  const rewind = [];
  let last = performance.now(), raf = 0, stopped = false;
  function tick(now) {
    if (stopped) return;
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    input.w = cw; input.h = ch; input.t += dt;
    const pad = readPad();
    cur = { ...input, keys: new Set(input.keys) };
    if (foldPad(cur, pad, padWas, dt)) padPointer = true;
    padWas = pad; input.x = cur.x; input.y = cur.y;
    const back = cur.keys.has(261);
    if (back) for (let k = 0; k < 2 && rewind.length; k++) setState(rewind.pop());
    frame = new Frame();
    try { inst.exports.frame(back ? 0 : dt); } catch (e) { opts.onerror?.(e); console.error(e); stopped = true; return; }
    if (!back) { const s = state(); if (s) { rewind.push(s); if (rewind.length > 600) rewind.shift(); } }
    input.tap = 0;
    if (padPointer) mark(frame, cur.x, cur.y);
    draw(frame, canvas.width, canvas.height, dpr);
    opts.onframe?.(frame);
    raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);
  return {
    get meta() { return info; },
    port: (name) => ports.get(name),
    state, setState,
    /** New code under the running world: 'kept' when its shape still fits, else 'fresh'. */
    swap: (b) => load(b, true),
    stop() { stopped = true; cancelAnimationFrame(raf); off.forEach((f) => f()); },
  };
}

// --- the renderer: the same pictures as src/render.wgsl and src/post.wgsl ----------------------------------------
const BOX_VS = `#version 300 es
layout(location=0) in vec3 corner; layout(location=1) in vec3 normal;
layout(location=2) in vec3 pos; layout(location=3) in vec3 size; layout(location=4) in vec4 color; layout(location=5) in float yaw;
uniform mat4 vp;
out vec3 c; out vec3 n; out vec3 w; out float glow; out vec3 local; out vec3 face;
void main() {
  vec3 l = vec3(corner.x - 0.5, corner.y, corner.z - 0.5) * size;
  float cs = cos(yaw), sn = sin(yaw);
  vec3 p = pos + vec3(l.x * cs + l.z * sn, l.y, -l.x * sn + l.z * cs);
  gl_Position = vp * vec4(p, 1.0); c = color.rgb; w = p; glow = color.a;
  n = vec3(normal.x * cs + normal.z * sn, normal.y, -normal.x * sn + normal.z * cs); face = normal; local = l + size * 7.31;
}`;
// The depth of the world from the sun. Glowing boxes cast no shadow.
const SHADOW_VS = `#version 300 es
layout(location=0) in vec3 corner; layout(location=2) in vec3 pos; layout(location=3) in vec3 size; layout(location=4) in vec4 color; layout(location=5) in float yaw;
uniform mat4 lightVp;
void main() {
  if (color.a > 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec3 l = vec3(corner.x - 0.5, corner.y, corner.z - 0.5) * size;
  float cs = cos(yaw), sn = sin(yaw);
  gl_Position = lightVp * vec4(pos + vec3(l.x * cs + l.z * sn, l.y, -l.x * sn + l.z * cs), 1.0);
}`;
const SHADOW_FS = `#version 300 es
precision mediump float;
void main() {}`;
const BOX_FS = `#version 300 es
precision highp float;
in vec3 c; in vec3 n; in vec3 w; in float glow; in vec3 local; in vec3 face;
uniform vec3 eye; uniform vec3 fog; uniform vec2 range;
uniform vec4 fwd; uniform vec3 sky; uniform vec3 ground; uniform vec3 sun; uniform vec3 sunDir; uniform vec4 grain;
uniform vec4 lpos[16]; uniform vec4 lcol[16];
uniform mat4 lightVp; uniform vec4 shadow; uniform highp sampler2DShadow shadowMap;
out vec4 o;
// How much of the sun reaches w (facing n): nine filtered looks around it in the shadow map (PCF).
float sunlit(vec3 w, vec3 n) {
  if (shadow.x < 0.5) return 1.0;
  vec4 p = lightVp * vec4(w + n * shadow.w, 1.0);
  vec3 q = p.xyz * 0.5 + 0.5;
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  float s = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += texture(shadowMap, vec3(q.xy + vec2(x, y) * shadow.y, q.z - shadow.z));
  return s / 9.0;
}
float hash13(vec3 q) { vec3 p = fract(q * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float faceShade(vec3 f) { if (f.y > 0.5) return 1.1; if (f.y < -0.5) return 0.6; if (f.x > 0.5) return 0.92; if (f.x < -0.5) return 0.86; if (f.z > 0.5) return 1.0; return 0.8; }
void main() {
  if (fwd.w > 0.5) {
    float depth = dot(w - eye, fwd.xyz);
    if (glow > 0.0) { o = vec4(c * glow, depth); return; }
    // glow < 0 is ground: a column of land lit as its top on every side, its grain laid in world space
    bool isGround = glow < 0.0;
    vec3 fc = isGround ? vec3(0.0, 1.0, 0.0) : face;
    vec3 albedo = c;
    if (grain.z > 0.5) albedo *= faceShade(fc);
    vec3 gp = (isGround ? w : local) - fc * 0.01;
    float g = hash13(floor(gp * grain.y)) * 0.65 + hash13(floor(gp * grain.y * 0.25) + 7.0) * 0.35;
    albedo *= 1.0 + (g - 0.5) * grain.x * 2.0;
    vec3 nn = isGround ? fc : normalize(n);
    vec3 irr = mix(ground, sky, 0.5 * nn.y + 0.5) + sun * max(dot(nn, sunDir), 0.0) * sunlit(w, nn);
    for (int k = 0; k < 16; k++) {
      if (float(k) >= grain.w) break;
      vec3 d = lpos[k].xyz - w; float dist = length(d);
      float cut = clamp(1.0 - pow(dist / lpos[k].w, 4.0), 0.0, 1.0);
      float att = cut * cut / max(pow(dist, lcol[k].w), 0.01);
      irr += lcol[k].rgb * att * max(dot(nn, d / max(dist, 1e-4)), 0.0);
    }
    o = vec4(albedo * irr * 0.3183099, depth);
    return;
  }
  vec3 s = normalize(vec3(0.45, 1.0, 0.3));
  vec3 nn = glow < 0.0 ? vec3(0.0, 1.0, 0.0) : normalize(n);
  float lit = 0.38 + 0.72 * max(dot(nn, s), 0.0) + 0.08 * nn.z;
  vec3 col = c * lit;
  if (glow > 0.0) col = c * (1.0 + glow);
  float f = clamp((distance(w, eye) - range.x) / max(range.y - range.x, 0.001), 0.0, 1.0);
  o = vec4(pow(clamp(mix(col, fog, f * f), 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;
const RECT_VS = `#version 300 es
layout(location=0) in vec2 corner; layout(location=1) in vec4 rect; layout(location=2) in vec4 color;
uniform vec2 screen;
out vec4 c;
void main() {
  vec2 px = rect.xy + corner * rect.zw;
  gl_Position = vec4(px.x / screen.x * 2.0 - 1.0, 1.0 - px.y / screen.y * 2.0, 0.0, 1.0);
  c = color;
}`;
const RECT_FS = `#version 300 es
precision highp float;
in vec4 c; out vec4 o;
void main() { o = vec4(pow(c.rgb, vec3(1.0 / 2.2)), c.a); }`;
// The finishing passes (src/post.wgsl), each a full-screen triangle.
const POST_VS = `#version 300 es
out vec2 uv;
void main() { float x = float(gl_VertexID == 1) * 4.0 - 1.0, y = float(gl_VertexID == 2) * 4.0 - 1.0; gl_Position = vec4(x, y, 0.0, 1.0); uv = vec2(x, y) * 0.5 + 0.5; }`;
const POST_HEAD = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D ta; uniform sampler2D tb; uniform sampler2D tc;
uniform vec2 px; uniform vec2 dir; uniform vec4 dof; uniform vec4 look; uniform vec2 tex; uniform vec2 outSize; uniform vec4 misc;
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float coc(float d) { return clamp((abs(d - dof.x) - dof.y) / dof.z, 0.0, 1.0) * dof.w; }
vec3 tone(vec3 x) { x = max(x, 0.0); return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
`;
const POST = {
  dof: `void main() {
  vec4 s0 = texture(ta, uv); float c0 = coc(s0.a);
  vec3 sum = s0.rgb; float tot = 1.0;
  if (c0 > 0.4) {
    float a = bayer4(gl_FragCoord.xy) * 6.2831853;
    for (int i = 0; i < 20; i++) {
      a += 2.39996323; float r = sqrt((float(i) + 0.5) / 20.0) * c0;
      vec4 s = texture(ta, uv + vec2(cos(a), sin(a)) * r * px);
      float w = 0.25 + coc(s.a);
      sum += min(s.rgb, vec3(6.0)) * w; tot += w;
    }
  }
  o = vec4(sum / tot, 1.0);
}`,
  bright: `void main() {
  vec3 c = (texture(ta, uv - px * 0.5).rgb + texture(ta, uv + px * vec2(0.5, -0.5)).rgb + texture(ta, uv + px * vec2(-0.5, 0.5)).rgb + texture(ta, uv + px * 0.5).rgb) * 0.25;
  float l = max(c.r, max(c.g, c.b));
  o = vec4(min(c * smoothstep(0.85, 2.2, l), vec3(16.0)), 1.0);
}`,
  blur: `void main() {
  vec3 c = texture(ta, uv).rgb * 0.227027;
  c += (texture(ta, uv + dir * 1.3846).rgb + texture(ta, uv - dir * 1.3846).rgb) * 0.316216;
  c += (texture(ta, uv + dir * 3.2308).rgb + texture(ta, uv - dir * 3.2308).rgb) * 0.070270;
  o = vec4(c, 1.0);
}`,
  comp: `void main() {
  vec3 c = texture(ta, uv).rgb + (texture(tb, uv).rgb * 0.30 + texture(tc, uv).rgb * 0.55) * misc.z;
  c *= look.x;
  float vig = smoothstep(1.05, 0.25, length((uv - 0.5) * vec2(1.15, 1.0)) * 1.3);
  c *= mix(1.0 - look.z, 1.0, vig);
  c = tone(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, look.y);
  c += vec3(0.008, 0.012, 0.026) * (1.0 - smoothstep(0.0, 0.25, l));
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  c = floor(c * look.w + bayer8(gl_FragCoord.xy)) / look.w;
  o = vec4(c, 1.0);
}`,
  up: `void main() {
  vec2 p = uv * tex, scale = max(outSize / tex, vec2(1.0));
  vec2 f = clamp((fract(p) - 0.5) * scale, -0.5, 0.5) + 0.5;
  vec3 c = texture(ta, (floor(p) + f) / tex).rgb;
  c += (hash12(gl_FragCoord.xy + misc.x) - 0.5) * misc.y * (1.0 - dot(c, vec3(0.333)) * 0.6);
  o = vec4(c, 1.0);
}`,
};

function renderer(gl) {
  const prog = (vs, fs) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(t);
      gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  };
  const boxes = prog(BOX_VS, BOX_FS), rects = prog(RECT_VS, RECT_FS), shadows = prog(SHADOW_VS, SHADOW_FS);
  // the sun's shadow map: 2048 texels a side, compared as it is read (texture unit 3)
  const SHADOW = 2048, shadowTex = gl.createTexture(), shadowFb = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const posts = Object.fromEntries(Object.entries(POST).map(([k, f]) => [k, prog(POST_VS, POST_HEAD + f)]));
  const hdrOk = !!gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('OES_texture_float_linear');
  const cube = [];
  for (let axis = 0; axis < 3; axis++) for (const side of [0, 1]) {
    const nrm = [0, 0, 0]; nrm[axis] = side * 2 - 1;
    const a = (axis + 1) % 3, b = (axis + 2) % 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { const p = [0, 0, 0]; p[axis] = side; p[a] = u; p[b] = v; cube.push(...p, ...nrm); }
  }
  const buf = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); return b; };
  const cubeBuf = buf(cube), quadBuf = buf([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  const boxInst = gl.createBuffer(), rectInst = gl.createBuffer();
  const attr = (loc, size, stride, off, div) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(loc, div); };
  const boxVao = gl.createVertexArray();
  gl.bindVertexArray(boxVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, cubeBuf); attr(0, 3, 24, 0, 0); attr(1, 3, 24, 12, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, boxInst); attr(2, 3, 44, 0, 1); attr(3, 3, 44, 12, 1); attr(4, 4, 44, 24, 1); attr(5, 1, 44, 40, 1);
  const rectVao = gl.createVertexArray();
  gl.bindVertexArray(rectVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); attr(0, 2, 8, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, rectInst); attr(1, 4, 32, 0, 1); attr(2, 4, 32, 16, 1);
  const emptyVao = gl.createVertexArray();
  gl.bindVertexArray(null);
  const u = (p, n) => gl.getUniformLocation(p, n);

  // The small pictures a Look draws through, made again when the screen's size changes.
  let rt = null, frames = 0;
  const target = (w, h, hdr, nearest, depth) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, hdr ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    const f = nearest ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (depth) { const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, fb, w, h };
  };
  const targets = (iw, ih) => ({ scene: target(iw, ih, true, true, true), dof: target(iw, ih, true), a: target(iw >> 1, ih >> 1, true), a2: target(iw >> 1, ih >> 1, true), b: target(iw >> 2, ih >> 2, true), b2: target(iw >> 2, ih >> 2, true), final: target(iw, ih, false) });
  const pass = (name, from, to, set) => {
    const p = posts[name];
    gl.useProgram(p);
    from.forEach((t, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.uniform1i(u(p, ['ta', 'tb', 'tc'][k]), k); });
    set?.(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null);
    gl.viewport(0, 0, to ? to.w : set.w, to ? to.h : set.h);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  return function draw(f, w, h, scale) {
    const L = hdrOk ? f.look : null, toLin = L ? linExact : lin;
    const [tx, ty, tz, yaw, pitch, dist, fov] = f.cam;
    // Orthographic (fov 0): the eye stands well back, and `dist` is the height of the view.
    const back = fov > 0 ? dist : 72;
    const eye = [tx + back * Math.cos(pitch) * Math.sin(yaw), ty + back * Math.sin(pitch), tz + back * Math.cos(pitch) * Math.cos(yaw)];
    const proj = fov > 0 ? perspective((fov * Math.PI) / 180, w / h, 0.1, dist * 6 + 50) : ortho((dist / 2) * (w / h), dist / 2, 1, 200);
    const vp = mul(proj, lookAt(eye, [tx, ty, tz]));
    const fl = Math.hypot(tx - eye[0], ty - eye[1], tz - eye[2]) || 1, fwd = [(tx - eye[0]) / fl, (ty - eye[1]) / fl, (tz - eye[2]) / fl];
    const sky = toLin(f.sky);
    const nb = f.boxes.length / 9;
    if (nb) {
      const data = new Float32Array(nb * 11);
      for (let k = 0; k < nb; k++) {
        const s = k * 9, d = k * 11, c = toLin(f.boxes[s + 6]);
        for (let j = 0; j < 6; j++) data[d + j] = f.boxes[s + j];
        data[d + 6] = c[0]; data[d + 7] = c[1]; data[d + 8] = c[2]; data[d + 9] = f.boxes[s + 7]; data[d + 10] = f.boxes[s + 8];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, boxInst);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    }
    // the original's moon: 34 units off toward it, looking at what the camera looks at
    let lightVp = null;
    if (L && L.shadow > 0 && nb) {
      const sl = Math.hypot(L.sunX, L.sunY, L.sunZ) || 1, d = [L.sunX / sl, L.sunY / sl, L.sunZ / sl];
      lightVp = mul(ortho(L.shadow, L.shadow, 1, 90), lookAt([tx + d[0] * 34.3, ty + d[1] * 34.3, tz + d[2] * 34.3], [tx, ty, tz]));
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFb);
      gl.viewport(0, 0, SHADOW, SHADOW);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(shadows);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
      gl.uniformMatrix4fv(u(shadows, 'lightVp'), false, lightVp);
      gl.bindVertexArray(boxVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, nb);
    }
    let iw = w, ih = h;
    if (L) {
      const texel = Math.max(2, h / L.lines);
      ih = Math.max(8, Math.round(h / texel)); iw = Math.max(8, Math.round((w * ih) / h));
      if (!rt || rt.w !== w || rt.h !== h || rt.iw !== iw || rt.ih !== ih) rt = { w, h, iw, ih, ...targets(iw, ih) };
      gl.bindFramebuffer(gl.FRAMEBUFFER, rt.scene.fb);
      gl.viewport(0, 0, iw, ih);
      gl.clearColor(sky[0], sky[1], sky[2], 1000);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.clearColor(...sky.map((c) => Math.pow(c, 1 / 2.2)), 1);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (nb) {
      gl.useProgram(boxes);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
      gl.uniformMatrix4fv(u(boxes, 'vp'), false, vp);
      gl.uniform3fv(u(boxes, 'eye'), eye);
      gl.uniform3fv(u(boxes, 'fog'), sky);
      gl.uniform2f(u(boxes, 'range'), dist * 1.15, dist * 3.2);
      gl.uniform4f(u(boxes, 'fwd'), fwd[0], fwd[1], fwd[2], L ? 1 : 0);
      if (L) {
        const k = (rgb, i) => linExact(rgb).map((c) => c * i);
        gl.uniform3fv(u(boxes, 'sky'), k(L.skyRgb, L.hemi));
        gl.uniform3fv(u(boxes, 'ground'), k(L.groundRgb, L.hemi));
        gl.uniform3fv(u(boxes, 'sun'), k(L.sunRgb, L.sun));
        const sl = Math.hypot(L.sunX, L.sunY, L.sunZ) || 1;
        gl.uniform3f(u(boxes, 'sunDir'), L.sunX / sl, L.sunY / sl, L.sunZ / sl);
        gl.uniform4f(u(boxes, 'grain'), L.grain, L.grainCells, L.faces, f.lights.length);
        const lp = new Float32Array(64), lc = new Float32Array(64);
        f.lights.forEach(([x, y, z, rgb, power, range, decay], i) => { const c = linExact(rgb); lp.set([x, y, z, Math.max(range, 0.01)], i * 4); lc.set([c[0] * power, c[1] * power, c[2] * power, decay], i * 4); });
        gl.uniform4fv(u(boxes, 'lpos'), lp); gl.uniform4fv(u(boxes, 'lcol'), lc);
      }
      gl.uniformMatrix4fv(u(boxes, 'lightVp'), false, lightVp || new Float32Array(16));
      gl.uniform4f(u(boxes, 'shadow'), lightVp ? 1 : 0, 1 / SHADOW, 0.0015, 0.03);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, shadowTex); gl.uniform1i(u(boxes, 'shadowMap'), 3);
      gl.bindVertexArray(boxVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, nb);
    }
    if (L) {
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      const px = [1 / iw, 1 / ih];
      pass('dof', [rt.scene], rt.dof, (p) => { gl.uniform2fv(u(p, 'px'), px); gl.uniform4f(u(p, 'dof'), back, L.focus, L.focus * 2.6, ih * 0.016 * L.blur); });
      pass('bright', [rt.dof], rt.a, (p) => gl.uniform2fv(u(p, 'px'), px));
      const blur = (from, to, dx, dy) => pass('blur', [from], to, (p) => gl.uniform2f(u(p, 'dir'), dx, dy));
      blur(rt.a, rt.a2, 1 / rt.a.w, 0); blur(rt.a2, rt.a, 0, 1 / rt.a.h);
      blur(rt.a, rt.b2, 1 / rt.b.w, 0); blur(rt.b2, rt.b, 0, 1 / rt.b.h);
      blur(rt.b, rt.b2, 1.6 / rt.b.w, 0); blur(rt.b2, rt.b, 0, 1.6 / rt.b.h);
      pass('comp', [rt.dof, rt.a, rt.b], rt.final, (p) => { gl.uniform4f(u(p, 'look'), L.exposure, L.saturation, L.vignette, Math.max(1, L.levels)); gl.uniform4f(u(p, 'misc'), 0, 0, L.bloom, 0); });
      frames = (frames + 1) % 997;
      const up = (p) => { gl.uniform2f(u(p, 'tex'), iw, ih); gl.uniform2f(u(p, 'outSize'), w, h); gl.uniform4f(u(p, 'misc'), frames * 7.13, L.film, 0, 0); };
      up.w = w; up.h = h;
      pass('up', [rt.final], null, up);
    }
    const nr = f.rects.length / 8;
    if (nr) {
      const r = new Float32Array(f.rects);
      for (let k = 0; k < r.length; k += 8) { r[k] *= scale; r[k + 1] *= scale; r[k + 2] *= scale; r[k + 3] *= scale; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(rects);
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform2f(u(rects, 'screen'), w, h);
      gl.bindBuffer(gl.ARRAY_BUFFER, rectInst);
      gl.bufferData(gl.ARRAY_BUFFER, r, gl.DYNAMIC_DRAW);
      gl.bindVertexArray(rectVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nr);
    }
    gl.bindVertexArray(null);
  };
}

// Column-major 4x4 matrices: the three a camera needs, as in src/render.rs.
function mul(a, b) { const r = new Float32Array(16); for (let c = 0; c < 4; c++) for (let row = 0; row < 4; row++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + row] * b[c * 4 + k]; r[c * 4 + row] = s; } return r; }
function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  // WebGL clip z runs -1..1 (wgpu's 0..1): the same frustum, its own depth mapping.
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
}
function ortho(hw, hh, near, far) { return new Float32Array([1 / hw, 0, 0, 0, 0, 1 / hh, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1]); }
function lookAt(eye, at) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a) => { const l = Math.hypot(...a) || 1e-6; return a.map((v) => v / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const f = norm(sub(at, eye)), s = norm(cross(f, [0, 1, 0])), u = cross(s, f);
  return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, eye), -dot(u, eye), dot(f, eye), 1]);
}
