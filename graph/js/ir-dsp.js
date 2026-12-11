'use strict';

import { MIN_FREQ, MAX_FREQ, createLogGrid, interpolateLogX } from './dsp.js';

/**
 * Returns the smallest power of 2 >= n.
 * @param {number} n
 * @returns {number}
 */
export function nextPow2(n) {
    let p = 1;
    while (p < n) p <<= 1;
    return p;
}

/**
 * In-place iterative Radix-2 Cooley-Tukey FFT.
 * re and im must be Float64Array of equal power-of-2 length.
 * @param {Float64Array} re
 * @param {Float64Array} im
 * @param {boolean} [inverse=false]
 */
export function fft(re, im, inverse = false) {
    const n = re.length;
    if (n <= 1) return;

    // Bit-reversal permutation
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) {
            j ^= bit;
        }
        j ^= bit;
        if (i < j) {
            let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
            tmp = im[i]; im[i] = im[j]; im[j] = tmp;
        }
    }

    const dir = inverse ? 1 : -1;
    for (let len = 2; len <= n; len <<= 1) {
        const half = len >> 1;
        const ang = (dir * 2 * Math.PI) / len;
        const wLenRe = Math.cos(ang);
        const wLenIm = Math.sin(ang);

        for (let i = 0; i < n; i += len) {
            let wRe = 1;
            let wIm = 0;
            for (let j = 0; j < half; j++) {
                const uRe = re[i + j];
                const uIm = im[i + j];
                const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
                const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;

                re[i + j] = uRe + vRe;
                im[i + j] = uIm + vIm;
                re[i + j + half] = uRe - vRe;
                im[i + j + half] = uIm - vIm;

                const nextWRe = wRe * wLenRe - wIm * wLenIm;
                wIm = wRe * wLenIm + wIm * wLenRe;
                wRe = nextWRe;
            }
        }
    }

    if (inverse) {
        const invN = 1 / n;
        for (let i = 0; i < n; i++) {
            re[i] *= invN;
            im[i] *= invN;
        }
    }
}

/**
 * Convenience wrapper for inverse FFT.
 * @param {Float64Array} re
 * @param {Float64Array} im
 */
export function ifft(re, im) {
    fft(re, im, true);
}

/**
 * Generates an exponential (logarithmic) sine sweep and its matched inverse filter (Farina method).
 *
 * @param {number} sampleRate
 * @param {number} durationSec
 * @param {number} [startFreq=20]
 * @param {number} [endFreq=20000]
 * @param {number} [fadeSec=0.02]
 * @returns {{ sweep: Float32Array, inverse: Float32Array, L: number, startFreq: number, endFreq: number, sampleRate: number }}
 */
export function generateLogSineSweep(sampleRate, durationSec, startFreq = 20, endFreq = 20000, fadeSec = 0.02) {
    const safeEnd = Math.min(endFreq, sampleRate * 0.48);
    const safeStart = Math.max(5, Math.min(startFreq, safeEnd * 0.5));
    const n = Math.max(256, Math.round(sampleRate * durationSec));
    const T = n / sampleRate;
    const lnRatio = Math.log(safeEnd / safeStart);
    const L = T / lnRatio;
    const K = 2 * Math.PI * safeStart * L;

    const sweep = new Float32Array(n);
    const fadeInSamples = Math.min(Math.floor(n * 0.1), Math.round(sampleRate * fadeSec));
    const fadeOutSamples = Math.min(Math.floor(n * 0.05), Math.round(sampleRate * Math.min(fadeSec, 0.01)));

    for (let i = 0; i < n; i++) {
        const t = i / sampleRate;
        let v = Math.sin(K * (Math.exp(t / L) - 1));
        if (i < fadeInSamples) {
            v *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeInSamples));
        } else if (i >= n - fadeOutSamples) {
            const k = n - 1 - i;
            v *= 0.5 * (1 - Math.cos((Math.PI * k) / fadeOutSamples));
        }
        sweep[i] = v;
    }

    // Time-reversed sweep with -6 dB/oct amplitude modulation exp(-t/L)
    const inverse = new Float32Array(n);
    // Normalization so convolving sweep * inverse produces a ~1.0 peak impulse
    const norm = 2 / (L * sampleRate);
    for (let i = 0; i < n; i++) {
        const t = i / sampleRate;
        inverse[i] = sweep[n - 1 - i] * Math.exp(-t / L) * norm;
    }

    return { sweep, inverse, L, startFreq: safeStart, endFreq: safeEnd, sampleRate };
}

