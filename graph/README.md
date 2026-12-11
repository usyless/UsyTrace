> [!NOTE]
> **Disclaimer:** This project is entirely AI-generated.

<h1 align="center"><a href="https://usyless.uk/graph"><img src="https://github.com/usyless/UsyTrace/blob/main/graph/favicon.svg?raw=true" alt="logo" width="160" height="160"></a><br>UsyGraph</h1><h3 align="center">Online Frequency Response Grapher</h3>

- https://usyless.uk/graph
- All processing is done on device and no analytics are performed.
- #### Feel free to contribute or suggest changes
- #### Found a bug? Report it to @usy_ on Discord!

# General use
- Press "Load Frequency Responses" to upload one or more CSV/TXT frequency response files (`freq, dB`), or drop files directly onto the page
- Press "Load Target (CSV/TXT)" to upload target curves (`freq, dB`), displayed as grey dashed lines
- Press "Load Preference Bounds" to upload preference bound targets (`freq, db, upper_db, lower_db`), displayed as a shaded grey region with distinct upper and lower borders
- Press "Import Impulse Response" (or drop a `.wav` file onto the page) to load an impulse response with an interactive SVG gating & FR preview
- Uploading matching Left and Right channel files (e.g. `HD600 L.csv` and `HD600 R.csv`, `_L`/`_R`, `-L`/`-R`, `(L)`/`(R)`, or `L`/`R`) automatically averages them into a single `L+R` curve; click **Split L/R** to separate them back into two curves, or **Group L/R** to re-combine them
- Scroll over the graph to zoom the Y-axis scale, drag vertically to pan, and press `H` to toggle the bottom curve tray
- Press **Export SVG** or **Export PNG** in the bottom bar to save the current graph, or **Export Curve** to export curve data with custom smoothing and PPO

# Graph Settings
### Y-Axis Scale
- Adjust the total vertical span in dB using the input or presets (`30`, `50`, `60`, `80` dB), set a custom center dB, or press **Auto Center Y** to frame visible curves
### X-Axis Range
- Expand or narrow the displayed frequency range past `20 Hz – 20 kHz` using the **Min Hz** / **Max Hz** inputs or presets (`20–20k`, `10–40k`, `1–100k`)
### Normalisation
- Choose how lines are aligned together on the graph:
  - **At Freq**: aligns all curves at a specific frequency (default `1000 Hz`)
  - **Average**: aligns all curves by their log-frequency-weighted average dB across a configurable frequency range (default `300 – 3000 Hz`)
  - **None**: displays raw dB positions with only individual per-curve offsets applied
- Set **Reference Level (dB)** to pick where normalised curves align
### Smoothing & Tilt
- **Smoothing**: fractional-octave log-frequency smoothing (`None`, `1/48`, `1/24`, `1/12`, `1/6`, `1/3`, `1/2`, `1` oct), with an option to also smooth targets
- **Global Tilt (dB/oct)**: applies a linear tilt across all curves (e.g. `-1` for `-1 dB/oct`), pivoted at **Tilt Pivot (Hz)** (default `1000 Hz`)
### Compensation
- Use **Compensate All FRs** to quickly compensate every frequency response against a single target or curve, or set individual compensation targets per row in the bottom tray
### Display
- **Fixed aspect ratio** (enabled by default at `16:9`, with `2:1`, `16:10`, `4:3`, and `21:9` options) keeps the graph proportions consistent across screen sizes, sidebars, and exports
- Toggle the graph **legend** and **preference bound center line** visibility

