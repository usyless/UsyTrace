'use strict';

import {
    MIN_FREQ,
    MAX_FREQ,
    DEFAULT_PIVOT_FREQ,
    parseFRData,
    applySmoothing,
    formatCurveExport
} from '../../shared/fr-dsp.js';

export {
    MIN_FREQ,
    MAX_FREQ,
    DEFAULT_PIVOT_FREQ,
    parseFRData,
    applySmoothing,
    formatCurveExport
};

/**
 * Parses a CSV or TXT preference bound target (freq, db, upper_db, lower_db).
 * @param {string} text
 * @returns {Array<{freq: number, db: number, upper: number, lower: number}>}
 */
export function parsePreferenceBounds(text) {
    if (typeof text !== 'string') return [];
    const points = [];
    const lines = text.split(/\r?\n/);

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('*') || line.startsWith('#') || line.startsWith('//')) continue;

        const parts = line.split(/[\s,;]+/).filter(Boolean);
        if (parts.length < 4) continue;

        const freq = Number(parts[0]);
        const db = Number(parts[1]);
        const boundA = Number(parts[2]);
        const boundB = Number(parts[3]);
        if (
            !Number.isFinite(freq) || freq <= 0 ||
            !Number.isFinite(db) ||
            !Number.isFinite(boundA) ||
            !Number.isFinite(boundB)
        ) {
            continue;
        }

        const upper = Math.max(boundA, boundB);
        const lower = Math.min(boundA, boundB);
        points.push({ freq, db, upper, lower });
    }

    if (points.length === 0) return [];

    points.sort((a, b) => a.freq - b.freq);

    const deduped = [];
    for (const pt of points) {
        if (deduped.length > 0 && deduped[deduped.length - 1].freq === pt.freq) {
            deduped[deduped.length - 1] = pt;
        } else {
            deduped.push(pt);
        }
    }
    return deduped;
}

/**
 * Strips common FR file extensions (.csv, .txt).
 * @param {string} filename
 * @returns {string}
 */
export function stripExtension(filename) {
    return String(filename || '').replace(/\.(csv|txt|tsv|fr)$/i, '').trim();
}

/**
 * Detects an explicit or potential L/R channel suffix from a filename stem.
 * Returns { stem, explicitBase, explicitChannel, suffixBase, suffixChannel }.
 * @param {string} filename
 */
export function parseChannelInfo(filename) {
    const stem = stripExtension(filename);

    // Explicit separator: "HD600 L", "HD600_R", "HD600-L", "HD600.R"
    let m = stem.match(/^(.*?)[\s_\-.]+([LR])$/i);
    if (m && m[1].trim().length > 0) {
        return {
            stem,
            base: m[1].trim(),
            channel: m[2].toUpperCase(),
            explicit: true
        };
    }

    // Parenthesized or bracketed: "HD600 (L)", "HD600[R]"
    m = stem.match(/^(.*?)\s*[\(\[]([LR])[\)\]]$/i);
    if (m && m[1].trim().length > 0) {
        return {
            stem,
            base: m[1].trim(),
            channel: m[2].toUpperCase(),
            explicit: true
        };
    }

    // Direct trailing L or R without separator (e.g. "HD600L" / "HD600R")
    // Only paired when the opposite-channel counterpart with the exact same base exists.
    m = stem.match(/^(.+)([LR])$/i);
    if (m && m[1].trim().length > 0) {
        return {
            stem,
            base: m[1].trim(),
            channel: m[2].toUpperCase(),
            explicit: false
        };
    }

    return {
        stem,
        base: stem,
        channel: null,
        explicit: false
    };
}

/**
 * Checks whether two filenames form an L/R pair.
 * Returns { baseName, leftIsFirst } if they match, or null otherwise.
 * @param {string} nameA
 * @param {string} nameB
 */