/**
 * Generates a white noise buffer in [-1, 1] normalized to -12 dBFS RMS (~0.25).
 * @param {number} length
 * @returns {Float32Array}
 */
export function generateWhiteNoiseBuffer(length) {
    const out = new Float32Array(length);
    let sumSq = 0;
    for (let i = 0; i < length; i++) {
        const v = Math.random() * 2 - 1;
        out[i] = v;
        sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, length));
    const scale = rms > 0 ? 0.25 / rms : 1;
    for (let i = 0; i < length; i++) out[i] = Math.max(-0.99, Math.min(0.99, out[i] * scale));
    return out;
}

/**
 * Generates a pink noise buffer (-3 dB/oct, Paul Kellet filter) normalized to ~0.25 RMS.
 * @param {number} length
 * @returns {Float32Array}
 */
export function generatePinkNoiseBuffer(length) {
    const out = new Float32Array(length);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    // Warm up filter state
    for (let i = 0; i < 1024; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        b6 = w * 0.115926;
    }
    let sumSq = 0;
    for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        const v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
        out[i] = v;
        sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, length));
    const scale = rms > 0 ? 0.25 / rms : 1;
    for (let i = 0; i < length; i++) out[i] = Math.max(-0.99, Math.min(0.99, out[i] * scale));
    return out;
}

/**
 * Deconvolves a recorded sine sweep with its inverse filter via FFT linear convolution.
 * @param {!Float32Array} recorded
 * @param {!Float32Array} inverse
 * @return {!Float32Array}
 */
export function deconvolveSweep(recorded, inverse) {
    const outLen = recorded.length + inverse.length - 1;
    const fftLen = nextPow2(outLen);

    const aRe = new Float64Array(fftLen);
    const aIm = new Float64Array(fftLen);
    const bRe = new Float64Array(fftLen);
    const bIm = new Float64Array(fftLen);

    for (let i = 0; i < recorded.length; i++) aRe[i] = recorded[i];
    for (let i = 0; i < inverse.length; i++) bRe[i] = inverse[i];

    fft(aRe, aIm, false);
    fft(bRe, bIm, false);

    for (let i = 0; i < fftLen; i++) {
        const re = aRe[i] * bRe[i] - aIm[i] * bIm[i];
        const im = aRe[i] * bIm[i] + aIm[i] * bRe[i];
        aRe[i] = re;
        aIm[i] = im;
    }

    ifft(aRe, aIm);

    const ir = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
        ir[i] = aRe[i];
    }
    return ir;
}

/**
 * Finds the sample index with maximum absolute amplitude in an impulse response.
 * @param {!Float32Array|!Array<number>} ir
 * @return {{peakIndex: number, peakValue: number}}
 */
export function findIRPeak(ir) {
    let peakIndex = 0;
    let peakValue = 0;
    for (let i = 0; i < ir.length; i++) {
        const a = Math.abs(ir[i]);
        if (a > peakValue) {
            peakValue = a;
            peakIndex = i;
        }
    }
    return { peakIndex, peakValue };
}

