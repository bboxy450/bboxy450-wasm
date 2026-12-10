// Copyright 2026 Boxy (bboxy450) and contributors.
// SPDX-License-Identifier: LicenseRef-bboxy450-Software-License-1.0-Draft
// Project: bboxy450-wasm — https://github.com/bboxy450/bboxy450-wasm
// License: https://github.com/bboxy450/bboxy450-wasm/blob/main/LICENSE
// Credit copied/adapted/translated reuse accurately; independent inspiration credit requested.
// Policy: https://github.com/bboxy450/bboxy450-wasm/blob/main/ATTRIBUTION.md

// The web host for bboxy450-wasm artifacts. The browser runs the cartridge with its own WebAssembly; this
// file provides the same "bboxy" imports as the native host (src/host.rs) and draws the frame the same way
// as src/render.rs + src/render.wgsl, in WebGL2: lit, fogged boxes with depth, then rectangles and 5x7 text.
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

/** What one frame drew. */
class Frame {
  constructor() { this.boxes = []; this.rects = []; this.sky = lin(0x05050a); this.cam = [0, 0, 0, 0.6, 0.75, 14, 40]; }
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
  let frame = new Frame(), inst = null, mem = null, info = {};
  const utf8 = new TextDecoder();
  const view = () => new DataView(mem.buffer);
  const str = (p, n) => utf8.decode(new Uint8Array(mem.buffer, p, n));
  const imports = { bboxy: {
    box: (x, y, z, w, h, d, rgb, glow) => frame.boxes.push(x, y, z, w, h, d, ...lin(rgb), glow),
    rect: (x, y, w, h, rgb, a) => frame.rects.push(x, y, w, h, ...lin(rgb), a),
    text: (x, y, p, n, size, rgb, a) => { const c = lin(rgb); layout(str(p, n), x, y, size, (rx, ry, rw, rh) => frame.rects.push(rx, ry, rw, rh, c[0], c[1], c[2], a)); },
    camera: (x, y, z, yaw, pitch, dist, fov) => { frame.cam = [x, y, z, yaw, pitch, dist, fov]; },
    sky: (rgb) => { frame.sky = lin(rgb); },
    log: (p, n) => (opts.log || console.log)(str(p, n)),
    input: (p) => {
      const v = view();
      v.setFloat64(p, input.t, true);
      [input.w, input.h, input.x, input.y].forEach((f, k) => v.setFloat32(p + 8 + k * 4, f, true));
      v.setUint32(p + 24, input.down, true);
      v.setUint32(p + 28, input.tap, true);
    },
    key: (code) => (input.keys.has(code) ? 1 : 0),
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
    on(canvas, 'pointermove', at),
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
    const back = input.keys.has(261);
    if (back) for (let k = 0; k < 2 && rewind.length; k++) setState(rewind.pop());
    frame = new Frame();
    try { inst.exports.frame(back ? 0 : dt); } catch (e) { opts.onerror?.(e); console.error(e); stopped = true; return; }
    if (!back) { const s = state(); if (s) { rewind.push(s); if (rewind.length > 600) rewind.shift(); } }
    input.tap = 0;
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

// --- the renderer: the same pictures as src/render.wgsl --------------------------------------------------------
const BOX_VS = `#version 300 es
layout(location=0) in vec3 corner; layout(location=1) in vec3 normal;
layout(location=2) in vec3 pos; layout(location=3) in vec3 size; layout(location=4) in vec4 color;
uniform mat4 vp;
out vec3 c; out vec3 n; out vec3 w; out float glow;
void main() {
  vec3 p = pos + vec3(corner.x - 0.5, corner.y, corner.z - 0.5) * size;
  gl_Position = vp * vec4(p, 1.0); c = color.rgb; n = normal; w = p; glow = color.a;
}`;
const BOX_FS = `#version 300 es
precision highp float;
in vec3 c; in vec3 n; in vec3 w; in float glow;
uniform vec3 eye; uniform vec3 fog; uniform vec2 range;
out vec4 o;
void main() {
  vec3 sun = normalize(vec3(0.45, 1.0, 0.3));
  float lit = 0.38 + 0.72 * max(dot(n, sun), 0.0) + 0.08 * n.z;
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
  const boxes = prog(BOX_VS, BOX_FS), rects = prog(RECT_VS, RECT_FS);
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
  gl.bindBuffer(gl.ARRAY_BUFFER, boxInst); attr(2, 3, 40, 0, 1); attr(3, 3, 40, 12, 1); attr(4, 4, 40, 24, 1);
  const rectVao = gl.createVertexArray();
  gl.bindVertexArray(rectVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); attr(0, 2, 8, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, rectInst); attr(1, 4, 32, 0, 1); attr(2, 4, 32, 16, 1);
  gl.bindVertexArray(null);
  const u = (p, n) => gl.getUniformLocation(p, n);

  return function draw(f, w, h, scale) {
    const [tx, ty, tz, yaw, pitch, dist, fov] = f.cam;
    const eye = [tx + dist * Math.cos(pitch) * Math.sin(yaw), ty + dist * Math.sin(pitch), tz + dist * Math.cos(pitch) * Math.cos(yaw)];
    const vp = mul(perspective((fov * Math.PI) / 180, w / h, 0.1, dist * 6 + 50), lookAt(eye, [tx, ty, tz]));
    gl.viewport(0, 0, w, h);
    gl.clearColor(...f.sky.map((c) => Math.pow(c, 1 / 2.2)), 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const nb = f.boxes.length / 10;
    if (nb) {
      gl.useProgram(boxes);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
      gl.uniformMatrix4fv(u(boxes, 'vp'), false, vp);
      gl.uniform3fv(u(boxes, 'eye'), eye);
      gl.uniform3fv(u(boxes, 'fog'), f.sky);
      gl.uniform2f(u(boxes, 'range'), dist * 1.15, dist * 3.2);
      gl.bindBuffer(gl.ARRAY_BUFFER, boxInst);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(f.boxes), gl.DYNAMIC_DRAW);
      gl.bindVertexArray(boxVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, nb);
    }
    const nr = f.rects.length / 8;
    if (nr) {
      const r = new Float32Array(f.rects);
      for (let k = 0; k < r.length; k += 8) { r[k] *= scale; r[k + 1] *= scale; r[k + 2] *= scale; r[k + 3] *= scale; }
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
function lookAt(eye, at) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a) => { const l = Math.hypot(...a) || 1e-6; return a.map((v) => v / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const f = norm(sub(at, eye)), s = norm(cross(f, [0, 1, 0])), u = cross(s, f);
  return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, eye), -dot(u, eye), dot(f, eye), 1]);
}