export function matchLRPair(nameA, nameB) {
    const infoA = parseChannelInfo(nameA);
    const infoB = parseChannelInfo(nameB);

    if (!infoA.channel || !infoB.channel) return null;
    if (infoA.channel === infoB.channel) return null;
    if (infoA.base.toLowerCase() !== infoB.base.toLowerCase()) return null;

    return {
        baseName: infoA.base,
        leftIsFirst: infoA.channel === 'L'
    };
}

/**
 * Binary-search log-frequency linear interpolation.
 * Returns null if freq is outside [points[0].freq, points[n-1].freq] unless clamp=true.
 * @param {Array<Object>} points
 * @param {number} freq
 * @param {string} [key='db']
 * @param {boolean} [clamp=false]
 * @returns {number|null}
 */
export function interpolateLogX(points, freq, key = 'db', clamp = false) {
    const n = points.length;
    if (n === 0 || !Number.isFinite(freq) || freq <= 0) return null;
    if (n === 1) return clamp || points[0].freq === freq ? points[0][key] : null;

    if (freq <= points[0].freq) {
        return (clamp || freq === points[0].freq) ? points[0][key] : null;
    }
    if (freq >= points[n - 1].freq) {
        return (clamp || freq === points[n - 1].freq) ? points[n - 1][key] : null;
    }

    let lo = 0;
    let hi = n - 1;
    while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (points[mid].freq <= freq) lo = mid;
        else hi = mid;
    }

    const p0 = points[lo];
    const p1 = points[hi];
    const logF = Math.log2(freq);
    const log0 = Math.log2(p0.freq);
    const log1 = Math.log2(p1.freq);
    const t = log1 === log0 ? 0 : (logF - log0) / (log1 - log0);
    return p0[key] + t * (p1[key] - p0[key]);
}

/**
 * Generates a logarithmic frequency grid between minFreq and maxFreq at given PPO.
 * @param {number=} minFreq
 * @param {number=} maxFreq
 * @param {number=} ppo
 * @return {!Array<number>}
 */
export function createLogGrid(minFreq = MIN_FREQ, maxFreq = MAX_FREQ, ppo = 48) {
    const freqs = [];
    const octaves = Math.log2(maxFreq / minFreq);
    const steps = Math.max(1, Math.round(octaves * ppo));
    for (let i = 0; i <= steps; i++) {
        const f = minFreq * Math.pow(2, (octaves * i) / steps);
        freqs.push(f);
    }
    return freqs;
}

/**
 * Averages two channel curves (L and R) in dB on a common logarithmic grid
 * over their overlapping frequency range.
 * @param {!Array<{freq: number, db: number}>} leftPoints
 * @param {!Array<{freq: number, db: number}>} rightPoints
 * @return {!Array<{freq: number, db: number}>}
 */
export function averageChannelCurves(leftPoints, rightPoints) {
    if (!leftPoints.length || !rightPoints.length) return [];

    const minF = Math.max(leftPoints[0].freq, rightPoints[0].freq);
    const maxF = Math.min(leftPoints[leftPoints.length - 1].freq, rightPoints[rightPoints.length - 1].freq);
    if (minF > maxF) return [];

    const freqSet = new Set();
    for (const p of leftPoints) {
        if (p.freq >= minF && p.freq <= maxF) freqSet.add(p.freq);
    }
    for (const p of rightPoints) {
        if (p.freq >= minF && p.freq <= maxF) freqSet.add(p.freq);
    }
    const freqs = Array.from(freqSet).sort((a, b) => a - b);

    const result = [];
    for (const freq of freqs) {
        const lDb = interpolateLogX(leftPoints, freq, 'db', false);
        const rDb = interpolateLogX(rightPoints, freq, 'db', false);
        if (lDb !== null && rDb !== null) {
            result.push({ freq, db: (lDb + rDb) * 0.5 });
        }
    }
    return result;
}

/**
 * Applies a linear dB/octave tilt pivoted at pivotFreq (default 1000 Hz).
 * @param {!Array<!Object>} points
 * @param {number} tiltDbPerOct
 * @param {number=} pivotFreq
 * @param {!Array<string>=} keys
 * @return {!Array<!Object>}
 */
