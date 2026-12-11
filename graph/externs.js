/**
 * Closure Compiler externs for UsyGraph.
 * Preserves dynamic point keys accessed via both dot and bracket notation
 * (e.g. p.db / p['db'], p.upper / p['upper'], p.lower / p['lower'])
 * and newer browser APIs not yet present in bundled Closure externs.
 */

/** @record */
function UsyFRPoint() {}
/** @type {number} */
UsyFRPoint.prototype.freq;
/** @type {number} */
UsyFRPoint.prototype.db;
/** @type {(number|undefined)} */
UsyFRPoint.prototype.upper;
/** @type {(number|undefined)} */
UsyFRPoint.prototype.lower;
/** @type {(number|undefined)} */
UsyFRPoint.prototype.phase;

/**
 * @param {string} sinkId
 * @return {!Promise<void>}
 */
AudioContext.prototype.setSinkId = function(sinkId) {};

/** @type {typeof AudioContext} */
Window.prototype.webkitAudioContext;
