import { renderMarkdown } from './markdown.js';
import { renderSarif } from './sarif.js';

/** @typedef {import('../types.js').Report} Report */
/** @typedef {'md'|'json'|'sarif'} Format */

/** @type {readonly Format[]} */
export const FORMATS = ['md', 'json', 'sarif'];

/**
 * @param {unknown} value
 * @returns {value is Format}
 */
export function isFormat(value) {
  return typeof value === 'string' && /** @type {readonly string[]} */ (FORMATS).includes(value);
}

/**
 * @param {Report} report
 * @param {Format} format
 */
export function render(report, format) {
  if (format === 'json') return `${JSON.stringify(report, null, 2)}\n`;
  if (format === 'sarif') return renderSarif(report);
  return renderMarkdown(report);
}

export { renderMarkdown, renderSarif };