export function applyTilt(points, tiltDbPerOct, pivotFreq = DEFAULT_PIVOT_FREQ, keys = ['db']) {
    if (!tiltDbPerOct || !Number.isFinite(tiltDbPerOct) || !points.length) {
        return points.map(p => ({ ...p }));
    }
    const safePivot = pivotFreq > 0 ? pivotFreq : DEFAULT_PIVOT_FREQ;
    const keyList = keys || ['db'];
    return points.map(p => {
        const delta = tiltDbPerOct * Math.log2(p.freq / safePivot);
        const out = { ...p };
        for (const k of keyList) {
            if (typeof out[k] === 'number') out[k] += delta;
        }
        return out;
    });
}

/**
 * Subtracts targetPoints (interpolated in log-freq) from points.
 * @param {!Array<!Object>} points
 * @param {?Array<{freq: number, db: number}>} targetPoints
 * @param {!Array<string>=} keys
 * @return {!Array<!Object>}
 */
export function applyCompensation(points, targetPoints, keys = ['db']) {
    if (!targetPoints || targetPoints.length === 0) {
        return points.map(p => ({ ...p }));
    }
    const result = [];
    for (const p of points) {
        const tDb = interpolateLogX(targetPoints, p.freq, 'db', false);
        if (tDb === null) continue;
        const out = { ...p };
        for (const k of keys) {
            if (typeof out[k] === 'number') out[k] -= tDb;
        }
        result.push(out);
    }
    return result;
}

/**
 * Computes the uniform log-frequency average dB of a curve over [lo, hi].
 * @param {!Array<{freq: number, db: number}>} points
 * @param {number} lo
 * @param {number} hi
 * @return {?number}
 */
function averageDbInLogRange(points, lo, hi) {
    if (!points.length) return null;
    if (lo === hi) {
        return interpolateLogX(points, lo, 'db', true);
    }

    // Sample uniformly in log-frequency space for true perceptual octave-weighted average
    const sampleCount = 128;
    const logLo = Math.log2(lo);
    const logHi = Math.log2(hi);
    let sum = 0;
    let count = 0;
    for (let i = 0; i <= sampleCount; i++) {
        const f = Math.pow(2, logLo + ((logHi - logLo) * i) / sampleCount);
        const v = interpolateLogX(points, f, 'db', false);
        if (v !== null) {
            sum += v;
            count++;
        }
    }
    if (count === 0) {
        // Fallback to average of all available points
        let s = 0;
        for (const p of points) s += p.db;
        return s / points.length;
    }
    return sum / count;
}

/**
 * Computes the normalization dB offset for a curve.
 * @param {!Array<{freq: number, db: number}>} points
 * @param {string} mode
 * @param {{freq: (number|undefined), useRange: (boolean|undefined), rangeOctaves: (number|undefined), avgMinFreq: (number|undefined), avgMaxFreq: (number|undefined), refDb: (number|undefined)}=} options
 * @return {number}
 */
export function computeNormalizationOffset(points, mode, options = {}) {
    if (!points.length || mode === 'none') return 0;

    const refDb = Number.isFinite(options.refDb) ? options.refDb : 0;

    if (mode === 'freq') {
        const targetFreq = Number.isFinite(options.freq) && options.freq > 0 ? options.freq : 1000;
        if (options.useRange && Number.isFinite(options.rangeOctaves) && options.rangeOctaves > 0) {
            const halfOct = options.rangeOctaves * 0.5;
            const lo = targetFreq * Math.pow(2, -halfOct);
            const hi = targetFreq * Math.pow(2, halfOct);
            const avg = averageDbInLogRange(points, lo, hi);
            return avg === null ? 0 : refDb - avg;
        }
        const val = interpolateLogX(points, targetFreq, 'db', true);
        return val === null ? 0 : refDb - val;
    }

    if (mode === 'average') {
        const minF = Math.max(1, Number.isFinite(options.avgMinFreq) && options.avgMinFreq > 0 ? options.avgMinFreq : 300);
        const maxF = Math.min(200000, Number.isFinite(options.avgMaxFreq) && options.avgMaxFreq > 0 ? options.avgMaxFreq : 3000);
        const lo = Math.min(minF, maxF);
        const hi = Math.max(minF, maxF);
        const avg = averageDbInLogRange(points, lo, hi);
        return avg === null ? 0 : refDb - avg;
    }

    return 0;
}

