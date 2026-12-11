'use strict';

import { createLogGrid, interpolateLogX } from './dsp.js';

export const DEFAULT_FS = 48000;

export const PEQ_TYPES = [
    { value: 'PK', label: 'PK (Peaking)' },
    { value: 'LSQ', label: 'LSQ (Low Shelf)' },
    { value: 'HSQ', label: 'HSQ (High Shelf)' }
];

// Standard 127-band fine-grained GraphicEQ frequencies used by Wavelet / AutoEq (20 Hz - 20 kHz)
export const WAVELET_127_FREQS = [
    20, 21, 22, 23, 24, 26, 27, 29, 30, 32, 34, 36, 38, 40, 43, 45, 48, 50, 53, 56,
    59, 63, 66, 70, 74, 78, 83, 87, 92, 97, 103, 109, 115, 121, 128, 136, 143, 151,
    160, 169, 178, 188, 199, 210, 222, 235, 248, 262, 277, 292, 309, 326, 345, 364,
    385, 406, 429, 453, 479, 506, 534, 565, 596, 630, 665, 703, 743, 784, 829, 875,
    924, 977, 1032, 1090, 1151, 1216, 1284, 1357, 1433, 1514, 1599, 1689, 1784, 1885,
    1991, 2103, 2221, 2347, 2479, 2618, 2766, 2921, 3086, 3260, 3443, 3637, 3842, 4058,
    4287, 4528, 4783, 5052, 5337, 5637, 5955, 6290, 6644, 7018, 7414, 7831, 8272, 8738,
    9230, 9749, 10298, 10878, 11490, 12137, 12821, 13543, 14305, 15110, 15961, 16860,
    17809, 18812, 19871
];

/**
 * Computes RBJ Audio EQ Cookbook digital biquad coefficients at sample rate fs.
 * @param {'PK'|'LSQ'|'HSQ'} type
 * @param {number} freq
 * @param {number} gainDb
 * @param {number} q
 * @param {number} [fs=48000]
 */
export function computeBiquadCoeffs(type, freq, gainDb, q, fs = DEFAULT_FS) {
    if (
        !Number.isFinite(freq) || freq <= 0 || freq >= fs * 0.499 ||
        !Number.isFinite(gainDb) || Math.abs(gainDb) < 1e-9 ||
        !Number.isFinite(q) || q <= 0
    ) {
        return { b0: 1, b1: 0, b2: 0, a0: 1, a1: 0, a2: 0 };
    }

    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * freq) / fs;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const alpha = sinW0 / (2 * q);

    let b0, b1, b2, a0, a1, a2;

    if (type === 'LSQ') {
        const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) - (A - 1) * cosW0 + twoSqrtAAlpha);
        b1 = 2 * A * ((A - 1) - (A + 1) * cosW0);
        b2 = A * ((A + 1) - (A - 1) * cosW0 - twoSqrtAAlpha);
        a0 = (A + 1) + (A - 1) * cosW0 + twoSqrtAAlpha;
        a1 = -2 * ((A - 1) + (A + 1) * cosW0);
        a2 = (A + 1) + (A - 1) * cosW0 - twoSqrtAAlpha;
    } else if (type === 'HSQ') {
        const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) + (A - 1) * cosW0 + twoSqrtAAlpha);
        b1 = -2 * A * ((A - 1) + (A + 1) * cosW0);
        b2 = A * ((A + 1) + (A - 1) * cosW0 - twoSqrtAAlpha);
        a0 = (A + 1) - (A - 1) * cosW0 + twoSqrtAAlpha;
        a1 = 2 * ((A - 1) - (A + 1) * cosW0);
        a2 = (A + 1) - (A - 1) * cosW0 - twoSqrtAAlpha;
    } else {
        // PK (Peaking)
        b0 = 1 + alpha * A;
        b1 = -2 * cosW0;
        b2 = 1 - alpha * A;
        a0 = 1 + alpha / A;
        a1 = -2 * cosW0;
        a2 = 1 - alpha / A;
    }

    return {
        b0: b0 / a0,
        b1: b1 / a0,
        b2: b2 / a0,
        a0: 1,
        a1: a1 / a0,
        a2: a2 / a0
    };
}

/**
 * Evaluates the magnitude response (in dB) of a biquad at frequency `freq` using
 * the numerically stable sin²(w/2) form.
 */