/**
 * Gates an impulse response around its peak using startMs (typically negative, e.g. -5 ms)
 * and endMs (typically positive, e.g. +100 ms), with smooth half-Hann tapers at both ends.
 *
 * @param {!Float32Array} ir
 * @param {number} sampleRate
 * @param {number} startMs Relative to peak (ms)
 * @param {number} endMs Relative to peak (ms)
 * @param {number=} taperMs Taper duration at gate edges (ms)
 * @param {?number=} overridePeakIndex
 * @return {{gated: !Float32Array, peakIndex: number, startSample: number, endSample: number, gatedPeakIndex: number}}
 */
export function gateImpulseResponse(ir, sampleRate, startMs, endMs, taperMs = 1, overridePeakIndex = null) {
    const peakIndex = Number.isInteger(overridePeakIndex) ? overridePeakIndex : findIRPeak(ir).peakIndex;
    const loMs = Math.min(startMs, endMs);
    const hiMs = Math.max(startMs, endMs);

    const startSample = Math.max(0, Math.min(ir.length - 1, Math.round(peakIndex + (loMs / 1000) * sampleRate)));
    const endSample = Math.max(startSample + 1, Math.min(ir.length, Math.round(peakIndex + (hiMs / 1000) * sampleRate)));
    const len = endSample - startSample;
    const gated = new Float32Array(len);

    for (let i = 0; i < len; i++) {
        gated[i] = ir[startSample + i];
    }

    const gatedPeakIndex = Math.max(0, Math.min(len - 1, peakIndex - startSample));
    const maxTaperSamples = Math.max(0, Math.round((taperMs / 1000) * sampleRate));

    // Left half-Hann taper (never extends past peak)
    const leftTaper = Math.min(maxTaperSamples, Math.max(0, gatedPeakIndex));
    if (leftTaper > 1) {
        for (let i = 0; i < leftTaper; i++) {
            gated[i] *= 0.5 * (1 - Math.cos((Math.PI * i) / leftTaper));
        }
    }

    // Right half-Hann taper (never extends past peak)
    const rightAvail = Math.max(0, len - 1 - gatedPeakIndex);
    const rightTaper = Math.min(maxTaperSamples, rightAvail);
    if (rightTaper > 1) {
        for (let i = 0; i < rightTaper; i++) {
            const idx = len - 1 - i;
            gated[idx] *= 0.5 * (1 - Math.cos((Math.PI * i) / rightTaper));
        }
    }

    return { gated, peakIndex: /** @type {number} */ (peakIndex), startSample, endSample, gatedPeakIndex };
}

/**
 * Converts a (gated) impulse response to a frequency response curve on a logarithmic grid,
 * preserving phase (referenced to the IR peak so propagation delay is removed).
 *
 * @param {!Float32Array} gatedIR
 * @param {number} sampleRate
 * @param {{minFreq: (number|undefined), maxFreq: (number|undefined), ppo: (number|undefined), peakOffset: (number|undefined), calibrationPoints: (?Array<{freq: number, db: number}>|undefined)}=} options
 * @return {!Array<{freq: number, db: number, phase: number}>}
 */
