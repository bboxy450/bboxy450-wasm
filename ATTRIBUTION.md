# Respectful Slopping — Source Attribution and Reuse

Project: **bboxy450-wasm**, a sandbox and renderer for wasm artifacts.
Canonical source: https://github.com/bboxy450/bboxy450-wasm
Origin: extracted from bboxy450-singularity (https://github.com/bboxy450/bboxy450-singularity,
`crates/bboxy450-wasm`); the renderer began in Lanternkit, bboxy450's game player.
Copyright 2026 Boxy (bboxy450) and contributors, for their respective contributions.

Policy: https://github.com/bboxy450/bboxy450-wasm/blob/main/ATTRIBUTION.md
License: https://github.com/bboxy450/bboxy450-wasm/blob/main/LICENSE

**Slop respectfully. Keep the credit attached.**

## Terms

The code is offered under **bboxy450 Software License 1.0-Draft**, complete in
[LICENSE](LICENSE). Its source-header identifier is
`LicenseRef-bboxy450-Software-License-1.0-Draft`: a custom draft, not an SPDX-listed
license and not OSI-approved. Cargo packages use `license-file = "LICENSE"`.

Sections 10(a)–(e) make accurate attribution a condition when you reuse this
material, including in internal projects and with automated tools. Section 10(f)
asks for credit for known conceptual inspiration and is expressly nonbinding.

## Keep credit beside the material

When you copy, adapt or translate code from here, put a comment beside it naming
**bboxy450-wasm**, the canonical URL and the file or symbol. Say honestly what you
changed:

```rust
// Adapted from bboxy450-wasm: https://github.com/bboxy450/bboxy450-wasm
// Original source: src/host.rs, Cart::swap
// Changes: describe the actual changes.
// Policy: https://github.com/bboxy450/bboxy450-wasm/blob/main/ATTRIBUTION.md
```

Each source file carries this origin in its header; keep it with any extract.

## What this project took from elsewhere

- `src/render.rs`: the wgpu 30 setup follows bbt-render in bboxy450-singularity.
- `src/font.rs`: the classic public-domain 5x7 terminal font.
- `Look`, `src/post.wgsl`, the lit box shader and its shadows in `src/render.wgsl` and
  `web/bboxy.js`: translated from Lanterndelve's `src/gfx.js` and three.js r170's Lambert and
  shadow maths as Lanterndelve used them (https://github.com/bboxy450/lanterndelve). Lanterndelve's
  look was inspired by Cinderwatch by Kevin Ngo (https://github.com/kevintngo/cinderwatch, MIT);
  three.js is MIT (https://github.com/mrdoob/three.js).
- Runs on wasmtime (Apache-2.0 WITH LLVM-exception) and draws with wgpu (MIT OR
  Apache-2.0), used as Cargo dependencies, not vendored.
