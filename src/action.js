// Logic of the GitHub composite action (action.yml -> scripts/action.js), kept here so it can be tested locally.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { EXIT, UsageError, runScan } from './cli.js';
import { ConfigError } from './config.js';
import { isFormat, render, renderMarkdown, renderSarif } from './format/index.js';

/** @typedef {import('./types.js').Finding} Finding */

/**
 * Escapes data for GitHub workflow commands.
 * @param {string} value
 * @param {boolean} [property]
 */
export function escapeCommand(value, property = false) {
  let out = value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  if (property) out = out.replace(/:/g, '%3A').replace(/,/g, '%2C');
  return out;
}

/** @param {Finding} f */
function annotation(f) {
  const kind = f.severity === 'critical' || f.severity === 'high' ? 'error' : f.severity === 'medium' ? 'warning' : 'notice';
  const props = [];
  if (f.path) props.push(`file=${escapeCommand(f.path, true)}`);
  if (f.line) props.push(`line=${f.line}`);
  props.push(`title=${escapeCommand(`prodproof ${f.checkId} (${f.severity})`, true)}`);
  return `::${kind} ${props.join(',')}::${escapeCommand(f.message)}\n`;
}

/**
 * Inputs arrive as environment variables (never interpolated into shell code).
 * @param {Record<string, string | undefined>} env
 * @param {(text: string) => void} [log]
 * @returns {number} exit code
 */
export function runAction(env, log = (text) => process.stdout.write(text)) {
  /** @param {string} name @param {string} fallback */
  const input = (name, fallback) => {
    const v = env[name];
    return v === undefined || v.trim() === '' ? fallback : v.trim();
  };
  const format = input('PRODPROOF_FORMAT', 'json');
  try {
    if (!isFormat(format)) throw new UsageError(`format must be md, json or sarif (got "${format}")`);
    const config = input('PRODPROOF_CONFIG', '');
    const report = runScan({
      path: input('PRODPROOF_PATH', '.'),
      failOn: input('PRODPROOF_FAIL_ON', '') || undefined,
      minScore: input('PRODPROOF_MIN_SCORE', '') || undefined,
      config: config || undefined,
    });

    const reportPath = resolve(input('PRODPROOF_REPORT_PATH', join(env.RUNNER_TEMP || '.', `prodproof-report.${format}`)));
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, render(report, format));

    const sarifFile = input('PRODPROOF_SARIF_FILE', '');
    if (sarifFile) {
      const sarifPath = resolve(sarifFile);
      mkdirSync(dirname(sarifPath), { recursive: true });
      writeFileSync(sarifPath, renderSarif(report));
    }
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${renderMarkdown(report)}\n`);
    if (env.GITHUB_OUTPUT) {
      appendFileSync(env.GITHUB_OUTPUT, `report-path=${reportPath}\nscore=${report.score}\npassed=${report.gate.passed}\n`);
    }
    const active = report.findings.filter((f) => !f.waived);
    for (const f of active.slice(0, 50)) log(annotation(f));
    log(`prodproof: gate ${report.gate.passed ? 'PASSED' : 'FAILED'}, score ${report.score}/100, ${active.length} active finding(s). Report: ${reportPath}\n`);
    return report.gate.passed ? EXIT.PASS : EXIT.GATE_FAILED;
  } catch (err) {
    if (err instanceof UsageError || err instanceof ConfigError) {
      log(`::error title=prodproof::${escapeCommand(err.message)}\n`);
      return EXIT.USAGE;
    }
    throw err;
  }
}