export function impulseResponseToFR(gatedIR, sampleRate, options = {}) {
    if (!gatedIR || gatedIR.length < 4 || !sampleRate) return [];

    const minFreq = Number.isFinite(options.minFreq) && options.minFreq > 0 ? options.minFreq : MIN_FREQ;
    const nyquist = sampleRate * 0.5;
    const maxFreq = Math.min(
        Number.isFinite(options.maxFreq) && options.maxFreq > minFreq ? options.maxFreq : MAX_FREQ,
        nyquist * 0.96
    );
    const ppo = Number.isFinite(options.ppo) && options.ppo > 0 ? options.ppo : 48;
    const peakOffset = Number.isInteger(options.peakOffset) ? options.peakOffset : findIRPeak(gatedIR).peakIndex;

    // Zero-pad to at least 16384 for crisp low-frequency FFT resolution (~2.9 Hz @ 48 kHz)
    const fftLen = Math.max(16384, nextPow2(gatedIR.length));
    const re = new Float64Array(fftLen);
    const im = new Float64Array(fftLen);
    for (let i = 0; i < gatedIR.length; i++) re[i] = gatedIR[i];

    fft(re, im, false);

    const binHz = sampleRate / fftLen;
    const halfBins = fftLen >> 1;
    const freqs = createLogGrid(minFreq, maxFreq, ppo);
    const cal = options.calibrationPoints && options.calibrationPoints.length >= 2 ? options.calibrationPoints : null;

    const result = [];
    const halfStepRatio = Math.pow(2, 0.5 / ppo);

    for (const freq of freqs) {
        const fLo = freq / halfStepRatio;
        const fHi = freq * halfStepRatio;
        const binLo = Math.max(1, Math.ceil(fLo / binHz));
        const binHi = Math.min(halfBins - 1, Math.floor(fHi / binHz));

        let magSq;
        let phase;

        if (binHi > binLo) {
            // Multiple FFT bins inside this log-grid step: average power and complex phase
            let sumPow = 0;
            let sumRe = 0;
            let sumIm = 0;
            const count = binHi - binLo + 1;
            for (let b = binLo; b <= binHi; b++) {
                const r = re[b];
                const m = im[b];
                sumPow += r * r + m * m;
                // Remove linear delay phase of peakOffset
                const delayAngle = (2 * Math.PI * b * peakOffset) / fftLen;
                const c = Math.cos(delayAngle);
                const s = Math.sin(delayAngle);
                sumRe += r * c - m * s;
                sumIm += r * s + m * c;
            }
            magSq = sumPow / count;
            phase = Math.atan2(sumIm, sumRe);
        } else {
            // Interpolate between adjacent FFT bins
            const exactBin = freq / binHz;
            const b0 = Math.max(1, Math.min(halfBins - 2, Math.floor(exactBin)));
            const b1 = b0 + 1;
            const t = Math.max(0, Math.min(1, exactBin - b0));

            const m0 = Math.hypot(re[b0], im[b0]);
            const m1 = Math.hypot(re[b1], im[b1]);
            const mag = m0 + t * (m1 - m0);
            magSq = mag * mag;

            const a0 = (2 * Math.PI * b0 * peakOffset) / fftLen;
            const r0 = re[b0] * Math.cos(a0) - im[b0] * Math.sin(a0);
            const i0 = re[b0] * Math.sin(a0) + im[b0] * Math.cos(a0);
            const a1 = (2 * Math.PI * b1 * peakOffset) / fftLen;
            const r1 = re[b1] * Math.cos(a1) - im[b1] * Math.sin(a1);
            const i1 = re[b1] * Math.sin(a1) + im[b1] * Math.cos(a1);
            phase = Math.atan2(i0 + t * (i1 - i0), r0 + t * (r1 - r0));
        }

        let db = 10 * Math.log10(Math.max(1e-24, magSq));
        if (cal) {
            const calDb = interpolateLogX(cal, freq, 'db', true);
            if (calDb !== null) db -= calDb;
        }
        result.push({ freq, db, phase });
    }

    return result;
}

/**
 * Creates a Hann window of length n.
 * @param {number} n
 * @returns {Float64Array}
 */
export function createHannWindow(n) {
    const win = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    }
    return win;
}

/**
 * Computes single-sided power spectrum of a real time-domain frame (with Hann window).
 * @param {Float32Array} frame
 * @param {Float64Array} window
 * @returns {Float64Array} length = frame.length / 2
 */
export function computeFramePowerSpectrum(frame, window) {
    const n = frame.length;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        re[i] = frame[i] * window[i];
    }
    fft(re, im, false);
    const half = n >> 1;
    const pow = new Float64Array(half);
    const scale = 1 / (n * n);
    for (let i = 0; i < half; i++) {
        pow[i] = (re[i] * re[i] + im[i] * im[i]) * scale;
    }
    return pow;
}