/**
 * Adds a constant dB offset to specified keys of each point.
 * @param {!Array<!Object>} points
 * @param {number} offsetDb
 * @param {!Array<string>=} keys
 * @return {!Array<!Object>}
 */
export function applyOffset(points, offsetDb, keys = ['db']) {
    if (!offsetDb || !Number.isFinite(offsetDb)) {
        return points.map(p => ({ ...p }));
    }
    const keyList = keys || ['db'];
    return points.map(p => {
        const out = { ...p };
        for (const k of keyList) {
            if (typeof out[k] === 'number') out[k] += offsetDb;
        }
        return out;
    });
}

/**
 * Evaluates a curve item through the full processing pipeline:
 * 1. Raw points (or L+R averaged points)
 * 2. Item tilt (pivoted at 1 kHz)
 * 3. Optional compensation against another Target or FR (using that source's raw + own tilt)
 * 4. Global tilt (pivoted at 1 kHz)
 * 5. Fractional-octave smoothing
 * 6. Global normalization + per-item dB offset
 *
 * @param {!Object} item
 * @param {!Map<string, !Object>} itemsById
 * @param {!Object} settings
 * @return {!Array<!Object>}
 */
export function evaluateCurve(item, itemsById, settings) {
    if (!item || !item.points || item.points.length === 0) return [];

    const keys = item.kind === 'preference' ? ['db', 'upper', 'lower'] : ['db'];
    const pivot = settings.tiltPivotFreq || DEFAULT_PIVOT_FREQ;

    // 1 & 2. Raw + item's own tilt
    let pts = applyTilt(item.points, item.tilt || 0, pivot, keys);

    // 3. Compensation (allowed for FR and preference bounds; targets can also compensate if desired)
    if (item.compensationId && item.compensationId !== item.id) {
        const compSource = itemsById.get(item.compensationId);
        if (compSource && compSource.points && compSource.points.length > 0) {
            const compPts = applyTilt(compSource.points, compSource.tilt || 0, pivot, ['db']);
            pts = applyCompensation(pts, compPts, keys);
        }
    }

    // 4. Global tilt
    if (settings.globalTilt) {
        pts = applyTilt(pts, settings.globalTilt, pivot, keys);
    }

    // 5. Smoothing
    const shouldSmooth = item.kind === 'fr' || settings.smoothTargets;
    if (shouldSmooth && settings.smoothing > 0) {
        pts = applySmoothing(pts, settings.smoothing, keys);
    }

    // 6. Normalization + per-item dB offset
    const normOffset = computeNormalizationOffset(pts, settings.normMode, {
        freq: settings.normFreq,
        useRange: Boolean(settings.normFreqRange),
        rangeOctaves: settings.normFreqOctaves,
        avgMinFreq: settings.normAvgMin,
        avgMaxFreq: settings.normAvgMax,
        refDb: settings.normRefDb
    });
    const totalOffset = normOffset + (Number(item.offsetDb) || 0);
    pts = applyOffset(pts, totalOffset, keys);

    return pts;
}

/**
 * Evaluates a single RBJ biquad shelf (LSQ/HSQ) magnitude in dB at frequency f.
 * Used by the tilt/curve generator so it has zero circular dependency on peq.js.
 */
