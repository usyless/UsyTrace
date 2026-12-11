'use strict';

import { parseFRData, stripExtension } from './dsp.js';
import {
    generateLogSineSweep,
    generatePinkNoiseBuffer,
    generateWhiteNoiseBuffer,
    deconvolveSweep,
    findIRPeak,
    gateImpulseResponse,
    impulseResponseToFR,
    createHannWindow,
    computeFramePowerSpectrum,
    noisePowerSpectrumToFR,
    encodeWav,
    decodeWav
} from './ir-dsp.js';
import {
    loadMicCalibrations,
    saveMicCalibration,
    removeMicCalibration,
    getSelectedMicCalId,
    setSelectedMicCalId
} from './storage.js';
import { createPopup, clearPopups } from './popups.js';
import { renderFRPreviewSVG, renderIRWaveformSVG, renderLevelMeterSVG } from './svg-preview.js';

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Helper to build a remembered Microphone Calibration selector row.
 */
function createMicCalControl(onChange, initial = null) {
    const wrap = document.createElement('div');
    wrap.className = 'micCalBox';

    const topRow = document.createElement('div');
    topRow.className = 'toolInlineRow';

    const applyChk = document.createElement('input');
    applyChk.type = 'checkbox';
    applyChk.checked = initial && typeof initial.applyMicCal === 'boolean' ? initial.applyMicCal : true;
    applyChk.title = 'Apply selected microphone calibration profile';

    const lbl = document.createElement('label');
    lbl.textContent = 'Mic Calibration:';
    lbl.style.whiteSpace = 'nowrap';

    const sel = document.createElement('select');
    sel.style.flex = '1';

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.className = 'hidden';
    fileInput.accept = '.cal,.txt,.csv,.tsv,.fr,text/plain,text/csv';

    const importBtn = document.createElement('button');
    importBtn.type = 'button';
    importBtn.className = 'standardButton';
    importBtn.textContent = 'Import .cal';
    importBtn.title = 'Import microphone calibration file (freq, dB) — remembered automatically';
    importBtn.addEventListener('click', () => fileInput.click());

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'standardButton iconBtn removeBtn';
    delBtn.textContent = '✕';
    delBtn.title = 'Delete selected calibration profile';

    let initialApplied = false;
    function refreshList() {
        const profiles = loadMicCalibrations();
        const savedId = !initialApplied && initial && typeof initial.micCalId === 'string'
            ? initial.micCalId
            : getSelectedMicCalId();
        initialApplied = true;
        sel.innerHTML = '';

        const noneOpt = document.createElement('option');
        noneOpt.value = '';
        noneOpt.textContent = 'None (Uncalibrated)';
        sel.appendChild(noneOpt);

        for (const p of profiles) {
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = `${p.name} (${p.points.length} pts)`;
            sel.appendChild(opt);
        }

        if (savedId && profiles.some(p => p.id === savedId)) {
            sel.value = savedId;
        } else {
            sel.value = '';
        }
        delBtn.disabled = !sel.value;
    }

    function getActivePoints() {
        if (!applyChk.checked || !sel.value) return null;
        const profiles = loadMicCalibrations();
        const found = profiles.find(p => p.id === sel.value);
        return found ? found.points : null;
    }

    function getState() {
        return {
            micCalId: sel.value || '',
            applyMicCal: Boolean(applyChk.checked)
        };
    }

    sel.addEventListener('change', () => {
        setSelectedMicCalId(sel.value);
        delBtn.disabled = !sel.value;
        onChange?.();
    });

    applyChk.addEventListener('change', () => onChange?.());

    delBtn.addEventListener('click', () => {
        if (!sel.value) return;
        removeMicCalibration(sel.value);
        refreshList();
        onChange?.();
    });

    fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (!file) return;
        try {
            const text = await file.text();
            const pts = parseFRData(text);
            if (pts.length < 2) {
                createPopup('Could not parse microphone calibration file (expected freq, dB columns).', { buttons: 'Ok', overlay: true });
                return;
            }
            const name = file.name.replace(/\.(cal|txt|csv|tsv|fr)$/i, '').trim() || 'Mic Cal';
            const res = saveMicCalibration({ name, points: pts });
            if (!res.ok) {
                createPopup(res.error || 'Could not save calibration.', { buttons: 'Ok', overlay: true });
                return;
            }
            setSelectedMicCalId(res.id);
            applyChk.checked = true;
            refreshList();
            onChange?.();
        } catch (err) {
            createPopup(`Failed to read calibration file: ${err.message}`, { buttons: 'Ok', overlay: true });
        }
    });

    refreshList();
    topRow.append(applyChk, lbl, sel, importBtn, delBtn, fileInput);
    wrap.appendChild(topRow);

    return {
        element: wrap,
        getActivePoints,
        getState,
        refreshList
    };
}

/**
 * Decodes an uploaded Impulse Response file (WAV via pure-JS decoder, or fallback via AudioContext)
 * and opens the interactive IR Gating & FR preview modal.
 *
 * @param {import('./state.js').GraphState} state
 * @param {File} file
 */
export async function importImpulseResponseFile(state, file) {
    if (!file) return;
    try {
        const buf = await file.arrayBuffer();
        let decoded = null;
        try {
            decoded = decodeWav(buf);
        } catch {
            // Fallback to Web Audio decodeAudioData for FLAC/MP3/OGG/etc.
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) throw new Error('Audio decoding is not supported in this browser.');
            const ctx = new AudioCtx();
            try {
                const audioBuf = await ctx.decodeAudioData(buf.slice(0));
                const channels = [];
                for (let ch = 0; ch < audioBuf.numberOfChannels; ch++) {
                    channels.push(new Float32Array(audioBuf.getChannelData(ch)));
                }
                decoded = {
                    sampleRate: audioBuf.sampleRate,
                    numChannels: audioBuf.numberOfChannels,
                    channels
                };
            } finally {
                await ctx.close().catch(() => {});
            }
        }

        if (!decoded || !decoded.channels?.length || decoded.channels[0].length < 8) {
            createPopup('Impulse response file is empty or unreadable.', { buttons: 'Ok' });
            return;
        }

        const baseName = file.name.replace(/\.(wav|flac|mp3|ogg|aif|aiff|m4a)$/i, '').trim() || 'Imported IR';
        openIRGatingModal(state, {
            name: baseName,
            sampleRate: decoded.sampleRate,
            channels: decoded.channels
        });
    } catch (err) {
        createPopup(`Could not load Impulse Response "${file.name}":\n\n${err.message}`, { buttons: 'Ok' });
    }
}

