'use strict';

// High-contrast, colorblind-conscious palette that reads clearly on both dark and light themes
const CURVE_PALETTE = [
    '#fe6b8b', // Usy pink-coral
    '#4dc9f6', // Sky cyan
    '#f6b93b', // Warm amber
    '#78e08f', // Mint green
    '#b396e4', // Usy lavender
    '#ff793f', // Vivid orange
    '#38ada9', // Teal
    '#e55039', // Crimson red
    '#70a1ff', // Periwinkle blue
    '#eccc68', // Soft gold
    '#ff6b81', // Rose
    '#7bed9f', // Spring green
    '#a29bfe', // Soft violet
    '#fd9644', // Tangerine
    '#2bcbba', // Turquoise
    '#fc5c65'  // Coral red
];

/**
 * Returns a distinct color for the given index.
 * Uses the curated palette first, then generates well-spaced HSL colors.
 * @param {number} index
 * @returns {string} hex color
 */
export function getDistinctColor(index) {
    if (index < CURVE_PALETTE.length) {
        return CURVE_PALETTE[index];
    }
    const hue = Math.round(((index * 137.508) % 360));
    return hslToHex(hue, 75, 62);
}

/**
 * Default neutral grey for targets and preference bounds.
 */
export const DEFAULT_TARGET_COLOR = '#8e9299';
export const DEFAULT_PREFERENCE_COLOR = '#8e9299';

function hslToHex(h, s, l) {
    s /= 100;
    l /= 100;
    const k = n => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const toHex = x => Math.round(x * 255).toString(16).padStart(2, '0');
    return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

/**
 * Converts a hex color (#rrggbb) to an rgba() string.
 * @param {string} hex
 * @param {number} alpha
 * @returns {string}
 */
export function hexToRgba(hex, alpha) {
    const clean = String(hex || '#888888').replace('#', '');
    if (clean.length !== 6) return `rgba(136, 136, 136, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