function shelfMagnitudeDb(type, freq, gainDb, q, f, sampleRate = 96000) {
    if (!gainDb || !Number.isFinite(gainDb)) return 0;
    const fc = Math.max(1, Math.min(freq, sampleRate * 0.49));
    const safeQ = Math.max(0.1, Number.isFinite(q) ? q : 0.7071);
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * fc) / sampleRate;
    const cosW = Math.cos(w0);
    const sinW = Math.sin(w0);
    const alpha = sinW / (2 * safeQ);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;

    let b0, b1, b2, a0, a1, a2;
    if (type === 'low_shelf') {
        b0 = A * ((A + 1) - (A - 1) * cosW + twoSqrtAAlpha);
        b1 = 2 * A * ((A - 1) - (A + 1) * cosW);
        b2 = A * ((A + 1) - (A - 1) * cosW - twoSqrtAAlpha);
        a0 = (A + 1) + (A - 1) * cosW + twoSqrtAAlpha;
        a1 = -2 * ((A - 1) + (A + 1) * cosW);
        a2 = (A + 1) + (A - 1) * cosW - twoSqrtAAlpha;
    } else {
        b0 = A * ((A + 1) + (A - 1) * cosW + twoSqrtAAlpha);
        b1 = -2 * A * ((A - 1) + (A + 1) * cosW);
        b2 = A * ((A + 1) + (A - 1) * cosW - twoSqrtAAlpha);
        a0 = (A + 1) - (A - 1) * cosW + twoSqrtAAlpha;
        a1 = 2 * ((A - 1) - (A + 1) * cosW);
        a2 = (A + 1) - (A - 1) * cosW - twoSqrtAAlpha;
    }

    const w = (2 * Math.PI * f) / sampleRate;
    const cos1 = Math.cos(w);
    const sin1 = Math.sin(w);
    const cos2 = Math.cos(2 * w);
    const sin2 = Math.sin(2 * w);

    const numRe = b0 + b1 * cos1 + b2 * cos2;
    const numIm = -(b1 * sin1 + b2 * sin2);
    const denRe = a0 + a1 * cos1 + a2 * cos2;
    const denIm = -(a1 * sin1 + a2 * sin2);

    const magSq = (numRe * numRe + numIm * numIm) / Math.max(1e-30, denRe * denRe + denIm * denIm);
    return 10 * Math.log10(Math.max(1e-30, magSq));
}

/**
 * Generates a combined tilt / shelf / flat curve from an array of segments.
 * Multiple segments are summed in dB (transfer-function multiplication).
 *
 * Segment types:
 *  - { type: 'full', slope, pivotFreq }
 *  - { type: 'low', slope, cornerFreq }       (tilt only for f < cornerFreq)
 *  - { type: 'high', slope, cornerFreq }      (tilt only for f > cornerFreq)
 *  - { type: 'band', slope, startFreq, endFreq, pivotFreq? }
 *  - { type: 'low_shelf', gain, freq, q? }
 *  - { type: 'high_shelf', gain, freq, q? }
 *  - { type: 'flat', db }
 *
 * @param {!Array<!Object>} segments
 * @param {{minFreq: (number|undefined), maxFreq: (number|undefined), ppo: (number|undefined)}=} options
 * @return {!Array<{freq: number, db: number}>}
 */