export function biquadMagnitudeDb(c, freq, fs = DEFAULT_FS) {
    const w = (2 * Math.PI * freq) / fs;
    const sinHalf = Math.sin(w * 0.5);
    const phi = sinHalf * sinHalf;

    const bSum = c.b0 + c.b1 + c.b2;
    const aSum = c.a0 + c.a1 + c.a2;

    const num =
        bSum * bSum -
        4 * (c.b0 * c.b1 + 4 * c.b0 * c.b2 + c.b1 * c.b2) * phi +
        16 * c.b0 * c.b2 * phi * phi;
    const den =
        aSum * aSum -
        4 * (c.a0 * c.a1 + 4 * c.a0 * c.a2 + c.a1 * c.a2) * phi +
        16 * c.a0 * c.a2 * phi * phi;

    if (den <= 0 || num <= 0) return 0;
    return 10 * Math.log10(num / den);
}

/**
 * Precomputes biquad coefficients for all enabled filters in a PEQ bank.
 * @param {Array<{enabled?: boolean, type: string, freq: number, gain: number, q: number}>} filters
 * @param {number} [fs=48000]
 */
export function compilePEQBank(filters, fs = DEFAULT_FS) {
    const compiled = [];
    for (const f of filters || []) {
        if (f.enabled === false) continue;
        if (!Number.isFinite(f.gain) || Math.abs(f.gain) < 1e-9) continue;
        compiled.push(computeBiquadCoeffs(f.type || 'PK', Number(f.freq), Number(f.gain), Number(f.q), fs));
    }
    return compiled;
}

/**
 * Evaluates total PEQ gain in dB at a given frequency.
 */
export function evaluatePEQAtFreq(compiledBank, freq, fs = DEFAULT_FS) {
    let total = 0;
    for (const c of compiledBank) {
        total += biquadMagnitudeDb(c, freq, fs);
    }
    return total;
}

/**
 * Applies a PEQ filter list to curve points (FR, Target, or Preference Bounds).
 */
export function applyPEQToPoints(points, filters, keys = ['db'], fs = DEFAULT_FS) {
    if (!points || points.length === 0) return [];
    const bank = compilePEQBank(filters, fs);
    if (bank.length === 0) return points.map(p => ({ ...p }));

    return points.map(p => {
        const delta = evaluatePEQAtFreq(bank, p.freq, fs);
        const out = { ...p };
        for (const k of keys) {
            if (typeof out[k] === 'number') out[k] += delta;
        }
        return out;
    });
}

/**
 * Computes the recommended negative preamp (dB) so the combined PEQ never exceeds 0 dB.
 */
export function computePreampDb(filters, fs = DEFAULT_FS) {
    const bank = compilePEQBank(filters, fs);
    if (bank.length === 0) return 0;

    const grid = createLogGrid(20, 20000, 48);
    let maxGain = 0;
    for (const f of grid) {
        const g = evaluatePEQAtFreq(bank, f, fs);
        if (g > maxGain) maxGain = g;
    }
    if (maxGain <= 0) return 0;
    return -Math.ceil(maxGain * 10) / 10;
}

/**
 * Exports filters in Equalizer APO text format.
 */
export function exportEqualizerAPO(filters, { fs = DEFAULT_FS } = {}) {
    const preamp = computePreampDb(filters, fs);
    const lines = [`Preamp: ${preamp.toFixed(1)} dB`];

    (filters || []).forEach((f, idx) => {
        const stateStr = f.enabled === false ? 'OFF' : 'ON';
        const typeStr = ['PK', 'LSQ', 'HSQ'].includes(f.type) ? f.type : 'PK';
        const freq = Math.round(Number(f.freq) * 10) / 10;
        const gain = Number(f.gain || 0).toFixed(1);
        const q = Number(f.q || 1).toFixed(2);
        lines.push(`Filter ${idx + 1}: ${stateStr} ${typeStr} Fc ${freq} Hz Gain ${gain} dB Q ${q}`);
    });

    return lines.join('\n');
}

/**
 * Parses Equalizer APO Filter lines into filter objects.
 */
