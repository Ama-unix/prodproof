import { statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { CHECKS } from './checks/index.js';
import { defaultConfig } from './config.js';
import { createContext } from './context.js';
import { pathMatchesPattern } from './glob.js';
import { computeGate, computeScore } from './scoring.js';
import { RANK } from './severity.js';
import { REPORT_SCHEMA_VERSION, TOOL_NAME, VERSION } from './version.js';
import { walk } from './walk.js';

/** @typedef {import('./types.js').Check} Check */
/** @typedef {import('./types.js').CheckResult} CheckResult */
/** @typedef {import('./types.js').Config} Config */
/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {import('./types.js').RawFinding} RawFinding */
/** @typedef {import('./types.js').Report} Report */
/** @typedef {import('./types.js').Waiver} Waiver */
/** @typedef {import('./severity.js').Severity} Severity */

export class ScanError extends Error {}

/**
 * Splits waivers into the ones that apply and CFG-001 findings for the invalid ones.
 * @param {Waiver[]} waivers
 * @param {string} today  YYYY-MM-DD (UTC)
 * @param {string} configPath  for finding locations
 */
export function evaluateWaivers(waivers, today, configPath) {
  /** @type {Array<Waiver & {reason: string, expires: string}>} */
  const active = [];
  /** @type {RawFinding[]} */
  const problems = [];
  waivers.forEach((w, i) => {
    const label = `Waiver #${i + 1} (${w.id}${w.path ? ` on ${w.path}` : ''})`;
    const reason = (w.reason ?? '').trim();
    if (!reason) problems.push({ path: configPath, message: `${label} has no reason, so it is not applied.` });
    else if (!w.expires) problems.push({ path: configPath, message: `${label} has no expiry date, so it is not applied.` });
    else if (w.expires < today) problems.push({ path: configPath, message: `${label} expired on ${w.expires}, so it is not applied.` });
    else active.push({ ...w, reason, expires: w.expires });
  });
  return { active, problems };
}

/**
 * @param {Check} check
 * @param {RawFinding} raw
 * @returns {Finding}
 */
function toFinding(check, raw) {
  /** @type {Finding} */
  const finding = { checkId: check.id, title: check.title, category: check.category, severity: raw.severity ?? check.severity, message: raw.message, fix: check.fix, waived: false };
  if (raw.path) finding.path = raw.path;
  if (raw.line) finding.line = raw.line;
  return finding;
}

/**
 * @param {Finding} a
 * @param {Finding} b
 */
function compareFindings(a, b) {
  return (
    RANK[b.severity] - RANK[a.severity] ||
    (a.checkId < b.checkId ? -1 : a.checkId > b.checkId ? 1 : 0) ||
    (a.path ?? '').localeCompare(b.path ?? '') ||
    (a.line ?? 0) - (b.line ?? 0) ||
    a.message.localeCompare(b.message)
  );
}

/**
 * Scans a repository directory and returns the full report. Never prints anything.
 * @param {string} target
 * @param {{config?: Config, configPath?: string, now?: Date}} [options]
 * @returns {Report}
 */
export function scan(target, options = {}) {
  const started = Date.now();
  const root = resolve(target);
  let isDir = false;
  try {
    isDir = statSync(root).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) throw new ScanError(`not a directory: ${target}`);

  const config = options.config ?? defaultConfig();
  const now = options.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  let configLabel = null;
  if (options.configPath) {
    const rel = relative(root, options.configPath).replace(/\\/g, '/');
    configLabel = rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : options.configPath;
  }

  const walked = walk(root, { maxFiles: config.maxFiles, ignore: config.ignore });
  const ctx = createContext(root, walked.files);
  const waivers = evaluateWaivers(config.waivers, today, configLabel ?? '.prodproof.json');
  const disabled = new Set(config.disabledChecks);

  /** @type {Finding[]} */
  const findings = [];
  /** @type {CheckResult[]} */
  const checksRun = [];

  for (const check of CHECKS) {
    /** @type {CheckResult} */
    const result = { id: check.id, title: check.title, category: check.category, severity: check.severity, status: 'pass', findings: 0 };
    checksRun.push(result);
    if (disabled.has(check.id)) {
      result.status = 'disabled';
      continue;
    }
    let outcome;
    try {
      outcome = check.id === 'CFG-001' ? { findings: waivers.problems } : check.run(ctx);
    } catch (err) {
      result.status = 'error';
      result.reason = `check crashed: ${/** @type {Error} */ (err).message}`;
      continue;
    }
    if (outcome.details && Object.keys(outcome.details).length > 0) result.details = outcome.details;
    if (outcome.notApplicable) {
      result.status = 'not_applicable';
      result.reason = outcome.notApplicable;
      continue;
    }
    const own = (outcome.findings ?? []).map((raw) => toFinding(check, raw));
    for (const f of own) {
      const waiver = waivers.active.find((w) => w.id === f.checkId && (!w.path || (f.path !== undefined && pathMatchesPattern(w.path, f.path))));
      if (waiver) {
        f.waived = true;
        f.waiver = { reason: waiver.reason, expires: waiver.expires };
        if (waiver.path) f.waiver.path = waiver.path;
      }
    }
    result.findings = own.filter((f) => !f.waived).length;
    result.status = own.length === 0 ? 'pass' : result.findings === 0 ? 'waived' : 'fail';
    findings.push(...own);
  }

  findings.sort(compareFindings);
  const score = computeScore(findings);
  const gate = computeGate(findings, score, config.failOn, config.minScore);
  /** @type {Record<Severity, number>} */
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) if (!f.waived) bySeverity[f.severity]++;
  const readme = ctx.findRoot(['README.md', 'README']);
  const anchorPath = readme ?? walked.files.find((f) => !f.path.includes('/'))?.path ?? 'README.md';

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    tool: { name: TOOL_NAME, version: VERSION },
    scannedPath: root,
    timestamp: now.toISOString(),
    config: {
      source: configLabel,
      failOn: config.failOn,
      minScore: config.minScore,
      disabledChecks: config.disabledChecks,
      waivers: config.waivers.length,
      ignore: config.ignore,
      maxFiles: config.maxFiles,
    },
    scan: { filesScanned: walked.files.length, truncated: walked.truncated, skipped: walked.skipped, durationMs: Date.now() - started, anchorPath },
    checksRun,
    findings,
    summary: { active: findings.filter((f) => !f.waived).length, waived: findings.filter((f) => f.waived).length, bySeverity },
    score,
    gate,
  };
}