export function generateTiltCurve(segments, options = {}) {
    const minFreq = Number.isFinite(options.minFreq) && options.minFreq > 0 ? options.minFreq : MIN_FREQ;
    const maxFreq = Number.isFinite(options.maxFreq) && options.maxFreq > minFreq ? options.maxFreq : MAX_FREQ;
    const ppo = Number.isFinite(options.ppo) && options.ppo > 0 ? options.ppo : 48;
    const freqs = createLogGrid(minFreq, maxFreq, ppo);
    const active = (segments || []).filter(s => s && s.enabled !== false);

    return freqs.map((freq) => {
        let db = 0;
        for (const seg of active) {
            if (seg.type === 'full') {
                const slope = Number(seg.slope) || 0;
                const pivot = Number(seg.pivotFreq) > 0 ? Number(seg.pivotFreq) : DEFAULT_PIVOT_FREQ;
                db += slope * Math.log2(freq / pivot);
            } else if (seg.type === 'low') {
                const slope = Number(seg.slope) || 0;
                const corner = Number(seg.cornerFreq) > 0 ? Number(seg.cornerFreq) : 200;
                if (freq < corner) {
                    db += slope * Math.log2(freq / corner);
                }
            } else if (seg.type === 'high') {
                const slope = Number(seg.slope) || 0;
                const corner = Number(seg.cornerFreq) > 0 ? Number(seg.cornerFreq) : 4000;
                if (freq > corner) {
                    db += slope * Math.log2(freq / corner);
                }
            } else if (seg.type === 'band') {
                const slope = Number(seg.slope) || 0;
                const f1 = Math.max(1, Number(seg.startFreq) || 100);
                const f2 = Math.max(1, Number(seg.endFreq) || 4000);
                const lo = Math.min(f1, f2);
                const hi = Math.max(f1, f2);
                const pivot = Number(seg.pivotFreq) > 0 ? Number(seg.pivotFreq) : lo;
                const clamped = Math.min(hi, Math.max(lo, freq));
                db += slope * Math.log2(clamped / pivot);
            } else if (seg.type === 'low_shelf' || seg.type === 'high_shelf') {
                const gain = Number(seg.gain) || 0;
                const fc = Number(seg.freq) > 0 ? Number(seg.freq) : (seg.type === 'low_shelf' ? 105 : 8000);
                const q = Number(seg.q) > 0 ? Number(seg.q) : 0.7071;
                db += shelfMagnitudeDb(seg.type, fc, gain, q, freq);
            } else if (seg.type === 'flat') {
                db += Number(seg.db) || 0;
            }
        }
        return { freq, db };
    });
}

/**
 * Performs logarithmic SPL / transfer-function mathematics on one or two curves.
 *
 * Operations:
 *  - 'multiply_tf' : Transfer function product  (A × B in linear = dB_A + dB_B)
 *  - 'divide_tf'   : Transfer function ratio    (A ÷ B in linear = dB_A - dB_B)
 *  - 'power_sum'   : Acoustic power sum         (10·log10(10^(A/10) + 10^(B/10)))
 *  - 'power_sub'   : Acoustic power difference  (10·log10(max(eps, 10^(A/10) - 10^(B/10))))
 *  - 'coherent_sum': Coherent amplitude sum     (20·log10(10^(A/20) + 10^(B/20)))
 *  - 'coherent_sub': Coherent amplitude diff    (20·log10(max(eps, |10^(A/20) - 10^(B/20)|)))
 *  - 'scale_db'    : Scale dB by constant k     (dB_A * k)
 *  - 'divide_db'   : Divide dB by constant k    (dB_A / k)
 *  - 'offset_db'   : Add constant dB offset c   (dB_A + c)
 *
 * @param {!Array<{freq: number, db: number, phase: (number|undefined)}>} pointsA
 * @param {?Array<{freq: number, db: number, phase: (number|undefined)}>} pointsB
 * @param {string} op
 * @param {{scalar: (number|undefined)}=} options
 * @return {!Array<{freq: number, db: number, phase: (number|undefined)}>}
 */
