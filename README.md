<h1 align="center">UsyTrace &amp; UsyGraph</h1>
<h3 align="center">Browser-Based Frequency Response Tracing &amp; Graphing Tools</h3>

All processing is done locally on device with no analytics.

## Apps in this Monorepo

- **[UsyTrace](./src/README.md)** ([usyless.uk/trace](https://usyless.uk/trace)) — Trace frequency response curves from graph images using WebAssembly + OCR, with live FR grid overlay, compensation targets, and CSV/TXT/REW export.
- **[UsyGraph](./graph/README.md)** ([usyless.uk/graph](https://usyless.uk/graph)) — Graph, compare, compensate, smooth, tilt, average, measure (mic sweep/noise/IR), and EQ frequency responses directly in the browser.
- **[UsyTrace Extension](./extension/README.md)** — Firefox & Chrome browser extension to right-click any element on any webpage and immediately open the nearest (or hidden/covered) image in UsyTrace.

## Repository Layout

- `src/` — UsyTrace web app & C++/WASM tracer
- `graph/` — UsyGraph web app
- `extension/` — UsyTrace browser extension (Firefox MV2 & Chrome MV3, built with `usy-extension-builder`)
- `shared/` — Shared frequency response DSP and SVG graph core modules used by both apps
- `scripts/` — Build, Closure Compiler / CSS minification, and local dev server scripts
- `test/` — Unit tests (`node --test`)

## Quick Start

```bash
# Run unit tests for both apps and shared modules
npm test

# Build UsyTrace (WASM + JS + CSS + static) and UsyGraph
npm run build

# Build individual targets
npm run build:js
npm run build:css
npm run build:dist
npm run build:graph

# Run local dev servers
npm run serve        # UsyTrace (http://localhost:8181)
npm run serve:graph  # UsyGraph (http://localhost:8182)
```

Found a bug? Report it to `@usy_` on Discord!