# Per-Curve Controls (Bottom Tray)
- **Rename**: double-click any curve/target name or click the **✎** icon to rename it inline
- **Visibility (Eye icon)**: toggle any frequency response, target, or preference bound on or off
- **Colour Swatch**: pick any custom colour for any line or preference bound
- **Export**: open the Curve Export menu for that specific curve
- **dB**: apply an individual vertical dB offset
- **Tilt**: apply an individual `dB/oct` tilt (when a target is tilted, compensating a curve to that target includes the target's tilt)
- **Comp**: compensate any frequency response, preference bound, or target against any loaded target, preference bound, or other frequency response

# Math, Tilt Generator & Averaging
Click **Math / Tilt / Average** in the sidebar to open the curve math suite (with live SVG previews):
- **Math Operations** (logarithmic SPL & transfer-function aware):
  - **Transfer Function Multiply (`A × B` → `dB(A) + dB(B)`)** and **Divide (`A ÷ B` → `dB(A) − dB(B)`)**
  - **Acoustic Power Sum (`A + B` → `10·log₁₀(10^(A/10) + 10^(B/10))`)** and **Power Subtraction (`A − B`)**
  - **Coherent Amplitude Sum / Difference** (`20·log₁₀`)
  - **Scale / Divide dB by Constant** (e.g. `-1` to invert) and **Constant dB Offset**
- **Tilt & Curve Generator**: stack and combine multiple segments — full-range tilts, low-end tilts (below a corner frequency), high-end tilts (above a corner frequency), band-limited tilts, low/high shelves, and flat offsets — and add as a Target/FR or combine directly with an existing curve
- **Average Curves**: average any selection of loaded curves using **RMS (Power)**, **dB (Log Mean)**, or **Vector (Complex)** averaging (using phase data when available from sweeps/IRs), with optional level alignment

# In-Browser Frequency Response Measurement & Impulse Responses
Click **Measure FR (Mic)** in the sidebar to measure directly in the browser:
- Select **Input** and **Output** audio devices, choose **Left**, **Right**, or **Both (L+R)** output channels, set output level, and monitor input signal with a live SVG level meter
- Import and apply **Microphone Calibration** profiles (`.cal` / `.txt` / `.csv`), automatically remembered in browser storage
- **Sine Sweep (Farina IR Deconvolution)**: choose sweep precision/length (`2s`, `5s`, `10s`, `20s`) and frequency range, watch the live SVG FR preview during the sweep, then inspect the deconvolved **Impulse Response** in the interactive SVG gating viewer (draggable Start/End gates), **Export IR (.wav)**, and add the gated FR to the graph
- **Continuous Noise**: run **Pink Noise** or **White Noise** with real-time FFT power averaging and live SVG FR preview until you stop at your desired accuracy
- **Import Impulse Response**: load `.wav` (or other audio) impulse responses with interactive SVG waveform gating to remove pre-ringing, noise, and reflections before converting to a frequency response

# Export Curve Data
Click **Export Curve Data** in the sidebar or **Export** on any curve row to export frequency responses, targets, or preference bounds with configurable:
- Fractional-octave **Smoothing**, **Points Per Octave (PPO)** resampling (`Original`, `12`, `24`, `48`, `96`, `192`), and frequency range
- Toggles to include curve/global tilt, compensation, and normalisation/offset
- **CSV**, **Tab-separated TXT**, or **REW TXT** formats with configurable decimal precision, live SVG preview, download, and copy-to-clipboard

# PEQ Tools
- Click **PEQ Tools** in the sidebar or **EQ** on any curve row to open the live Parametric EQ panel
- Add, toggle, and edit `PK` (Peaking), `LSQ` (Low Shelf), and `HSQ` (High Shelf) biquad filter bands with automatic negative preamp calculation
- Click **Create PEQ Curve** to apply the PEQ to any curve (FR, target, or preference bound) and add the result as a new entry (`PEQ` badge) that remembers its filters
- Click **Edit EQ** on any PEQ'd entry to reopen its remembered filters and adjust them live on the graph
- **Import APO**: paste existing Equalizer APO filter lines directly into the editor
- **Export EQ**: download or copy in **Equalizer APO** (`.txt`) format or **Wavelet** 127-band fine-grained `GraphicEQ` (`.txt`) format

# Building & Running Locally
From the repository root:

1. Build minified UsyGraph (`dist-graph/`): `npm run build:graph` (or `npm run build:graph:debug`)
2. Run a local dev server: `npm run serve:graph` (defaults to `http://localhost:8182`, override with `PORT=8183 npm run serve:graph`)
3. Run unit tests: `npm test`