export function parseEqualizerAPO(text) {
    if (typeof text !== 'string') return [];
    const filters = [];
    const lines = text.split(/\r?\n/);

    for (const raw of lines) {
        const line = raw.trim();
        if (!line || !/^Filter\s+\d*\s*:/i.test(line)) continue;

        const m = line.match(
            /^Filter\s+\d*\s*:\s*(ON|OFF)\s+(PK|LSQ|LSC|HSQ|HSC)\s+Fc\s+([0-9.]+)\s*(?:Hz)?\s+Gain\s+([+-]?[0-9.]+)\s*(?:dB)?\s+Q\s+([0-9.]+)/i
        );
        if (!m) continue;

        let type = m[2].toUpperCase();
        if (type === 'LSC') type = 'LSQ';
        if (type === 'HSC') type = 'HSQ';

        const freq = parseFloat(m[3]);
        const gain = parseFloat(m[4]);
        const q = parseFloat(m[5]);
        if (!Number.isFinite(freq) || !Number.isFinite(gain) || !Number.isFinite(q)) continue;

        filters.push({
            enabled: m[1].toUpperCase() === 'ON',
            type,
            freq,
            gain,
            q
        });
    }

    return filters;
}

/**
 * Exports filters in Wavelet GraphicEQ format (127 fine-grained log-spaced bands).
 * Normalizes peak to <= 0.0 dB by default (standard Wavelet/AutoEq behavior).
 */
export function exportWaveletGraphicEQ(filters, { normalizeZeroPeak = true, fs = DEFAULT_FS } = {}) {
    const bank = compilePEQBank(filters, fs);
    const values = WAVELET_127_FREQS.map(f => evaluatePEQAtFreq(bank, f, fs));

    let shift = 0;
    if (normalizeZeroPeak) {
        const maxVal = Math.max(0, ...values);
        if (maxVal > 0) shift = -maxVal;
    }

    const pairs = WAVELET_127_FREQS.map((f, i) => {
        const v = values[i] + shift;
        const clean = Math.abs(v) < 0.05 ? 0 : v;
        return `${f} ${clean.toFixed(1)}`;
    });

    return `GraphicEQ: ${pairs.join('; ')}`;
}

function evalBiquadOnPhiGrid(c, phiGrid, out) {
    const b0 = c.b0, b1 = c.b1, b2 = c.b2;
    const a0 = c.a0, a1 = c.a1, a2 = c.a2;
    const bSum = b0 + b1 + b2;
    const aSum = a0 + a1 + a2;
    const bSumSq = bSum * bSum;
    const aSumSq = aSum * aSum;
    const bMid = 4 * (b0 * b1 + 4 * b0 * b2 + b1 * b2);
    const aMid = 4 * (a0 * a1 + 4 * a0 * a2 + a1 * a2);
    const bHi = 16 * b0 * b2;
    const aHi = 16 * a0 * a2;

    const n = phiGrid.length;
    for (let i = 0; i < n; i++) {
        const phi = phiGrid[i];
        const phi2 = phi * phi;
        const num = bSumSq - bMid * phi + bHi * phi2;
        const den = aSumSq - aMid * phi + aHi * phi2;
        out[i] = (den > 0 && num > 0) ? 10 * Math.log10(num / den) : 0;
    }
}

function centeredSSE(targetArr, approxArr) {
    const n = targetArr.length;
    let sumDiff = 0;
    for (let i = 0; i < n; i++) {
        sumDiff += targetArr[i] - approxArr[i];
    }
    const mean = sumDiff / n;
    let sse = 0;
    for (let i = 0; i < n; i++) {
        const d = (targetArr[i] - approxArr[i]) - mean;
        sse += d * d;
    }
    return sse;
}

