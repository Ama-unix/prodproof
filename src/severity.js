/** @typedef {'critical'|'high'|'medium'|'low'|'info'} Severity */

/** @type {readonly Severity[]} */
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];

/** @type {Record<Severity, number>} */
export const RANK = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

/**
 * Score deduction per check, taken from the highest active severity of that check.
 * @type {Record<Severity, number>}
 */
export const WEIGHT = { critical: 30, high: 15, medium: 7, low: 3, info: 0 };

/**
 * @param {unknown} value
 * @returns {value is Severity}
 */
export function isSeverity(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(RANK, value);
}

/**
 * @param {Severity} severity
 * @param {Severity} threshold
 */
export function atLeast(severity, threshold) {
  return RANK[severity] >= RANK[threshold];
}
