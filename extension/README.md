# UsyTrace Browser Extension

Right-click any element on any webpage and click **"Open nearest image in UsyTrace"** to immediately open the image in [UsyTrace](https://usyless.uk/trace/).

## Installation

<a href="https://addons.mozilla.org/en-GB/firefox/addon/usytrace/"><img src="https://github.com/usyless/twitter-improvements/blob/main/assets/3rdparty/firefox-addons.webp?raw=true" alt="Firefox Addons Link"></a>


<a href="https://chromewebstore.google.com/detail/usytrace/oikggpfapldfnlnhbmahlbffjkbkbabh"><img src="https://github.com/usyless/twitter-improvements/blob/main/assets/3rdparty/chrome-web-store.png?raw=true" alt="Chrome Web Store Link"></a>

## Features

- **Uses the actual UsyTrace website** (`https://usyless.uk/trace/` by default, or any custom/local URL in settings) — fetches cross-origin images from the background script and injects them directly into UsyTrace's file loader.
- **Hidden & covered image detection** — detects images underneath overlays, transparent click shields, `pointer-events: none` wrappers, open Shadow DOMs, CSS `background-image`, `<canvas>`, `<svg>` (rasterized to PNG with computed styles preserved), and `<video>` frames/posters.
- **Nearest image fallback** — if you right-click near an image rather than directly on it, finds the closest image within the configurable search radius.
- **Configurable opening mode** — opens in a **new tab** by default, or a **popup window** with customizable dimensions in Settings.
- **Firefox (MV2) & Chrome (MV3)** support, built with `usy-extension-builder`.

## Development & Building

```bash
cd extension
npm install

# Build both Firefox and Chromium release zips into extension/releases/
npm run build

# Swap src/manifest.json between Firefox (MV2) and Chrome (MV3) for local unpacked testing
npm run swap-manifests
```

Or from the monorepo root:

```bash
npm run build:extension
npm run swap-manifests:extension
```