/**
 * Converts accumulated averaged power spectrum from pink or white noise measurement into an FR curve.
 * For pink noise, compensates for the -3 dB/oct (1/f) reference spectrum by multiplying power by f / 1000.
 *
 * @param {!Float64Array} avgPower
 * @param {number} sampleRate
 * @param {string=} noiseType
 * @param {{minFreq: (number|undefined), maxFreq: (number|undefined), ppo: (number|undefined), calibrationPoints: (?Array<{freq: number, db: number}>|undefined)}=} options
 * @return {!Array<{freq: number, db: number}>}
 */
export function noisePowerSpectrumToFR(avgPower, sampleRate, noiseType = 'pink', options = {}) {
    if (!avgPower || avgPower.length < 4 || !sampleRate) return [];
    const fftLen = avgPower.length * 2;
    const binHz = sampleRate / fftLen;
    const minFreq = Number.isFinite(options.minFreq) && options.minFreq > 0 ? options.minFreq : MIN_FREQ;
    const maxFreq = Math.min(
        Number.isFinite(options.maxFreq) && options.maxFreq > minFreq ? options.maxFreq : MAX_FREQ,
        sampleRate * 0.48
    );
    const ppo = Number.isFinite(options.ppo) && options.ppo > 0 ? options.ppo : 48;
    const cal = options.calibrationPoints && options.calibrationPoints.length >= 2 ? options.calibrationPoints : null;

    const freqs = createLogGrid(minFreq, maxFreq, ppo);
    const halfStepRatio = Math.pow(2, 0.5 / ppo);
    const result = [];

    for (const freq of freqs) {
        const binLo = Math.max(1, Math.ceil((freq / halfStepRatio) / binHz));
        const binHi = Math.min(avgPower.length - 1, Math.floor((freq * halfStepRatio) / binHz));

        let p;
        if (binHi > binLo) {
            let sum = 0;
            for (let b = binLo; b <= binHi; b++) sum += avgPower[b];
            p = sum / (binHi - binLo + 1);
        } else {
            const exact = freq / binHz;
            const b0 = Math.max(1, Math.min(avgPower.length - 2, Math.floor(exact)));
            const t = Math.max(0, Math.min(1, exact - b0));
            p = avgPower[b0] + t * (avgPower[b0 + 1] - avgPower[b0]);
        }

        // Pink noise has PSD proportional to 1/f; multiply by f / 1000 to flatten reference
        if (noiseType === 'pink') {
            p *= (freq / 1000);
        }

        let db = 10 * Math.log10(Math.max(1e-24, p));
        if (cal) {
            const calDb = interpolateLogX(cal, freq, 'db', true);
            if (calDb !== null) db -= calDb;
        }
        result.push({ freq, db });
    }

    return result;
}

/**
 * Encodes one or more Float32Array channels into a standard RIFF WAVE ArrayBuffer.
 * Supports 32-bit IEEE float (bitDepth = 32) and 16-bit PCM (bitDepth = 16).
 *
 * @param {!Array<!Float32Array>|!Float32Array} channelsInput
 * @param {number} sampleRate
 * @param {number=} bitDepth
 * @return {!ArrayBuffer}
 */
