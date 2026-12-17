import { RANK, WEIGHT, atLeast } from './severity.js';

/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {import('./types.js').Gate} Gate */
/** @typedef {import('./severity.js').Severity} Severity */

/**
 * score = max(0, 100 - sum over checks of WEIGHT[highest active severity of that check])
 * Each check counts once, so 40 unpinned actions cost the same as one. Waived findings do not count.
 * @param {Finding[]} findings
 */
export function computeScore(findings) {
  /** @type {Map<string, Severity>} */
  const worst = new Map();
  for (const f of findings) {
    if (f.waived) continue;
    const current = worst.get(f.checkId);
    if (!current || RANK[f.severity] > RANK[current]) worst.set(f.checkId, f.severity);
  }
  let deduction = 0;
  for (const severity of worst.values()) deduction += WEIGHT[severity];
  return Math.max(0, 100 - deduction);
}

/**
 * @param {Finding[]} findings
 * @param {number} score
 * @param {Severity | 'none'} failOn
 * @param {number} minScore
 * @returns {Gate}
 */
export function computeGate(findings, score, failOn, minScore) {
  /** @type {string[]} */
  const reasons = [];
  if (failOn !== 'none') {
    const blocking = findings.filter((f) => !f.waived && atLeast(f.severity, failOn)).length;
    if (blocking > 0) reasons.push(`${blocking} active finding(s) at or above "${failOn}"`);
  }
  if (score < minScore) reasons.push(`score ${score} is below the minimum of ${minScore}`);
  return { passed: reasons.length === 0, failOn, minScore, reasons };
}