function clampVal(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Automatically computes up to `maxBands` parametric EQ filters to match `sourcePoints`
 * to `targetPoints` over `[minFreq, maxFreq]` (with floating constant level alignment).
 *
 * @param {Array<{freq: number, db: number}>} sourcePoints
 * @param {Array<{freq: number, db: number}>} targetPoints
 * @param {Object} [options]
 * @param {number} [options.maxBands=5]
 * @param {number} [options.minFreq=20]
 * @param {number} [options.maxFreq=20000]
 * @param {number} [options.maxGain=15]
 * @param {number} [options.minQ=0.5]
 * @param {number} [options.maxQ=6.0]
 * @param {number} [options.fs=48000]
 * @returns {{ filters: Array<{enabled: boolean, type: string, freq: number, gain: number, q: number}>, rmseBefore: number, rmseAfter: number, usedBands: number }}
 */
export function computeAutoEQ(sourcePoints, targetPoints, options = {}) {
    const maxBands = Math.max(0, Math.floor(Number(options.maxBands) || 0));
    if (!sourcePoints?.length || !targetPoints?.length || maxBands === 0) {
        return { filters: [], rmseBefore: 0, rmseAfter: 0, usedBands: 0 };
    }

    const fs = Number(options.fs) || DEFAULT_FS;
    const maxGain = Number.isFinite(options.maxGain) && options.maxGain > 0 ? options.maxGain : 15;
    const minQ = Number.isFinite(options.minQ) && options.minQ > 0 ? options.minQ : 0.5;
    const maxQ = Number.isFinite(options.maxQ) && options.maxQ >= minQ ? options.maxQ : 6.0;

    const reqMin = Math.max(20, Number(options.minFreq) || 20);
    const reqMax = Math.min(20000, Number(options.maxFreq) || 20000);
    const dataMin = Math.max(sourcePoints[0].freq, targetPoints[0].freq);
    const dataMax = Math.min(sourcePoints[sourcePoints.length - 1].freq, targetPoints[targetPoints.length - 1].freq);
    const loFreq = Math.max(Math.min(reqMin, reqMax), dataMin);
    const hiFreq = Math.min(Math.max(reqMin, reqMax), dataMax);

    if (!(loFreq < hiFreq)) {
        return { filters: [], rmseBefore: 0, rmseAfter: 0, usedBands: 0 };
    }

    const grid = createLogGrid(loFreq, hiFreq, 24);
    const n = grid.length;
    if (n < 2) {
        return { filters: [], rmseBefore: 0, rmseAfter: 0, usedBands: 0 };
    }

    const phiGrid = new Float64Array(n);
    const desired = new Float64Array(n);
    let desiredMean = 0;
    for (let i = 0; i < n; i++) {
        const w = (2 * Math.PI * grid[i]) / fs;
        const s = Math.sin(w * 0.5);
        phiGrid[i] = s * s;

        const sDb = interpolateLogX(sourcePoints, grid[i], 'db', true);
        const tDb = interpolateLogX(targetPoints, grid[i], 'db', true);
        const diff = (tDb ?? 0) - (sDb ?? 0);
        desired[i] = diff;
        desiredMean += diff;
    }
    desiredMean /= n;
    let initSse = 0;
    for (let i = 0; i < n; i++) {
        desired[i] -= desiredMean;
        initSse += desired[i] * desired[i];
    }
    const rmseBefore = Math.sqrt(initSse / n);
    if (rmseBefore < 0.05) {
        return { filters: [], rmseBefore, rmseAfter: rmseBefore, usedBands: 0 };
    }

    const logLo = Math.log2(loFreq);
    const logHi = Math.log2(hiFreq);
    const shelfLoMax = Math.min(hiFreq, 500);
    const shelfHiMin = Math.max(loFreq, 2000);

    const scratch = new Float64Array(n);
    const unitBuf = new Float64Array(n);
    const totalResp = new Float64Array(n);
    const residual = new Float64Array(n);

    function bandBounds(type) {
        if (type === 'LSQ') {
            return { fMin: loFreq, fMax: Math.max(loFreq, shelfLoMax), qMin: 0.4, qMax: 1.2 };
        }
        if (type === 'HSQ') {
            return { fMin: Math.min(hiFreq, shelfHiMin), fMax: hiFreq, qMin: 0.4, qMax: 1.2 };
        }
        return { fMin: loFreq, fMax: hiFreq, qMin: minQ, qMax: maxQ };
    }

    function refineSingleBand(band, targetArr, stepsFreq, stepsGain, stepsQ) {
        const b = bandBounds(band.type);
        const logFMin = Math.log2(b.fMin);
        const logFMax = Math.log2(b.fMax);
        const logQMin = Math.log2(b.qMin);
        const logQMax = Math.log2(b.qMax);

        let curLogF = clampVal(Math.log2(band.freq), logFMin, logFMax);
        let curGain = clampVal(band.gain, -maxGain, maxGain);
        let curLogQ = clampVal(Math.log2(band.q), logQMin, logQMax);

        evalBiquadOnPhiGrid(
            computeBiquadCoeffs(band.type, Math.pow(2, curLogF), curGain, Math.pow(2, curLogQ), fs),
            phiGrid,
            scratch
        );
        let bestSse = centeredSSE(targetArr, scratch);

        for (let s = 0; s < stepsFreq.length; s++) {
            const df = stepsFreq[s];
            const dg = stepsGain[s];
            const dq = stepsQ[s];

            // Coordinate search on gain, logFreq, logQ
            for (const dir of [-1, 1]) {
                const candGain = clampVal(curGain + dir * dg, -maxGain, maxGain);
                if (candGain === curGain) continue;
                evalBiquadOnPhiGrid(
                    computeBiquadCoeffs(band.type, Math.pow(2, curLogF), candGain, Math.pow(2, curLogQ), fs),
                    phiGrid,
                    scratch
                );
                const sse = centeredSSE(targetArr, scratch);
                if (sse < bestSse) {
                    bestSse = sse;
                    curGain = candGain;
                }
            }

            if (logFMax > logFMin) {
                for (const dir of [-1, 1]) {
                    const candLogF = clampVal(curLogF + dir * df, logFMin, logFMax);
                    if (candLogF === curLogF) continue;
                    evalBiquadOnPhiGrid(
                        computeBiquadCoeffs(band.type, Math.pow(2, candLogF), curGain, Math.pow(2, curLogQ), fs),
                        phiGrid,
                        scratch
                    );
                    const sse = centeredSSE(targetArr, scratch);
                    if (sse < bestSse) {
                        bestSse = sse;
                        curLogF = candLogF;
                    }
                }
            }

            if (logQMax > logQMin) {
                for (const dir of [-1, 1]) {
                    const candLogQ = clampVal(curLogQ + dir * dq, logQMin, logQMax);
                    if (candLogQ === curLogQ) continue;
                    evalBiquadOnPhiGrid(
                        computeBiquadCoeffs(band.type, Math.pow(2, curLogF), curGain, Math.pow(2, candLogQ), fs),
                        phiGrid,
                        scratch
                    );
                    const sse = centeredSSE(targetArr, scratch);
                    if (sse < bestSse) {
                        bestSse = sse;
                        curLogQ = candLogQ;
                    }
                }
            }
        }

        band.freq = Math.pow(2, curLogF);
        band.gain = curGain;
        band.q = Math.pow(2, curLogQ);
        return bestSse;
    }

    // Build candidate frequency indices for Stage 1 coarse search (every 2nd grid point)
    const coarseFreqs = [];
    const stride = n > 120 ? 2 : 1;
    for (let i = 0; i < n; i += stride) coarseFreqs.push(grid[i]);
    if (coarseFreqs[coarseFreqs.length - 1] !== grid[n - 1]) coarseFreqs.push(grid[n - 1]);

    const pkQs = [0.7, 1.2, 2.0, 3.5, 5.5].filter(q => q >= minQ && q <= maxQ);
    if (pkQs.length === 0) pkQs.push(clampVal(1.41, minQ, maxQ));

    const allowLSQ = loFreq <= 100 && shelfLoMax > loFreq;
    const allowHSQ = hiFreq >= 10000 && hiFreq > shelfHiMin;
    const lsqFreqs = allowLSQ ? [60, 85, 110, 150, 220].filter(f => f >= loFreq && f <= shelfLoMax) : [];
    const hsqFreqs = allowHSQ ? [4000, 6000, 8000, 10000, 13000].filter(f => f >= shelfHiMin && f <= hiFreq) : [];

    // Stage 1: Greedy sequential band placement
    const bands = [];
    const bandResps = [];
    let currentSse = initSse;

    const coarseStepsF = [0.25, 0.12, 0.05, 0.02];
    const coarseStepsG = [2.0, 1.0, 0.4, 0.15];
    const coarseStepsQ = [0.4, 0.2, 0.1, 0.04];

    for (let bIdx = 0; bIdx < maxBands; bIdx++) {
        // Compute mean-centered residual
        let resMean = 0;
        for (let i = 0; i < n; i++) {
            const r = desired[i] - totalResp[i];
            residual[i] = r;
            resMean += r;
        }
        resMean /= n;
        let resSse = 0;
        for (let i = 0; i < n; i++) {
            residual[i] -= resMean;
            resSse += residual[i] * residual[i];
        }
        currentSse = resSse;
        if (Math.sqrt(currentSse / n) < 0.05) break;

        let bestCand = null;
        let bestApproxSse = currentSse;

        const testCandidate = (type, freq, q) => {
            evalBiquadOnPhiGrid(computeBiquadCoeffs(type, freq, 1.0, q, fs), phiGrid, unitBuf);
            let uMean = 0;
            for (let i = 0; i < n; i++) uMean += unitBuf[i];
            uMean /= n;

            let dotRU = 0;
            let dotUU = 0;
            for (let i = 0; i < n; i++) {
                const uc = unitBuf[i] - uMean;
                dotRU += residual[i] * uc;
                dotUU += uc * uc;
            }
            if (dotUU < 1e-9) return;

            const gOpt = clampVal(dotRU / dotUU, -maxGain, maxGain);
            if (Math.abs(gOpt) < 0.1) return;

            const approxSse = currentSse - 2 * gOpt * dotRU + gOpt * gOpt * dotUU;
            if (approxSse < bestApproxSse) {
                bestApproxSse = approxSse;
                bestCand = { enabled: true, type, freq, gain: gOpt, q };
            }
        };

        for (const freq of coarseFreqs) {
            for (const q of pkQs) {
                testCandidate('PK', freq, q);
            }
        }
        for (const freq of lsqFreqs) testCandidate('LSQ', freq, 0.71);
        for (const freq of hsqFreqs) testCandidate('HSQ', freq, 0.71);

        if (!bestCand) break;

        const refinedSse = refineSingleBand(bestCand, residual, coarseStepsF, coarseStepsG, coarseStepsQ);
        const curRmse = Math.sqrt(currentSse / n);
        const newRmse = Math.sqrt(refinedSse / n);
        if (curRmse - newRmse < 0.01 || Math.abs(bestCand.gain) < 0.1) break;

        const resp = new Float64Array(n);
        evalBiquadOnPhiGrid(
            computeBiquadCoeffs(bestCand.type, bestCand.freq, bestCand.gain, bestCand.q, fs),
            phiGrid,
            resp
        );
        for (let i = 0; i < n; i++) totalResp[i] += resp[i];

        bands.push(bestCand);
        bandResps.push(resp);
        currentSse = refinedSse;
    }

    // Stage 2: Joint multi-band coordinate descent refinement
    const fineStepsF = [0.15, 0.06, 0.02, 0.008];
    const fineStepsG = [1.0, 0.4, 0.15, 0.05];
    const fineStepsQ = [0.25, 0.1, 0.04, 0.015];
    const remTarget = new Float64Array(n);

    if (bands.length > 1) {
        let prevRmse = Math.sqrt(centeredSSE(desired, totalResp) / n);
        for (let pass = 0; pass < 8; pass++) {
            for (let b = 0; b < bands.length; b++) {
                const resp = bandResps[b];
                for (let i = 0; i < n; i++) {
                    totalResp[i] -= resp[i];
                    remTarget[i] = desired[i] - totalResp[i];
                }

                refineSingleBand(bands[b], remTarget, fineStepsF, fineStepsG, fineStepsQ);

                evalBiquadOnPhiGrid(
                    computeBiquadCoeffs(bands[b].type, bands[b].freq, bands[b].gain, bands[b].q, fs),
                    phiGrid,
                    resp
                );
                for (let i = 0; i < n; i++) {
                    totalResp[i] += resp[i];
                }
            }

            const newRmse = Math.sqrt(centeredSSE(desired, totalResp) / n);
            if (prevRmse - newRmse < 1e-4) break;
            prevRmse = newRmse;
        }
    }

    // Stage 3: Clean up, round, and sort by frequency
    const cleaned = bands
        .map(b => ({
            enabled: true,
            type: b.type,
            freq: b.freq >= 100 ? Math.round(b.freq) : Math.round(b.freq * 10) / 10,
            gain: Math.round(b.gain * 10) / 10,
            q: Math.round(b.q * 100) / 100
        }))
        .filter(b => Math.abs(b.gain) >= 0.1)
        .sort((a, b) => a.freq - b.freq);

    // Evaluate exact RMSE of final rounded filters
    const finalResp = new Float64Array(n);
    for (const f of cleaned) {
        evalBiquadOnPhiGrid(computeBiquadCoeffs(f.type, f.freq, f.gain, f.q, fs), phiGrid, scratch);
        for (let i = 0; i < n; i++) finalResp[i] += scratch[i];
    }
    const rmseAfter = Math.sqrt(centeredSSE(desired, finalResp) / n);

    return {
        filters: cleaned,
        rmseBefore,
        rmseAfter,
        usedBands: cleaned.length
    };
}
