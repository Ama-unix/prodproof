import { lineLocator } from './util.js';

/** @typedef {import('./severity.js').Severity} Severity */

/**
 * @typedef {object} Detector
 * @property {string} id
 * @property {string} label
 * @property {Severity} severity
 * @property {RegExp} regex  global; capture group 1 is the secret value
 * @property {(value: string, text: string, index: number) => boolean} [accept]
 */

/**
 * @typedef {object} SecretMatch
 * @property {string} detector
 * @property {string} label
 * @property {Severity} severity
 * @property {number} line
 * @property {number} start
 * @property {number} end
 * @property {string} value  raw value: callers must never print it, only mask() it
 */

// Patterns are written with character classes (e.g. `[_]`) so that this source file
// does not itself contain literal token prefixes.
/** @type {Detector[]} */
export const DETECTORS = [
  { id: 'aws-access-key-id', label: 'AWS access key ID', severity: 'critical', regex: /\b(A[KS]IA[0-9A-Z]{16})\b/g },
  { id: 'github-classic-token', label: 'GitHub token (classic format)', severity: 'critical', regex: /\b(gh[pousr][_][A-Za-z0-9]{36,255})\b/g },
  { id: 'github-fine-grained-token', label: 'GitHub fine-grained personal access token', severity: 'critical', regex: /\b(github[_]pat[_][A-Za-z0-9_]{22,255})\b/g },
  { id: 'stripe-live-key', label: 'Stripe live secret or restricted key', severity: 'critical', regex: /\b([sr]k[_]live[_][A-Za-z0-9]{20,247})\b/g },
  { id: 'stripe-test-key', label: 'Stripe test secret or restricted key', severity: 'high', regex: /\b([sr]k[_]test[_][A-Za-z0-9]{20,247})\b/g },
  { id: 'slack-token', label: 'Slack token', severity: 'critical', regex: /\b(xox[abposr]-[A-Za-z0-9-]{10,250})\b/g },
  { id: 'slack-webhook', label: 'Slack incoming webhook URL', severity: 'high', regex: /(https:\/\/hooks\.slack\.com\/services\/T[A-Za-z0-9]+\/B[A-Za-z0-9]+\/[A-Za-z0-9]{16,})/g },
  {
    id: 'private-key-block',
    label: 'PEM private key block',
    severity: 'critical',
    regex: new RegExp(['(-----BEGIN (?:[A-Z0-9]+ )*PRIV', 'ATE KEY(?: BLOCK)?-----)'].join(''), 'g'),
    // Require key material after the armor line so documentation mentioning the header is not flagged.
    accept: (value, text, index) => /[A-Za-z0-9+/=]{40,}/.test(text.slice(index + value.length, index + value.length + 600)),
  },
];

const KEYWORDS = String.raw`(?:api[_-]?key|apikey|secret|token|passw(?:or)?d|pwd|private[_-]?key|access[_-]?key|client[_-]?secret|auth[_-]?token|credentials?)`;

/** `name = "value"`, `name: 'value'`, `"name": "value"` in any text file. */
const GENERIC_ASSIGNMENT = new RegExp(
  String.raw`([A-Za-z0-9_.-]{0,64}${KEYWORDS}[A-Za-z0-9_.-]{0,64})["']?[ \t]*(?::=|=>|:|=)[ \t]*(["'\x60])([^"'\x60\s]{16,256})\2`,
  'gi',
);

/** `NAME=value` lines in dotenv-style files, quotes optional. */
const ENV_ASSIGNMENT = new RegExp(
  String.raw`^[ \t]*(?:export[ \t]+)?([A-Za-z0-9_.-]{0,64}${KEYWORDS}[A-Za-z0-9_.-]{0,64})[ \t]*=[ \t]*["']?([^"'\s#]{16,256})`,
  'gim',
);

