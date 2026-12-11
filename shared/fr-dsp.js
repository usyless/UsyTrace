'use strict';

export const MIN_FREQ = 20;
export const MAX_FREQ = 20000;
export const DEFAULT_PIVOT_FREQ = 1000;

/**
 * Parses a CSV or TXT frequency response (freq, dB) into sorted, deduplicated points.
 * @param {string} text
 * @return {!Array<{freq: number, db: number}>}
 */
export function parseFRData(text) {
    if (typeof text !== 'string' || !text) return [];
    const points = [];
    const lines = text.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith('*') || line.startsWith('#') || line.startsWith('//')) continue;

        const parts = line.split(/[\s,;]+/).filter(Boolean);
        if (parts.length < 2) continue;

        const freq = Number(parts[0]);
        const db = Number(parts[1]);
        if (!Number.isFinite(freq) || freq <= 0 || !Number.isFinite(db)) continue;

        points.push({ freq, db });
    }

    if (points.length === 0) return [];

    points.sort((a, b) => a.freq - b.freq);

    const deduped = [];
    for (let i = 0; i < points.length; i++) {
        const pt = points[i];
        if (deduped.length > 0 && deduped[deduped.length - 1].freq === pt.freq) {
            deduped[deduped.length - 1] = pt;
        } else {
            deduped.push(pt);
        }
    }
    return deduped;
}

/**
 * Applies fractional-octave Gaussian smoothing in log2-frequency space.
 * Spacing-weighted so non-uniformly sampled files smooth accurately.
 * @param {!Array<!Object>} points
 * @param {number} octFraction e.g. 1/12 for 1/12-octave smoothing, 0 for none
 * @param {!Array<string>=} keys
 * @return {!Array<!Object>}
 */
export function applySmoothing(points, octFraction, keys = ['db']) {
    const n = points ? points.length : 0;
    if (!octFraction || octFraction <= 0 || n < 3) {
        return points ? points.map(p => Object.assign({}, p)) : [];
    }

    const logFreqs = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        logFreqs[i] = Math.log2(points[i].freq);
    }

    // Trapezoidal log-frequency interval weights
    const dx = new Float64Array(n);
    dx[0] = Math.max(1e-6, logFreqs[1] - logFreqs[0]);
    dx[n - 1] = Math.max(1e-6, logFreqs[n - 1] - logFreqs[n - 2]);
    for (let i = 1; i < n - 1; i++) {
        dx[i] = Math.max(1e-6, 0.5 * (logFreqs[i + 1] - logFreqs[i - 1]));
    }

    // Gaussian with FWHM = octFraction
    const sigma = octFraction / 2.354820045;
    const invTwoSigmaSq = 1 / (2 * sigma * sigma);
    const maxRadius = Math.max(octFraction * 1.5, sigma * 3);

    const result = new Array(n);
    for (let i = 0; i < n; i++) {
        const center = logFreqs[i];
        const sums = {};
        for (let ki = 0; ki < keys.length; ki++) sums[keys[ki]] = 0;
        let wSum = 0;

        // Walk left
        for (let j = i; j >= 0; j--) {
            const dist = center - logFreqs[j];
            if (dist > maxRadius) break;
            const w = Math.exp(-(dist * dist) * invTwoSigmaSq) * dx[j];
            wSum += w;
            for (let ki = 0; ki < keys.length; ki++) {
                const k = keys[ki];
                sums[k] += points[j][k] * w;
            }
        }
        // Walk right
        for (let j = i + 1; j < n; j++) {
            const dist = logFreqs[j] - center;
            if (dist > maxRadius) break;
            const w = Math.exp(-(dist * dist) * invTwoSigmaSq) * dx[j];
            wSum += w;
            for (let ki = 0; ki < keys.length; ki++) {
                const k = keys[ki];
                sums[k] += points[j][k] * w;
            }
        }

        const out = Object.assign({}, points[i]);
        if (wSum > 0) {
            for (let ki = 0; ki < keys.length; ki++) {
                const k = keys[ki];
                out[k] = sums[k] / wSum;
            }
        }
        result[i] = out;
    }

    return result;
}

/**
 * Formats frequency response / preference bound points as CSV, TSV/TXT, or REW TXT.
 * @param {!Array<!Object>} points
 * @param {{
 *   format: (string|undefined),
 *   decimals: (number|undefined),
 *   isPreference: (boolean|undefined),
 *   name: (string|undefined),
 *   appName: (string|undefined),
 *   includeHeader: (boolean|undefined),
 *   csvSeparator: (string|undefined)
 * }=} options
 * @return {string}
 */
export function formatCurveExport(points, options = {}) {
    const format = options.format || 'csv';
    const decimals = Number.isInteger(options.decimals) ? Math.max(0, Math.min(6, options.decimals)) : 2;
    const isPref = Boolean(options.isPreference);
    const appName = options.appName || 'UsyGraph';
    const includeHeader = options.includeHeader !== false;
    const csvSep = options.csvSeparator !== undefined ? options.csvSeparator : ',';
    const lines = [];

    if (format === 'rew') {
        lines.push(`* Exported from ${appName}${options.name ? `: ${options.name}` : ''}`);
        lines.push(isPref ? '* Freq(Hz) SPL(dB) Upper(dB) Lower(dB)' : '* Freq(Hz) SPL(dB)');
        for (let i = 0; i < points.length; i++) {
            const p = points[i];
            if (isPref) {
                lines.push(`${p.freq.toFixed(decimals)} ${p.db.toFixed(decimals)} ${p.upper.toFixed(decimals)} ${p.lower.toFixed(decimals)}`);
            } else {
                lines.push(`${p.freq.toFixed(decimals)} ${p.db.toFixed(decimals)}`);
            }
        }
    } else if (format === 'tsv' || format === 'txt-tab') {
        if (includeHeader) {
            lines.push(isPref ? 'frequency\traw\tupper\tlower' : 'frequency\traw');
        }
        for (let i = 0; i < points.length; i++) {
            const p = points[i];
            if (isPref) {
                lines.push(`${p.freq.toFixed(decimals)}\t${p.db.toFixed(decimals)}\t${p.upper.toFixed(decimals)}\t${p.lower.toFixed(decimals)}`);
            } else {
                lines.push(`${p.freq.toFixed(decimals)}\t${p.db.toFixed(decimals)}`);
            }
        }
    } else if (format === 'txt-space') {
        if (includeHeader) {
            lines.push(isPref ? 'frequency raw upper lower' : 'frequency raw');
        }
        for (let i = 0; i < points.length; i++) {
            const p = points[i];
            if (isPref) {
                lines.push(`${p.freq.toFixed(decimals)} ${p.db.toFixed(decimals)} ${p.upper.toFixed(decimals)} ${p.lower.toFixed(decimals)}`);
            } else {
                lines.push(`${p.freq.toFixed(decimals)} ${p.db.toFixed(decimals)}`);
            }
        }
    } else {
        if (includeHeader) {
            lines.push(isPref ? 'frequency,raw,upper,lower' : 'frequency,raw');
        }
        for (let i = 0; i < points.length; i++) {
            const p = points[i];
            if (isPref) {
                lines.push(`${p.freq.toFixed(decimals)}${csvSep}${p.db.toFixed(decimals)}${csvSep}${p.upper.toFixed(decimals)}${csvSep}${p.lower.toFixed(decimals)}`);
            } else {
                lines.push(`${p.freq.toFixed(decimals)}${csvSep}${p.db.toFixed(decimals)}`);
            }
        }
    }

    return lines.join('\n') + (lines.length ? '\n' : '');
}