export function combineCurvesMath(pointsA, pointsB, op, options = {}) {
    if (!Array.isArray(pointsA) || pointsA.length === 0) return [];

    const scalar = Number(options.scalar);
    if (op === 'scale_db') {
        const k = Number.isFinite(scalar) ? scalar : 1;
        return pointsA.map(p => ({ freq: p.freq, db: p.db * k }));
    }
    if (op === 'divide_db') {
        const k = Number.isFinite(scalar) && Math.abs(scalar) > 1e-12 ? scalar : 1;
        return pointsA.map(p => ({ freq: p.freq, db: p.db / k }));
    }
    if (op === 'offset_db') {
        const c = Number.isFinite(scalar) ? scalar : 0;
        return pointsA.map(p => ({ freq: p.freq, db: p.db + c }));
    }

    if (!Array.isArray(pointsB) || pointsB.length === 0) return [];

    const minF = Math.max(pointsA[0].freq, pointsB[0].freq);
    const maxF = Math.min(pointsA[pointsA.length - 1].freq, pointsB[pointsB.length - 1].freq);
    if (minF > maxF) return [];

    const freqSet = new Set();
    for (const p of pointsA) {
        if (p.freq >= minF && p.freq <= maxF) freqSet.add(p.freq);
    }
    for (const p of pointsB) {
        if (p.freq >= minF && p.freq <= maxF) freqSet.add(p.freq);
    }
    const freqs = Array.from(freqSet).sort((a, b) => a - b);

    const hasPhaseA = typeof pointsA[0].phase === 'number';
    const hasPhaseB = typeof pointsB[0].phase === 'number';

    const result = [];
    for (const freq of freqs) {
        const a = interpolateLogX(pointsA, freq, 'db', false);
        const b = interpolateLogX(pointsB, freq, 'db', false);
        if (a === null || b === null) continue;

        let db;
        if (op === 'multiply_tf') {
            db = a + b;
        } else if (op === 'divide_tf') {
            db = a - b;
        } else if (op === 'power_sum') {
            // Numerically stable log-sum-exp in base 10: m + 10*log10(10^((a-m)/10) + 10^((b-m)/10))
            const m = Math.max(a, b);
            db = m + 10 * Math.log10(Math.pow(10, (a - m) / 10) + Math.pow(10, (b - m) / 10));
        } else if (op === 'power_sub') {
            const pA = Math.pow(10, a / 10);
            const pB = Math.pow(10, b / 10);
            const diff = pA - pB;
            db = diff > 1e-12 ? 10 * Math.log10(diff) : -120;
        } else if (op === 'coherent_sum') {
            const m = Math.max(a, b);
            db = m + 20 * Math.log10(Math.pow(10, (a - m) / 20) + Math.pow(10, (b - m) / 20));
        } else if (op === 'coherent_sub') {
            const ampA = Math.pow(10, a / 20);
            const ampB = Math.pow(10, b / 20);
            const diff = Math.abs(ampA - ampB);
            db = diff > 1e-6 ? 20 * Math.log10(diff) : -120;
        } else {
            db = a + b;
        }

        const out = { freq, db };
        if (hasPhaseA && hasPhaseB && (op === 'multiply_tf' || op === 'divide_tf')) {
            const phA = interpolateLogX(pointsA, freq, 'phase', false);
            const phB = interpolateLogX(pointsB, freq, 'phase', false);
            if (phA !== null && phB !== null) {
                out.phase = op === 'multiply_tf' ? phA + phB : phA - phB;
            }
        }
        result.push(out);
    }

    return result;
}

/**
 * Averages multiple frequency response curves using RMS, dB, or Vector averaging.
 *
 * - 'db'     : Arithmetic mean of dB values: (1/N) * sum(dB_i)
 * - 'rms'    : Power / RMS average: 10 * log10((1/N) * sum(10^(dB_i / 10)))
 * - 'vector' : Complex phasor average: 20 * log10(|(1/N) * sum(10^(dB_i / 20) * e^(j*phase_i))|)
 *              (uses pt.phase in radians when available, otherwise 0 rad)
 *
 * @param {!Array<!Array<{freq: number, db: number, phase: (number|undefined)}>>} curvesList
 * @param {string=} mode
 * @param {{ppo: (number|undefined), alignFreq: (?number|undefined)}=} options
 * @return {!Array<{freq: number, db: number, phase: (number|undefined)}>}
 */