/** Values that look like placeholders or references rather than secrets. */
export const PLACEHOLDER =
  /(example|sample|dummy|placeholder|your[_-]|xxxx|\*\*\*\*|changeme|change[_-]me|redacted|replace|todo|insert|fake|test[_-]?key|<|>|\$\{|\$\(|\{\{|%\(|process\.env|os\.environ|getenv)/i;

/** Key name parts that indicate the value is not itself a secret (URLs, ids, names...). */
const NON_SECRET_KEY_PARTS = new Set([
  'public', 'pub', 'url', 'uri', 'endpoint', 'host', 'path', 'file', 'dir', 'name', 'type', 'id', 'ids',
  'length', 'count', 'field', 'header', 'prefix', 'suffix', 'format', 'pattern', 'regex', 'limit', 'ttl',
  'expiry', 'expires', 'expiration', 'env', 'var', 'variable', 'label', 'placeholder', 'hint', 'policy',
]);

/**
 * Splits identifiers like `stripeApiKey`, `STRIPE_API_KEY` or `stripe-api-key` into lower-case words.
 * @param {string} key
 * @returns {string[]}
 */
export function keyParts(key) {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Shannon entropy in bits per character.
 * @param {string} value
 */
export function shannonEntropy(value) {
  if (!value) return 0;
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let entropy = 0;
  for (const n of counts.values()) {
    const p = n / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/**
 * Heuristic for the generic detector: long, mixed letters and digits, high entropy, not a placeholder.
 * @param {string} key
 * @param {string} value
 */
export function looksLikeGenericSecret(key, value) {
  if (keyParts(key).some((part) => NON_SECRET_KEY_PARTS.has(part))) return false;
  if (PLACEHOLDER.test(value)) return false;
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return false;
  if (/^[0-9a-f]{40}$/.test(value)) return false; // looks like a commit SHA
  return shannonEntropy(value) >= 3.5;
}

/**
 * Never reveals any character of the value.
 * @param {string} value
 */
export function mask(value) {
  return `[redacted, ${value.length} chars]`;
}

/**
 * @param {string} text
 * @param {{envStyle?: boolean, generic?: boolean}} [options]
 * @returns {SecretMatch[]} ordered by position; generic matches overlapping a specific one are dropped
 */
export function scanSecrets(text, options = {}) {
  const locate = lineLocator(text);
  /** @type {SecretMatch[]} */
  const matches = [];

  for (const detector of DETECTORS) {
    detector.regex.lastIndex = 0;
    for (const m of text.matchAll(detector.regex)) {
      const value = m[1];
      const start = (m.index ?? 0) + m[0].indexOf(value);
      if (detector.accept && !detector.accept(value, text, start)) continue;
      matches.push({ detector: detector.id, label: detector.label, severity: detector.severity, line: locate(start), start, end: start + value.length, value });
    }
  }

  if (options.generic !== false) {
    /** @param {number} start @param {number} end */
    const overlaps = (start, end) => matches.some((m) => start < m.end && m.start < end);
    /** @type {Array<[RegExp, number, number]>} regex, key group, value group */
    const generic = [[GENERIC_ASSIGNMENT, 1, 3]];
    if (options.envStyle) generic.push([ENV_ASSIGNMENT, 1, 2]);
    /** @type {SecretMatch[]} */
    const extra = [];
    for (const [regex, keyGroup, valueGroup] of generic) {
      regex.lastIndex = 0;
      for (const m of text.matchAll(regex)) {
        const key = m[keyGroup];
        const value = m[valueGroup];
        const start = (m.index ?? 0) + m[0].lastIndexOf(value);
        const end = start + value.length;
        if (overlaps(start, end) || extra.some((e) => e.start === start)) continue;
        if (!looksLikeGenericSecret(key, value)) continue;
        extra.push({ detector: 'generic-secret-assignment', label: `High-entropy value assigned to "${key}"`, severity: 'high', line: locate(start), start, end, value });
      }
    }
    matches.push(...extra);
  }

  return matches.sort((a, b) => a.start - b.start);
}