export function encodeWav(channelsInput, sampleRate, bitDepth = 32) {
    const channels = Array.isArray(channelsInput) ? channelsInput : [channelsInput];
    const numChannels = channels.length;
    const numFrames = channels[0]?.length || 0;
    const isFloat = bitDepth === 32;
    const bytesPerSample = isFloat ? 4 : 2;
    const blockAlign = numChannels * bytesPerSample;
    const byteRate = sampleRate * blockAlign;
    const dataSize = numFrames * blockAlign;

    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
        for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, isFloat ? 3 : 1, true); // 3 = IEEE float, 1 = PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, Math.round(sampleRate), true);
    view.setUint32(28, Math.round(byteRate), true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitDepth, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    let offset = 44;
    if (isFloat) {
        for (let i = 0; i < numFrames; i++) {
            for (let ch = 0; ch < numChannels; ch++) {
                view.setFloat32(offset, channels[ch][i] || 0, true);
                offset += 4;
            }
        }
    } else {
        for (let i = 0; i < numFrames; i++) {
            for (let ch = 0; ch < numChannels; ch++) {
                const s = Math.max(-1, Math.min(1, channels[ch][i] || 0));
                view.setInt16(offset, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
                offset += 2;
            }
        }
    }

    return buffer;
}

/**
 * Pure-JS RIFF WAVE decoder supporting 16-bit, 24-bit, 32-bit PCM and 32-bit IEEE float.
 *
 * @param {!ArrayBuffer} arrayBuffer
 * @return {{sampleRate: number, numChannels: number, channels: !Array<!Float32Array>, bitDepth: number}}
 */
export function decodeWav(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    if (arrayBuffer.byteLength < 44) throw new Error('WAV file too small');

    const readStr = (off, len) => {
        let s = '';
        for (let i = 0; i < len; i++) s += String.fromCharCode(view.getUint8(off + i));
        return s;
    };

    if (readStr(0, 4) !== 'RIFF' || readStr(8, 4) !== 'WAVE') {
        throw new Error('Not a valid RIFF/WAVE file');
    }

    let audioFormat = 1;
    let numChannels = 1;
    let sampleRate = 48000;
    let bitDepth = 16;
    let dataOffset = -1;
    let dataSize = 0;

    let offset = 12;
    while (offset + 8 <= arrayBuffer.byteLength) {
        const chunkId = readStr(offset, 4);
        const chunkSize = view.getUint32(offset + 4, true);
        const chunkStart = offset + 8;

        if (chunkId === 'fmt ') {
            audioFormat = view.getUint16(chunkStart, true);
            numChannels = view.getUint16(chunkStart + 2, true);
            sampleRate = view.getUint32(chunkStart + 4, true);
            bitDepth = view.getUint16(chunkStart + 14, true);
            if (audioFormat === 0xfffe && chunkSize >= 40) {
                // WAVE_FORMAT_EXTENSIBLE subformat GUID first 2 bytes
                audioFormat = view.getUint16(chunkStart + 24, true);
            }
        } else if (chunkId === 'data') {
            dataOffset = chunkStart;
            dataSize = Math.min(chunkSize, arrayBuffer.byteLength - chunkStart);
            break;
        }

        offset = chunkStart + chunkSize + (chunkSize & 1);
    }

    if (dataOffset === -1 || numChannels < 1) {
        throw new Error('WAV data chunk not found');
    }

    const bytesPerSample = bitDepth / 8;
    const numFrames = Math.floor(dataSize / (numChannels * bytesPerSample));
    const channels = Array.from({ length: numChannels }, () => new Float32Array(numFrames));

    let pos = dataOffset;
    for (let i = 0; i < numFrames; i++) {
        for (let ch = 0; ch < numChannels; ch++) {
            let v = 0;
            if (audioFormat === 3 && bitDepth === 32) {
                v = view.getFloat32(pos, true);
            } else if (audioFormat === 3 && bitDepth === 64) {
                v = view.getFloat64(pos, true);
            } else if (bitDepth === 16) {
                v = view.getInt16(pos, true) / 32768;
            } else if (bitDepth === 24) {
                const b0 = view.getUint8(pos);
                const b1 = view.getUint8(pos + 1);
                const b2 = view.getUint8(pos + 2);
                let val = (b2 << 16) | (b1 << 8) | b0;
                if (val & 0x800000) val |= ~0xffffff;
                v = val / 8388608;
            } else if (bitDepth === 32) {
                v = view.getInt32(pos, true) / 2147483648;
            } else if (bitDepth === 8) {
                v = (view.getUint8(pos) - 128) / 128;
            } else {
                throw new Error(`Unsupported WAV format (${audioFormat}, ${bitDepth}-bit)`);
            }
            channels[ch][i] = v;
            pos += bytesPerSample;
        }
    }

    return { sampleRate, numChannels, channels, bitDepth };
}
