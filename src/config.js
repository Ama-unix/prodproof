import { readFileSync } from 'node:fs';
import { CHECK_IDS, PROTECTED_CHECK_IDS } from './checks/index.js';
import { SEVERITIES, isSeverity } from './severity.js';
import { DEFAULT_MAX_FILES } from './walk.js';
import { isObject, stripBom } from './util.js';

/** @typedef {import('./types.js').Config} Config */
/** @typedef {import('./types.js').Waiver} Waiver */
/** @typedef {import('./severity.js').Severity} Severity */

export class ConfigError extends Error {}

export const CONFIG_FILE_NAME = '.prodproof.json';

/** @returns {Config} */
export function defaultConfig() {
  return { failOn: 'high', minScore: 70, disabledChecks: [], waivers: [], ignore: [], maxFiles: DEFAULT_MAX_FILES };
}

const TOP_LEVEL_KEYS = new Set(['$schema', 'failOn', 'minScore', 'disabledChecks', 'waivers', 'ignore', 'maxFiles']);
const WAIVER_KEYS = new Set(['id', 'path', 'reason', 'expires']);
const FAIL_ON_VALUES = [...SEVERITIES, 'none'];

/**
 * @param {unknown} value
 * @param {string} where  used in error messages
 * @returns {Severity | 'none'}
 */
export function parseFailOn(value, where = 'failOn') {
  if (value === 'none' || isSeverity(value)) return value;
  throw new ConfigError(`${where} must be one of ${FAIL_ON_VALUES.join(', ')} (got ${JSON.stringify(value)})`);
}

/**
 * @param {unknown} value  number, or numeric string from the command line
 * @param {string} where
 */
export function parseMinScore(value, where = 'minScore') {
  const n = typeof value === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 100) {
    throw new ConfigError(`${where} must be a number between 0 and 100 (got ${JSON.stringify(value)})`);
  }
  return n;
}

/**
 * Strict YYYY-MM-DD calendar date.
 * @param {string} value
 */
export function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * @param {unknown} raw
 * @param {string} source  file name for error messages
 * @returns {Config}
 */
export function validateConfig(raw, source = CONFIG_FILE_NAME) {
  /** @param {string} msg */
  const fail = (msg) => new ConfigError(`${source}: ${msg}`);
  if (!isObject(raw)) throw fail('the configuration must be a JSON object');
  for (const key of Object.keys(raw)) {
    if (!TOP_LEVEL_KEYS.has(key)) throw fail(`unknown key "${key}" (allowed: ${[...TOP_LEVEL_KEYS].filter((k) => k !== '$schema').join(', ')})`);
  }
  const config = defaultConfig();

  if (raw.failOn !== undefined) {
    try {
      config.failOn = parseFailOn(raw.failOn, '"failOn"');
    } catch (err) {
      throw fail(/** @type {Error} */ (err).message);
    }
  }
  if (raw.minScore !== undefined) {
    if (typeof raw.minScore !== 'number') throw fail(`"minScore" must be a number between 0 and 100 (got ${JSON.stringify(raw.minScore)})`);
    try {
      config.minScore = parseMinScore(raw.minScore, '"minScore"');
    } catch (err) {
      throw fail(/** @type {Error} */ (err).message);
    }
  }
  if (raw.maxFiles !== undefined) {
    if (typeof raw.maxFiles !== 'number' || !Number.isInteger(raw.maxFiles) || raw.maxFiles < 1) {
      throw fail(`"maxFiles" must be a positive integer (got ${JSON.stringify(raw.maxFiles)})`);
    }
    config.maxFiles = raw.maxFiles;
  }
  if (raw.disabledChecks !== undefined) {
    if (!Array.isArray(raw.disabledChecks)) throw fail('"disabledChecks" must be an array of check IDs');
    for (const id of raw.disabledChecks) {
      if (typeof id !== 'string' || !CHECK_IDS.has(id)) throw fail(`"disabledChecks" contains unknown check ID ${JSON.stringify(id)} (see prodproof --list-checks)`);
      if (PROTECTED_CHECK_IDS.has(id)) throw fail(`${id} cannot be disabled`);
    }
    config.disabledChecks = [...new Set(/** @type {string[]} */ (raw.disabledChecks))];
  }
  if (raw.ignore !== undefined) {
    if (!Array.isArray(raw.ignore) || raw.ignore.some((p) => typeof p !== 'string' || p.trim() === '')) {
      throw fail('"ignore" must be an array of non-empty gitignore-style patterns');
    }
    config.ignore = /** @type {string[]} */ (raw.ignore);
  }
  if (raw.waivers !== undefined) {
    if (!Array.isArray(raw.waivers)) throw fail('"waivers" must be an array');
    config.waivers = raw.waivers.map((w, i) => {
      const at = `waivers[${i}]`;
      if (!isObject(w)) throw fail(`${at} must be an object`);
      for (const key of Object.keys(w)) {
        if (!WAIVER_KEYS.has(key)) throw fail(`${at} has unknown key "${key}" (allowed: id, path, reason, expires)`);
      }
      if (typeof w.id !== 'string' || !CHECK_IDS.has(w.id)) throw fail(`${at}.id must be a known check ID (got ${JSON.stringify(w.id)})`);
      if (PROTECTED_CHECK_IDS.has(w.id)) throw fail(`${at}: ${w.id} cannot be waived`);
      if (w.path !== undefined && (typeof w.path !== 'string' || w.path.trim() === '')) throw fail(`${at}.path must be a non-empty string`);
      if (w.reason !== undefined && typeof w.reason !== 'string') throw fail(`${at}.reason must be a string`);
      if (w.expires !== undefined && (typeof w.expires !== 'string' || !isIsoDate(w.expires))) {
        throw fail(`${at}.expires must be a date in YYYY-MM-DD format (got ${JSON.stringify(w.expires)})`);
      }
      /** @type {Waiver} */
      const waiver = { id: w.id };
      if (typeof w.path === 'string') waiver.path = w.path;
      if (typeof w.reason === 'string') waiver.reason = w.reason;
      if (typeof w.expires === 'string') waiver.expires = w.expires;
      return waiver;
    });
  }
  return config;
}

/**
 * @param {string} file
 * @returns {Config}
 */
export function loadConfig(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    throw new ConfigError(`cannot read config file ${file}: ${/** @type {Error} */ (err).message}`);
  }
  let raw;
  try {
    raw = JSON.parse(stripBom(text));
  } catch (err) {
    throw new ConfigError(`${file}: invalid JSON (${/** @type {Error} */ (err).message})`);
  }
  return validateConfig(raw, file);
}