export function averageCurves(curvesList, mode = 'rms', options = {}) {
    const valid = (curvesList || []).filter(c => Array.isArray(c) && c.length >= 2);
    if (valid.length === 0) return [];
    if (valid.length === 1) return valid[0].map(p => ({ ...p }));

    const minF = Math.max(...valid.map(c => c[0].freq));
    const maxF = Math.min(...valid.map(c => c[c.length - 1].freq));
    if (minF > maxF) return [];

    // Optional alignment at a single frequency before averaging
    let offsets = valid.map(() => 0);
    if (Number.isFinite(options.alignFreq) && options.alignFreq > 0) {
        const alignFreq = /** @type {number} */ (options.alignFreq);
        const vals = valid.map(c => interpolateLogX(c, alignFreq, 'db', true));
        const meanVal = vals.reduce((s, v) => s + (v ?? 0), 0) / vals.length;
        offsets = vals.map(v => (v === null ? 0 : meanVal - v));
    }

    let freqs;
    if (Number.isFinite(options.ppo) && options.ppo > 0) {
        freqs = createLogGrid(minF, maxF, options.ppo);
    } else {
        const freqSet = new Set();
        for (const c of valid) {
            for (const p of c) {
                if (p.freq >= minF && p.freq <= maxF) freqSet.add(p.freq);
            }
        }
        freqs = Array.from(freqSet).sort((a, b) => a - b);
    }

    const anyPhase = valid.some(c => typeof c[0].phase === 'number');
    const n = valid.length;
    const result = [];

    for (const freq of freqs) {
        const dbs = [];
        const phases = [];
        let ok = true;
        for (let i = 0; i < n; i++) {
            const v = interpolateLogX(valid[i], freq, 'db', false);
            if (v === null) {
                ok = false;
                break;
            }
            dbs.push(v + offsets[i]);
            if (mode === 'vector') {
                const ph = typeof valid[i][0].phase === 'number'
                    ? (interpolateLogX(valid[i], freq, 'phase', false) ?? 0)
                    : 0;
                phases.push(ph);
            }
        }
        if (!ok) continue;

        if (mode === 'db') {
            let sum = 0;
            for (const d of dbs) sum += d;
            result.push({ freq, db: sum / n });
        } else if (mode === 'vector') {
            const maxDb = Math.max(...dbs);
            let sumRe = 0;
            let sumIm = 0;
            for (let i = 0; i < n; i++) {
                const amp = Math.pow(10, (dbs[i] - maxDb) / 20);
                sumRe += amp * Math.cos(phases[i]);
                sumIm += amp * Math.sin(phases[i]);
            }
            const avgRe = sumRe / n;
            const avgIm = sumIm / n;
            const mag = Math.hypot(avgRe, avgIm);
            const db = mag > 1e-12 ? maxDb + 20 * Math.log10(mag) : maxDb - 240;
            const pt = { freq, db };
            if (anyPhase) pt.phase = Math.atan2(avgIm, avgRe);
            result.push(pt);
        } else {
            // RMS (power average) using numerically stable log-sum-exp
            const maxDb = Math.max(...dbs);
            let sumPow = 0;
            for (const d of dbs) {
                sumPow += Math.pow(10, (d - maxDb) / 10);
            }
            const db = maxDb + 10 * Math.log10(sumPow / n);
            result.push({ freq, db });
        }
    }

    return result;
}

/**
 * Resamples a curve onto a logarithmic PPO grid within [minFreq, maxFreq].
 * If ppo <= 0, filters original points to [minFreq, maxFreq].
 *
 * @param {!Array<!Object>} points
 * @param {number} ppo
 * @param {number=} minFreq
 * @param {number=} maxFreq
 * @param {!Array<string>=} keys
 * @return {!Array<!Object>}
 */
export function resampleCurve(points, ppo, minFreq = MIN_FREQ, maxFreq = MAX_FREQ, keys = ['db']) {
    if (!Array.isArray(points) || points.length === 0) return [];
    const lo = Math.max(points[0].freq, Number.isFinite(minFreq) && minFreq > 0 ? minFreq : MIN_FREQ);
    const hi = Math.min(points[points.length - 1].freq, Number.isFinite(maxFreq) && maxFreq > lo ? maxFreq : MAX_FREQ);
    if (lo > hi) return [];

    if (!ppo || ppo <= 0) {
        return points.filter(p => p.freq >= lo && p.freq <= hi).map(p => ({ ...p }));
    }

    const freqs = createLogGrid(lo, hi, ppo);
    const out = [];
    for (const freq of freqs) {
        const pt = { freq };
        let valid = true;
        for (const k of keys) {
            const v = interpolateLogX(points, freq, k, false);
            if (v === null) {
                valid = false;
                break;
            }
            pt[k] = v;
        }
        if (valid) out.push(pt);
    }
    return out;
}

