# bboxy450-wasm

Run a wasm artifact ("cartridge") in a sandbox, one frame at a time. It draws, reads input and
talks over the ports its host grants; the host owns its state bytes.

- **Draws data, not pixels.** A frame returns a list of [`Draw`]s (boxes in a lit world,
  rectangles and text on the screen, a camera, a sky). Any renderer can draw it: a game engine
  on wgpu, a block in the bboxy harness transcript.
- **Ports are the only way out.** `send`/`recv` carry byte messages on named ports, and a
  cartridge has exactly the ports its host granted. The host plumbs them: ACP to another
  harness, a network socket, a file. Nothing else reaches the outside.
- **The world is bytes the host can hold.** A cartridge keeps its world in one pointer-free
  block (`state()`, `state_size()`). The host copies it to rewind, to remember a block, and to
  swap new code under a running world.
- **Bounded.** Memory is capped, and a call that runs too long is stopped (epoch deadline); the
  host stays responsive.
- **One picture everywhere.** Feature `render` adds `render::Renderer`: wgpu draws a frame's
  `Draw`s in one pass (lit, fogged boxes with depth; rectangles and 5x7 text on top; 4x
  multisampled) into a window, a texture or an RGBA picture. `render::still` runs an artifact
  with no ports for a few frames and returns its picture: an `application/wasm` artifact in a
  bboxy document shows as that still.
- **A finish to choose.** A [`Look`] draws the world as "3D pixel art": small and in high dynamic
  range, lit by a hemisphere, a sun with shadows and up to 16 point lights, then tilt-shift, bloom,
  tone, a few dithered colour levels and hard pixels (`src/post.wgsl`). Ground boxes (`glow` < 0)
  are lit as their top on every side, so a field of them reads as one surface.
- **Everywhere.** On macOS wasmtime compiles the artifact to machine code with Cranelift. On iOS,
  where apps may not make memory executable, it compiles to Pulley bytecode and interprets it.

**The web host** is `web/bboxy.js`: the browser runs the cartridge with its own WebAssembly, and this
one file gives it the same imports and draws the same picture in WebGL2 (`play(canvas, url)`). The
[Lanternkit arcade](https://bboxy450.github.io/lanternkit/) runs every game with it.

The ABI is the table at the top of `src/lib.rs`. A Rust cartridge depends on this crate with
`default-features = false`, builds for `wasm32-unknown-unknown`, and uses `bboxy450_wasm::guest`.
`cargo test` runs the host against hand-written WAT cartridges;
`cargo test --features render` adds the renderer's pixel checks (they say SKIPPED on a machine with no GPU).

`cargo test --features pulley` runs the same tests on the Pulley interpreter iOS uses.

Born in [bboxy450-singularity](https://github.com/bboxy450/bboxy450-singularity), where it shows
`application/wasm` artifacts inside bboxy documents. Licensed under the bboxy450 Software License
1.0-Draft ([LICENSE](LICENSE)); see [ATTRIBUTION.md](ATTRIBUTION.md) for how to credit reuse.