/**
 * Opens the IR Gating modal for an existing measurement item that retained its impulse response.
 * @param {import('./state.js').GraphState} state
 * @param {string} itemId
 */
export function openIRGatingModalForItem(state, itemId) {
    const item = state.getItem(itemId);
    if (!item?.irData?.channels?.length) return;
    openIRGatingModal(state, {
        ...item.irData,
        itemId: item.id,
        name: item.name
    });
}

/**
 * Opens the interactive Impulse Response Gating & FR Preview modal (all graphs as SVG).
 * Used after a Sine Sweep measurement, when importing an IR file, or when re-editing
 * the gate of an existing IR-backed measurement.
 *
 * @param {import('./state.js').GraphState} state
 * @param {{
 *   itemId?: string,
 *   name: string,
 *   sampleRate: number,
 *   channels: Float32Array[],
 *   activeChannelIdx?: number,
 *   startMs?: number,
 *   endMs?: number,
 *   taperMs?: number,
 *   ppo?: number,
 *   viewMode?: string,
 *   minFreq?: number,
 *   maxFreq?: number,
 *   micCalId?: string,
 *   applyMicCal?: boolean,
 *   overlay?: boolean
 * }} irInfo
 */
export function openIRGatingModal(state, irInfo) {
    const { sampleRate, channels } = irInfo;
    const isEditingExisting = Boolean(irInfo.itemId && state.getItem(irInfo.itemId));
    let activeChannelIdx = Math.max(0, Math.min(channels.length - 1, Number(irInfo.activeChannelIdx) || 0));

    const getIR = () => channels[activeChannelIdx] || channels[0];
    let peakInfo = findIRPeak(getIR());

    const maxBeforeMs = -(peakInfo.peakIndex / sampleRate) * 1000;
    const maxAfterMs = ((getIR().length - 1 - peakInfo.peakIndex) / sampleRate) * 1000;

    let startMs = Number.isFinite(irInfo.startMs)
        ? Math.max(maxBeforeMs, irInfo.startMs)
        : Math.max(maxBeforeMs, -5);
    let endMs = Number.isFinite(irInfo.endMs)
        ? Math.min(maxAfterMs, Math.max(startMs + 0.5, irInfo.endMs))
        : Math.min(maxAfterMs, Math.max(10, Math.min(150, maxAfterMs)));
    let taperMs = Number.isFinite(irInfo.taperMs) && irInfo.taperMs >= 0 ? irInfo.taperMs : 1;
    let viewSpanMs = Math.max(30, Math.min(250, (endMs - startMs) * 1.4));
    let lockedViewBounds = null;

    const root = document.createElement('div');
    root.className = 'toolModal toolModalWide';

    const header = document.createElement('div');
    header.className = 'toolModalHeader';
    const title = document.createElement('h3');
    title.textContent = isEditingExisting
        ? 'Edit Impulse Response Gate'
        : 'Impulse Response Gating & FR Preview';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'standardButton iconBtn';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => clearPopups());
    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'toolModalBody';

    // Controls grid
    const controlsGrid = document.createElement('div');
    controlsGrid.className = 'toolFormGrid irControlsGrid';

    const makeField = (label, el) => {
        const g = document.createElement('div');
        g.className = 'fieldGroup';
        const l = document.createElement('label');
        l.textContent = label;
        g.append(l, el);
        return g;
    };

    const startInput = document.createElement('input');
    startInput.type = 'number';
    startInput.step = '0.5';
    startInput.value = startMs.toFixed(1);

    const endInput = document.createElement('input');
    endInput.type = 'number';
    endInput.step = '1';
    endInput.value = endMs.toFixed(1);

    const taperInput = document.createElement('input');
    taperInput.type = 'number';
    taperInput.step = '0.5';
    taperInput.min = '0';
    taperInput.max = '50';
    taperInput.value = String(taperMs);

    const viewSelect = document.createElement('select');
    viewSelect.innerHTML = `
        <option value="20">Zoom: 20 ms</option>
        <option value="50">Zoom: 50 ms</option>
        <option value="150" selected>Zoom: 150 ms</option>
        <option value="400">Zoom: 400 ms</option>
        <option value="full">Full IR</option>
    `;
    if (irInfo.viewMode && ['20', '50', '150', '400', 'full'].includes(String(irInfo.viewMode))) {
        viewSelect.value = String(irInfo.viewMode);
    }

    const ppoSelect = document.createElement('select');
    ppoSelect.innerHTML = '<option value="24">24 PPO</option><option value="48" selected>48 PPO</option><option value="96">96 PPO</option>';
    if (irInfo.ppo && ['24', '48', '96'].includes(String(irInfo.ppo))) {
        ppoSelect.value = String(irInfo.ppo);
    }

    controlsGrid.append(
        makeField('Start Gate (ms from peak)', startInput),
        makeField('End Gate (ms from peak)', endInput),
        makeField('Window Taper (ms)', taperInput),
        makeField('Time View', viewSelect),
        makeField('FR Resolution', ppoSelect)
    );

    if (channels.length > 1) {
        const chSel = document.createElement('select');
        channels.forEach((_, idx) => {
            const o = document.createElement('option');
            o.value = String(idx);
            o.textContent = idx === 0 ? 'Channel 1 (L)' : idx === 1 ? 'Channel 2 (R)' : `Channel ${idx + 1}`;
            chSel.appendChild(o);
        });
        chSel.value = String(activeChannelIdx);
        chSel.addEventListener('change', () => {
            activeChannelIdx = Number(chSel.value) || 0;
            peakInfo = findIRPeak(getIR());
            lockedViewBounds = null;
            updateAll();
        });
        controlsGrid.appendChild(makeField('IR Channel', chSel));
    }

    const micCal = createMicCalControl(
        () => updateAll(),
        isEditingExisting ? { micCalId: irInfo.micCalId, applyMicCal: irInfo.applyMicCal } : null
    );

    // SVG 1: Interactive IR Waveform with draggable gates
    const waveLabel = document.createElement('div');
    waveLabel.className = 'toolSectionLabel';
    waveLabel.textContent = 'Impulse Response Waveform — drag green (S) and red (E) handles to gate out noise & reflections';
    const irWaveSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    irWaveSvg.classList.add('toolPreviewSvg', 'irWaveSvg');

    // SVG 2: Live Gated FR Preview
    const frLabel = document.createElement('div');
    frLabel.className = 'toolSectionLabel';
    frLabel.textContent = 'Gated Frequency Response Preview';
    const irFrSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    irFrSvg.classList.add('toolPreviewSvg');

    const infoHint = document.createElement('div');
    infoHint.className = 'toolHint';

    // Output row
    const outRow = document.createElement('div');
    outRow.className = 'toolOutRow';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = irInfo.name || 'Impulse Response';
    const exportRawBtn = document.createElement('button');
    exportRawBtn.type = 'button';
    exportRawBtn.className = 'standardButton';
    exportRawBtn.textContent = 'Export IR (.wav)';
    exportRawBtn.title = 'Download full impulse response as 32-bit float WAV';
    const exportGatedBtn = document.createElement('button');
    exportGatedBtn.type = 'button';
    exportGatedBtn.className = 'standardButton';
    exportGatedBtn.textContent = 'Export Gated IR';
    exportGatedBtn.title = 'Download gated impulse response as 32-bit float WAV';
    const addFrBtn = document.createElement('button');
    addFrBtn.type = 'button';
    addFrBtn.className = 'standardButton primaryActionBtn';
    addFrBtn.textContent = isEditingExisting ? 'Update FR' : 'Add FR to Graph';
    outRow.append(nameInput, exportRawBtn, exportGatedBtn, addFrBtn);

    body.append(controlsGrid, micCal.element, waveLabel, irWaveSvg, frLabel, irFrSvg, infoHint, outRow);
    root.append(header, body);

    let lastGated = null;
    let lastFrPoints = [];

    function getViewBounds() {
        if (lockedViewBounds) return lockedViewBounds;
        const ir = getIR();
        const minMs = -(peakInfo.peakIndex / sampleRate) * 1000;
        const maxMs = ((ir.length - 1 - peakInfo.peakIndex) / sampleRate) * 1000;
        if (viewSelect.value === 'full') {
            return { viewStartMs: minMs, viewEndMs: Math.max(minMs + 5, maxMs) };
        }
        viewSpanMs = Number(viewSelect.value) || 150;
        const leftSpan = Math.max(Math.abs(startMs) + 4, viewSpanMs * 0.15);
        const vStart = Math.max(minMs, -leftSpan);
        const vEnd = Math.min(maxMs, Math.max(endMs + 5, vStart + viewSpanMs));
        return { viewStartMs: vStart, viewEndMs: Math.max(vStart + 2, vEnd) };
    }

    function updateAll() {
        const ir = getIR();
        const bounds = getViewBounds();
        const { viewStartMs, viewEndMs } = bounds;

        renderIRWaveformSVG(
            irWaveSvg,
            ir,
            sampleRate,
            { peakIndex: peakInfo.peakIndex, startMs, endMs, viewStartMs, viewEndMs, taperMs },
            (next) => {
                startMs = next.startMs;
                endMs = next.endMs;
                startInput.value = startMs.toFixed(1);
                endInput.value = endMs.toFixed(1);
                lockedViewBounds = next.dragging ? bounds : null;
                updateAll();
            }
        );

        const irMinFreq = Number.isFinite(irInfo.minFreq) && irInfo.minFreq > 0
            ? irInfo.minFreq
            : state.settings.xMinFreq;
        const irMaxFreq = Number.isFinite(irInfo.maxFreq) && irInfo.maxFreq > irMinFreq
            ? irInfo.maxFreq
            : state.settings.xMaxFreq;

        lastGated = gateImpulseResponse(ir, sampleRate, startMs, endMs, taperMs, peakInfo.peakIndex);
        lastFrPoints = impulseResponseToFR(lastGated.gated, sampleRate, {
            minFreq: irMinFreq,
            maxFreq: irMaxFreq,
            ppo: Number(ppoSelect.value) || 48,
            peakOffset: lastGated.gatedPeakIndex,
            calibrationPoints: micCal.getActivePoints()
        });

        renderFRPreviewSVG(irFrSvg, [
            { points: lastFrPoints, color: 'var(--highlight, #b396e4)', width: 2.2 }
        ], { minFreq: irMinFreq, maxFreq: irMaxFreq });

        const gateLenMs = Math.max(0.1, endMs - startMs);
        const minValidHz = Math.round(1000 / gateLenMs);
        infoHint.textContent = `Sample rate: ${sampleRate} Hz • Gate window: ${gateLenMs.toFixed(1)} ms (${lastGated.gated.length} samples, ~${minValidHz} Hz resolution) • Preserves phase for Vector Averaging`;
        addFrBtn.disabled = lastFrPoints.length < 2;
    }

    startInput.addEventListener('input', () => {
        const v = parseFloat(startInput.value);
        if (Number.isFinite(v) && v < endMs - 0.2) {
            startMs = v;
            updateAll();
        }
    });
    endInput.addEventListener('input', () => {
        const v = parseFloat(endInput.value);
        if (Number.isFinite(v) && v > startMs + 0.2) {
            endMs = v;
            updateAll();
        }
    });
    taperInput.addEventListener('input', () => {
        const v = parseFloat(taperInput.value);
        if (Number.isFinite(v) && v >= 0) {
            taperMs = v;
            updateAll();
        }
    });
    viewSelect.addEventListener('change', updateAll);
    ppoSelect.addEventListener('change', updateAll);

    exportRawBtn.addEventListener('click', () => {
        const wav = encodeWav(getIR(), sampleRate, 32);
        const safe = (nameInput.value.trim() || 'impulse').replace(/[\\/:*?"<>|]+/g, '_');
        downloadBlob(new Blob([wav], { type: 'audio/wav' }), `${safe}_IR.wav`);
    });

    exportGatedBtn.addEventListener('click', () => {
        if (!lastGated?.gated?.length) return;
        const wav = encodeWav(lastGated.gated, sampleRate, 32);
        const safe = (nameInput.value.trim() || 'impulse').replace(/[\\/:*?"<>|]+/g, '_');
        downloadBlob(new Blob([wav], { type: 'audio/wav' }), `${safe}_IR_gated.wav`);
    });

    addFrBtn.addEventListener('click', () => {
        if (lastFrPoints.length < 2) return;
        const name = nameInput.value.trim() || 'Measured FR';
        const micCalState = micCal.getState();
        const savedIrData = {
            sampleRate,
            channels,
            activeChannelIdx,
            startMs,
            endMs,
            taperMs,
            ppo: Number(ppoSelect.value) || 48,
            viewMode: viewSelect.value,
            minFreq: irInfo.minFreq,
            maxFreq: irInfo.maxFreq,
            micCalId: micCalState.micCalId,
            applyMicCal: micCalState.applyMicCal
        };
        if (isEditingExisting) {
            const existing = state.getItem(irInfo.itemId);
            if (existing) {
                const nameChanged = name !== existing.name;
                state.updateItem(existing.id, {
                    name,
                    points: lastFrPoints,
                    irData: savedIrData
                });
                if (nameChanged) state.notify('items');
            }
        } else {
            state.addComputedCurve(name, lastFrPoints, 'fr', { irData: savedIrData });
        }
        clearPopups();
    });

    const emptyButtons = document.createElement('div');
    emptyButtons.className = 'hidden';

    createPopup(root, {
        buttons: emptyButtons,
        classes: ['toolPopup'],
        overlay: Boolean(irInfo.overlay),
        onclose: () => {
            if (typeof irWaveSvg._irDragCleanup === 'function') {
                irWaveSvg._irDragCleanup();
            }
        }
    });

    updateAll();
}

/**
 * Opens the In-Browser Frequency Response Measurement Suite (Sine Sweep & Continuous Noise).
 * @param {import('./state.js').GraphState} state
 */
export function openMeasureModal(state) {
    const root = document.createElement('div');
    root.className = 'toolModal toolModalWide';

    const header = document.createElement('div');
    header.className = 'toolModalHeader';
    const title = document.createElement('h3');
    title.textContent = 'Measure Frequency Response';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'standardButton iconBtn';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => clearPopups());
    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'toolModalBody';

    // Audio session state
    let audioCtx = null;
    let micStream = null;
    let micSource = null;
    let analyserNode = null;
    let meterRaf = null;
    let isRunning = false;
    let activeStopFn = null;

    // Last measurement results
    let lastSweepIR = null;
    let lastSweepSampleRate = 48000;
    let lastNoiseFR = [];

    // 1. Device & Channel Setup
    const devGrid = document.createElement('div');
    devGrid.className = 'toolFormGrid';

    const makeField = (label, el) => {
        const g = document.createElement('div');
        g.className = 'fieldGroup';
        const l = document.createElement('label');
        l.textContent = label;
        g.append(l, el);
        return g;
    };

    const inputSel = document.createElement('select');
    inputSel.innerHTML = '<option value="">Default Input (click Refresh to list)</option>';

    const outputSel = document.createElement('select');
    outputSel.innerHTML = '<option value="">Default Output</option>';

    const channelSel = document.createElement('select');
    channelSel.innerHTML = `
        <option value="both" selected>Both Channels (L + R)</option>
        <option value="left">Left Channel Only (L)</option>
        <option value="right">Right Channel Only (R)</option>
    `;

    const levelWrap = document.createElement('div');
    levelWrap.className = 'toolInlineRow';
    const levelRange = document.createElement('input');
    levelRange.type = 'range';
    levelRange.min = '-36';
    levelRange.max = '-3';
    levelRange.step = '1';
    levelRange.value = '-12';
    levelRange.style.flex = '1';
    const levelVal = document.createElement('span');
    levelVal.style.minWidth = '62px';
    levelVal.style.fontSize = '0.82em';
    levelVal.textContent = '-12 dBFS';
    levelRange.addEventListener('input', () => {
        levelVal.textContent = `${levelRange.value} dBFS`;
    });
    levelWrap.append(levelRange, levelVal);

    devGrid.append(
        makeField('Input Device (Mic)', inputSel),
        makeField('Output Device', outputSel),
        makeField('Output Channel', channelSel),
        makeField('Output Level', levelWrap)
    );

    // Refresh devices + live input level meter row
    const meterRow = document.createElement('div');
    meterRow.className = 'toolInlineRow';
    const refreshDevBtn = document.createElement('button');
    refreshDevBtn.type = 'button';
    refreshDevBtn.className = 'standardButton';
    refreshDevBtn.textContent = 'Refresh Devices / Enable Mic';
    const meterLabel = document.createElement('span');
    meterLabel.style.fontSize = '0.8em';
    meterLabel.textContent = 'Input Level:';
    const meterSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    meterSvg.style.width = '220px';
    meterSvg.style.height = '18px';
    renderLevelMeterSVG(meterSvg, -60, -60);
    meterRow.append(refreshDevBtn, meterLabel, meterSvg);

    // 2. Microphone Calibration (remembered)
    const micCal = createMicCalControl();

    // 3. Method Toggle: Sine Sweep vs Noise
    const methodToggle = document.createElement('div');
    methodToggle.className = 'formatToggle';
    let method = 'sweep';
    const sweepTabBtn = document.createElement('button');
    sweepTabBtn.type = 'button';
    sweepTabBtn.className = 'standardButton';
    sweepTabBtn.textContent = 'Sine Sweep (IR Deconvolution)';
    sweepTabBtn.setAttribute('active', '');
    const noiseTabBtn = document.createElement('button');
    noiseTabBtn.type = 'button';
    noiseTabBtn.className = 'standardButton';
    noiseTabBtn.textContent = 'Continuous Noise (Real-Time Avg)';
    methodToggle.append(sweepTabBtn, noiseTabBtn);

    // Sweep Options
    const sweepOpts = document.createElement('div');
    sweepOpts.className = 'toolFormGrid';
    const sweepDurSel = document.createElement('select');
    sweepDurSel.innerHTML = `
        <option value="2">2 s (Fast / Low Precision)</option>
        <option value="5" selected>5 s (Standard Precision)</option>
        <option value="10">10 s (High Precision)</option>
        <option value="20">20 s (Ultra Precision)</option>
    `;
    const sweepStartInput = document.createElement('input');
    sweepStartInput.type = 'number';
    sweepStartInput.min = '1';
    sweepStartInput.max = '50000';
    sweepStartInput.value = String(Math.max(1, state.settings.xMinFreq || 20));
    const sweepEndInput = document.createElement('input');
    sweepEndInput.type = 'number';
    sweepEndInput.min = '10';
    sweepEndInput.max = '96000';
    sweepEndInput.value = String(Math.min(96000, state.settings.xMaxFreq || 20000));
    sweepOpts.append(
        makeField('Sweep Precision (Length)', sweepDurSel),
        makeField('Start Freq (Hz)', sweepStartInput),
        makeField('End Freq (Hz)', sweepEndInput)
    );

    // Noise Options
    const noiseOpts = document.createElement('div');
    noiseOpts.className = 'toolFormGrid hidden';
    const noiseTypeSel = document.createElement('select');
    noiseTypeSel.innerHTML = `
        <option value="pink" selected>Pink Noise (-3 dB/oct, equal energy/oct)</option>
        <option value="white">White Noise (Flat PSD)</option>
    `;
    const noiseFftSel = document.createElement('select');
    noiseFftSel.innerHTML = `
        <option value="4096">4096 FFT (Fast updates)</option>
        <option value="8192" selected>8192 FFT (Balanced)</option>
        <option value="16384">16384 FFT (High bass res.)</option>
    `;
    noiseOpts.append(
        makeField('Noise Type', noiseTypeSel),
        makeField('FFT Resolution', noiseFftSel)
    );

    const getSweepFreqRange = () => {
        const minFreq = Math.max(1, Number(sweepStartInput.value) || 20);
        const rawMax = Number(sweepEndInput.value) || 20000;
        const maxFreq = rawMax > minFreq ? rawMax : Math.max(20000, minFreq * 2);
        return { minFreq, maxFreq };
    };

    const getPreviewFreqRange = () => (
        method === 'sweep'
            ? getSweepFreqRange()
            : { minFreq: state.settings.xMinFreq, maxFreq: state.settings.xMaxFreq }
    );

    let lastSweepRange = getSweepFreqRange();

    sweepTabBtn.addEventListener('click', () => {
        if (isRunning) return;
        method = 'sweep';
        sweepTabBtn.setAttribute('active', '');
        noiseTabBtn.removeAttribute('active');
        sweepOpts.classList.remove('hidden');
        noiseOpts.classList.add('hidden');
        updateActionButtons();
        if (!lastSweepIR) {
            renderFRPreviewSVG(livePreviewSvg, [], {
                ...getPreviewFreqRange(),
                emptyText: 'Press Start Measurement to begin real-time preview'
            });
        }
    });

    noiseTabBtn.addEventListener('click', () => {
        if (isRunning) return;
        method = 'noise';
        noiseTabBtn.setAttribute('active', '');
        sweepTabBtn.removeAttribute('active');
        noiseOpts.classList.remove('hidden');
        sweepOpts.classList.add('hidden');
        updateActionButtons();
        if (lastNoiseFR.length < 2) {
            renderFRPreviewSVG(livePreviewSvg, [], {
                ...getPreviewFreqRange(),
                emptyText: 'Press Start Measurement to begin real-time preview'
            });
        }
    });

    const onSweepRangeChange = () => {
        if (isRunning || method !== 'sweep') return;
        const range = getSweepFreqRange();
        if (lastSweepIR) {
            lastSweepRange = range;
            const peak = findIRPeak(lastSweepIR);
            const gated = gateImpulseResponse(lastSweepIR, lastSweepSampleRate, -5, 100, 1, peak.peakIndex);
            const fr = impulseResponseToFR(gated.gated, lastSweepSampleRate, {
                minFreq: range.minFreq,
                maxFreq: range.maxFreq,
                ppo: 48,
                peakOffset: gated.gatedPeakIndex,
                calibrationPoints: micCal.getActivePoints()
            });
            renderFRPreviewSVG(livePreviewSvg, [
                { points: fr, color: 'var(--highlight, #b396e4)', width: 2.2 }
            ], range);
        } else {
            renderFRPreviewSVG(livePreviewSvg, [], {
                ...range,
                emptyText: 'Press Start Measurement to begin real-time preview'
            });
        }
    };
    sweepStartInput.addEventListener('input', onSweepRangeChange);
    sweepEndInput.addEventListener('input', onSweepRangeChange);

    // 4. Live SVG FR Preview
    const livePreviewSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    livePreviewSvg.classList.add('toolPreviewSvg');
    renderFRPreviewSVG(livePreviewSvg, [], {
        ...getPreviewFreqRange(),
        emptyText: 'Press Start Measurement to begin real-time preview'
    });

    const statusLine = document.createElement('div');
    statusLine.className = 'toolHint';
    statusLine.textContent = 'Ready. Select devices and press Start Measurement.';

    // 5. Action Controls Row
    const controlsRow = document.createElement('div');
    controlsRow.className = 'toolOutRow';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = 'Measurement 1';

    const startStopBtn = document.createElement('button');
    startStopBtn.type = 'button';
    startStopBtn.className = 'standardButton primaryActionBtn';
    startStopBtn.textContent = 'Start Sweep';

    const gateIrBtn = document.createElement('button');
    gateIrBtn.type = 'button';
    gateIrBtn.className = 'standardButton hidden';
    gateIrBtn.textContent = 'Gate / Export IR';

    const addResultBtn = document.createElement('button');
    addResultBtn.type = 'button';
    addResultBtn.className = 'standardButton hidden';
    addResultBtn.textContent = 'Add FR to Graph';

    controlsRow.append(nameInput, startStopBtn, gateIrBtn, addResultBtn);

    body.append(devGrid, meterRow, micCal.element, methodToggle, sweepOpts, noiseOpts, livePreviewSvg, statusLine, controlsRow);
    root.append(header, body);

    function updateActionButtons() {
        if (isRunning) {
            startStopBtn.textContent = method === 'sweep' ? 'Abort Sweep' : 'Stop Noise';
        } else {
            startStopBtn.textContent = method === 'sweep' ? 'Start Sweep' : 'Start Noise';
        }
        gateIrBtn.classList.toggle('hidden', !lastSweepIR || isRunning);
        addResultBtn.classList.toggle('hidden', (method === 'noise' ? lastNoiseFR.length < 2 : !lastSweepIR) || isRunning);
    }

    async function ensureAudioAndDevices(requestPermission = false) {
        if (!navigator.mediaDevices?.getUserMedia) {
            statusLine.textContent = 'Web Audio / MediaDevices API is unavailable in this context (requires HTTPS or localhost).';
            return false;
        }
        try {
            if (requestPermission || !micStream) {
                if (micStream) {
                    micStream.getTracks().forEach(t => t.stop());
                    micStream = null;
                }
                const constraints = {
                    audio: {
                        deviceId: inputSel.value ? { exact: inputSel.value } : undefined,
                        echoCancellation: false,
                        noiseSuppression: false,
                        autoGainControl: false
                    }
                };
                micStream = await navigator.mediaDevices.getUserMedia(constraints);
            }

            const devices = await navigator.mediaDevices.enumerateDevices();
            const inputs = devices.filter(d => d.kind === 'audioinput');
            const outputs = devices.filter(d => d.kind === 'audiooutput');

            const prevIn = inputSel.value;
            inputSel.innerHTML = '';
            inputs.forEach((d, i) => {
                const o = document.createElement('option');
                o.value = d.deviceId;
                o.textContent = d.label || `Microphone ${i + 1}`;
                inputSel.appendChild(o);
            });
            if (prevIn && inputs.some(d => d.deviceId === prevIn)) inputSel.value = prevIn;

            const prevOut = outputSel.value;
            outputSel.innerHTML = '';
            if (outputs.length === 0) {
                const o = document.createElement('option');
                o.value = '';
                o.textContent = 'System Default Output';
                outputSel.appendChild(o);
            } else {
                outputs.forEach((d, i) => {
                    const o = document.createElement('option');
                    o.value = d.deviceId;
                    o.textContent = d.label || `Output ${i + 1}`;
                    outputSel.appendChild(o);
                });
                if (prevOut && outputs.some(d => d.deviceId === prevOut)) outputSel.value = prevOut;
            }

            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!audioCtx || audioCtx.state === 'closed') {
                audioCtx = new AudioCtx();
            }
            if (audioCtx.state === 'suspended') {
                await audioCtx.resume();
            }
            if (outputSel.value && typeof audioCtx.setSinkId === 'function') {
                try {
                    await audioCtx.setSinkId(outputSel.value);
                } catch (err) {
                    console.warn('setSinkId failed:', err);
                }
            }

            if (micSource) {
                try { micSource.disconnect(); } catch {}
            }
            micSource = audioCtx.createMediaStreamSource(micStream);
            analyserNode = audioCtx.createAnalyser();
            analyserNode.fftSize = 2048;
            micSource.connect(analyserNode);

            startMeterLoop();
            return true;
        } catch (err) {
            statusLine.textContent = `Audio setup error: ${err.message}`;
            return false;
        }
    }

    function startMeterLoop() {
        if (meterRaf) cancelAnimationFrame(meterRaf);
        const buf = new Float32Array(2048);
        const tick = () => {
            if (!analyserNode || !audioCtx || audioCtx.state === 'closed') return;
            analyserNode.getFloatTimeDomainData(buf);
            let sumSq = 0;
            let peak = 0;
            for (let i = 0; i < buf.length; i++) {
                const a = Math.abs(buf[i]);
                if (a > peak) peak = a;
                sumSq += buf[i] * buf[i];
            }
            const rms = Math.sqrt(sumSq / buf.length);
            const rmsDb = 20 * Math.log10(Math.max(1e-6, rms));
            const peakDb = 20 * Math.log10(Math.max(1e-6, peak));
            renderLevelMeterSVG(meterSvg, rmsDb, peakDb);
            meterRaf = requestAnimationFrame(tick);
        };
        meterRaf = requestAnimationFrame(tick);
    }

    function createStereoRoutedBuffer(monoData, sampleRate, channelMode, gainLinear) {
        const buf = audioCtx.createBuffer(2, monoData.length, sampleRate);
        const left = buf.getChannelData(0);
        const right = buf.getChannelData(1);
        const playL = channelMode === 'left' || channelMode === 'both';
        const playR = channelMode === 'right' || channelMode === 'both';
        for (let i = 0; i < monoData.length; i++) {
            const v = monoData[i] * gainLinear;
            left[i] = playL ? v : 0;
            right[i] = playR ? v : 0;
        }
        return buf;
    }

    async function runSineSweep() {
        const ok = await ensureAudioAndDevices(true);
        if (!ok) return;

        isRunning = true;
        lastSweepIR = null;
        updateActionButtons();

        const sampleRate = audioCtx.sampleRate;
        const durationSec = Number(sweepDurSel.value) || 5;
        const startFreq = Math.max(1, Number(sweepStartInput.value) || 20);
        const endFreq = Math.min(sampleRate * 0.48, Number(sweepEndInput.value) || 20000);
        lastSweepRange = { minFreq: startFreq, maxFreq: endFreq };
        const gainLinear = Math.pow(10, (Number(levelRange.value) || -12) / 20);
        const tailSec = 0.5;

        const { sweep, inverse, L } = generateLogSineSweep(sampleRate, durationSec, startFreq, endFreq);
        const audioBuf = createStereoRoutedBuffer(sweep, sampleRate, channelSel.value, gainLinear);

        const totalSamples = Math.round((durationSec + tailSec) * sampleRate);
        const recorded = new Float32Array(totalSamples);
        let writePos = 0;

        // Capture raw input via ScriptProcessorNode (zero CORS worklet issues on static hosts)
        const recorder = audioCtx.createScriptProcessor(4096, 1, 1);
        const silentGain = audioCtx.createGain();
        silentGain.gain.value = 0;
        micSource.connect(recorder);
        recorder.connect(silentGain);
        silentGain.connect(audioCtx.destination);

        const source = audioCtx.createBufferSource();
        source.buffer = audioBuf;
        source.connect(audioCtx.destination);

        const livePreviewPts = [];
        const startTime = audioCtx.currentTime;
        let finished = false;
        let previewRaf = null;
        const calPts = micCal.getActivePoints();

        const cleanupSweepNodes = () => {
            if (previewRaf) cancelAnimationFrame(previewRaf);
            try { source.stop(); } catch {}
            try { source.disconnect(); } catch {}
            try { micSource.disconnect(recorder); } catch {}
            try { recorder.disconnect(); } catch {}
            try { silentGain.disconnect(); } catch {}
        };

        const finishSweep = (aborted = false) => {
            if (finished) return;
            finished = true;
            cleanupSweepNodes();
            isRunning = false;
            activeStopFn = null;

            if (aborted) {
                statusLine.textContent = 'Sweep aborted.';
                updateActionButtons();
                return;
            }

            statusLine.textContent = 'Deconvolving impulse response…';
            setTimeout(() => {
                const used = recorded.subarray(0, Math.min(writePos, totalSamples));
                const ir = deconvolveSweep(used, inverse);
                lastSweepIR = ir;
                lastSweepSampleRate = sampleRate;

                const peak = findIRPeak(ir);
                const gated = gateImpulseResponse(ir, sampleRate, -5, 100, 1, peak.peakIndex);
                const fr = impulseResponseToFR(gated.gated, sampleRate, {
                    minFreq: startFreq,
                    maxFreq: endFreq,
                    ppo: 48,
                    peakOffset: gated.gatedPeakIndex,
                    calibrationPoints: micCal.getActivePoints()
                });

                renderFRPreviewSVG(livePreviewSvg, [
                    { points: fr, color: 'var(--highlight, #b396e4)', width: 2.2 }
                ], { minFreq: startFreq, maxFreq: endFreq });
                statusLine.textContent = `Sweep complete! Deconvolved IR (${sampleRate} Hz). Click "Gate / Export IR" to inspect & gate the impulse response, or "Add FR to Graph".`;
                updateActionButtons();
            }, 20);
        };

        activeStopFn = () => finishSweep(true);

        recorder.onaudioprocess = (ev) => {
            if (finished) return;
            const input = ev.inputBuffer.getChannelData(0);
            const remain = totalSamples - writePos;
            const copyLen = Math.min(input.length, remain);
            if (copyLen > 0) {
                recorded.set(input.subarray(0, copyLen), writePos);
                writePos += copyLen;
            }
            if (writePos >= totalSamples) {
                finishSweep(false);
            }
        };

        const liveFrameBuf = new Float32Array(2048);
        const updateLiveSweepPreview = () => {
            if (finished) return;
            const elapsed = audioCtx.currentTime - startTime;
            if (elapsed >= 0 && elapsed <= durationSec) {
                const instFreq = startFreq * Math.exp(elapsed / L);
                analyserNode.getFloatTimeDomainData(liveFrameBuf);
                let sumSq = 0;
                for (let i = 0; i < liveFrameBuf.length; i++) sumSq += liveFrameBuf[i] * liveFrameBuf[i];
                const rms = Math.sqrt(sumSq / liveFrameBuf.length);
                let db = 20 * Math.log10(Math.max(1e-6, rms));
                if (calPts) {
                    // Quick live cal estimate
                    const nearest = calPts.reduce((best, p) => Math.abs(p.freq - instFreq) < Math.abs(best.freq - instFreq) ? p : best, calPts[0]);
                    if (nearest) db -= nearest.db;
                }
                if (livePreviewPts.length === 0 || instFreq > livePreviewPts[livePreviewPts.length - 1].freq * 1.02) {
                    livePreviewPts.push({ freq: instFreq, db });
                }
                renderFRPreviewSVG(livePreviewSvg, [
                    { points: livePreviewPts, color: 'var(--highlight, #b396e4)', width: 2 }
                ], { minFreq: startFreq, maxFreq: endFreq, highlightFreq: instFreq });
                statusLine.textContent = `Sweeping… ${Math.round(instFreq)} Hz (${Math.min(100, Math.round((elapsed / durationSec) * 100))}%)`;
            } else if (elapsed > durationSec) {
                statusLine.textContent = 'Capturing decay tail…';
            }
            previewRaf = requestAnimationFrame(updateLiveSweepPreview);
        };

        source.start();
        previewRaf = requestAnimationFrame(updateLiveSweepPreview);
    }

    async function runContinuousNoise() {
        const ok = await ensureAudioAndDevices(true);
        if (!ok) return;

        isRunning = true;
        lastNoiseFR = [];
        updateActionButtons();

        const sampleRate = audioCtx.sampleRate;
        const noiseType = noiseTypeSel.value === 'white' ? 'white' : 'pink';
        const fftSize = Number(noiseFftSel.value) || 8192;
        const gainLinear = Math.pow(10, (Number(levelRange.value) || -12) / 20);

        // 4-second seamless noise loop
        const noiseSamples = sampleRate * 4;
        const monoNoise = noiseType === 'pink'
            ? generatePinkNoiseBuffer(noiseSamples)
            : generateWhiteNoiseBuffer(noiseSamples);
        const noiseBuf = createStereoRoutedBuffer(monoNoise, sampleRate, channelSel.value, gainLinear);

        const source = audioCtx.createBufferSource();
        source.buffer = noiseBuf;
        source.loop = true;
        source.connect(audioCtx.destination);

        const recorder = audioCtx.createScriptProcessor(4096, 1, 1);
        const silentGain = audioCtx.createGain();
        silentGain.gain.value = 0;
        micSource.connect(recorder);
        recorder.connect(silentGain);
        silentGain.connect(audioCtx.destination);

        const hann = createHannWindow(fftSize);
        const ring = new Float32Array(fftSize);
        let ringPos = 0;
        const accPower = new Float64Array(fftSize >> 1);
        let frameCount = 0;
        const startedAt = performance.now();
        let stopped = false;

        const stopNoise = () => {
            if (stopped) return;
            stopped = true;
            try { source.stop(); } catch {}
            try { source.disconnect(); } catch {}
            try { micSource.disconnect(recorder); } catch {}
            try { recorder.disconnect(); } catch {}
            try { silentGain.disconnect(); } catch {}
            isRunning = false;
            activeStopFn = null;
            statusLine.textContent = `Stopped after ${frameCount} averaged FFT frames. Click "Add FR to Graph" to save.`;
            updateActionButtons();
        };

        activeStopFn = stopNoise;

        recorder.onaudioprocess = (ev) => {
            if (stopped) return;
            const input = ev.inputBuffer.getChannelData(0);
            for (let i = 0; i < input.length; i++) {
                ring[ringPos++] = input[i];
                if (ringPos >= fftSize) {
                    const spec = computeFramePowerSpectrum(ring, hann);
                    for (let k = 0; k < spec.length; k++) accPower[k] += spec[k];
                    frameCount++;
                    // 50% overlap shift
                    const half = fftSize >> 1;
                    ring.copyWithin(0, half);
                    ringPos = half;

                    const avg = new Float64Array(accPower.length);
                    for (let k = 0; k < accPower.length; k++) avg[k] = accPower[k] / frameCount;
                    const noiseMinFreq = state.settings.xMinFreq;
                    const noiseMaxFreq = state.settings.xMaxFreq;
                    lastNoiseFR = noisePowerSpectrumToFR(avg, sampleRate, noiseType, {
                        minFreq: noiseMinFreq,
                        maxFreq: noiseMaxFreq,
                        ppo: 48,
                        calibrationPoints: micCal.getActivePoints()
                    });
                    renderFRPreviewSVG(livePreviewSvg, [
                        { points: lastNoiseFR, color: 'var(--highlight, #b396e4)', width: 2.2 }
                    ], { minFreq: noiseMinFreq, maxFreq: noiseMaxFreq });
                    const secs = ((performance.now() - startedAt) / 1000).toFixed(1);
                    statusLine.textContent = `Averaging ${noiseType} noise… ${frameCount} frames (${secs}s) — press Stop Noise when accuracy looks stable.`;
                }
            }
        };

        source.start();
    }

    refreshDevBtn.addEventListener('click', () => {
        ensureAudioAndDevices(true);
    });

    inputSel.addEventListener('change', () => {
        if (!isRunning && micStream) ensureAudioAndDevices(true);
    });

    outputSel.addEventListener('change', async () => {
        if (audioCtx && outputSel.value && typeof audioCtx.setSinkId === 'function') {
            try { await audioCtx.setSinkId(outputSel.value); } catch {}
        }
    });

    startStopBtn.addEventListener('click', () => {
        if (isRunning) {
            activeStopFn?.();
        } else if (method === 'sweep') {
            runSineSweep();
        } else {
            runContinuousNoise();
        }
    });

    gateIrBtn.addEventListener('click', () => {
        if (!lastSweepIR) return;
        openIRGatingModal(state, {
            name: nameInput.value.trim() || 'Sweep Measurement',
            sampleRate: lastSweepSampleRate,
            channels: [lastSweepIR],
            minFreq: lastSweepRange.minFreq,
            maxFreq: lastSweepRange.maxFreq,
            overlay: true
        });
    });

    addResultBtn.addEventListener('click', () => {
        const name = nameInput.value.trim() || 'Measured FR';
        if (method === 'noise' && lastNoiseFR.length >= 2) {
            state.addComputedCurve(name, lastNoiseFR, 'fr');
            clearPopups();
        } else if (lastSweepIR) {
            const peak = findIRPeak(lastSweepIR);
            const gated = gateImpulseResponse(lastSweepIR, lastSweepSampleRate, -5, 100, 1, peak.peakIndex);
            const fr = impulseResponseToFR(gated.gated, lastSweepSampleRate, {
                minFreq: lastSweepRange.minFreq,
                maxFreq: lastSweepRange.maxFreq,
                ppo: 48,
                peakOffset: gated.gatedPeakIndex,
                calibrationPoints: micCal.getActivePoints()
            });
            const micCalState = micCal.getState();
            state.addComputedCurve(name, fr, 'fr', {
                irData: {
                    sampleRate: lastSweepSampleRate,
                    channels: [lastSweepIR],
                    activeChannelIdx: 0,
                    startMs: -5,
                    endMs: 100,
                    taperMs: 1,
                    ppo: 48,
                    viewMode: '150',
                    minFreq: lastSweepRange.minFreq,
                    maxFreq: lastSweepRange.maxFreq,
                    micCalId: micCalState.micCalId,
                    applyMicCal: micCalState.applyMicCal
                }
            });
            clearPopups();
        }
    });

    const emptyButtons = document.createElement('div');
    emptyButtons.className = 'hidden';

    createPopup(root, {
        buttons: emptyButtons,
        classes: ['toolPopup'],
        onclose: () => {
            if (isRunning) activeStopFn?.();
            if (meterRaf) cancelAnimationFrame(meterRaf);
            if (micStream) {
                micStream.getTracks().forEach(t => t.stop());
                micStream = null;
            }
            if (audioCtx && audioCtx.state !== 'closed') {
                audioCtx.close().catch(() => {});
            }
        }
    });

    updateActionButtons();
}
