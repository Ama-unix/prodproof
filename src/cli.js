import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { CHECKS } from './checks/index.js';
import { CONFIG_FILE_NAME, ConfigError, defaultConfig, loadConfig, parseFailOn, parseMinScore } from './config.js';
import { ScanError, scan } from './engine.js';
import { FORMATS, isFormat, render } from './format/index.js';
import { VERSION } from './version.js';

/** @typedef {import('./types.js').Report} Report */
/** @typedef {import('./format/index.js').Format} Format */

export class UsageError extends Error {}

export const EXIT = { PASS: 0, GATE_FAILED: 1, USAGE: 2 };

export const HELP = `prodproof ${VERSION} - deterministic production-readiness gate

Usage:
  prodproof [path] [options]

Arguments:
  path                    repository directory to scan (default: current directory)

Options:
  --format <md|json|sarif>  output format (default: md)
  --out <file>              write the report to a file instead of stdout
  --fail-on <severity>      fail the gate on any active finding at or above:
                            critical, high, medium, low, info, none (default: high)
  --min-score <0-100>       fail the gate when the score is below this (default: 70)
  --config <file>           configuration file (default: <path>/.prodproof.json if present)
  --list-checks             list checks and exit (honours --format json)
  -v, --version             print the version and exit
  -h, --help                print this help and exit

Exit codes:
  0  gate passed
  1  gate failed
  2  usage, configuration or internal error
`;

/**
 * @typedef {object} CliOptions
 * @property {string} [path]
 * @property {string} format
 * @property {string} [out]
 * @property {string} [failOn]
 * @property {string} [minScore]
 * @property {string} [config]
 * @property {boolean} listChecks
 * @property {boolean} version
 * @property {boolean} help
 */

/**
 * @param {string[]} argv
 * @returns {CliOptions}
 */
export function parseArgs(argv) {
  /** @type {CliOptions} */
  const opts = { format: 'md', listChecks: false, version: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    /** @type {string | undefined} */
    let inline;
    if (arg.startsWith('--') && arg.includes('=')) {
      inline = arg.slice(arg.indexOf('=') + 1);
      arg = arg.slice(0, arg.indexOf('='));
    }
    const valueFor = () => {
      if (inline !== undefined) return inline;
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new UsageError(`${arg} requires a value`);
      i++;
      return next;
    };
    switch (arg) {
      case '--format': opts.format = valueFor(); break;
      case '--out': opts.out = valueFor(); break;
      case '--fail-on': opts.failOn = valueFor(); break;
      case '--min-score': opts.minScore = valueFor(); break;
      case '--config': opts.config = valueFor(); break;
      case '--list-checks': opts.listChecks = true; break;
      case '-v': case '--version': opts.version = true; break;
      case '-h': case '--help': opts.help = true; break;
      default:
        if (inline !== undefined || (arg.startsWith('-') && arg !== '-')) throw new UsageError(`unknown option: ${argv[i]}`);
        if (opts.path !== undefined) throw new UsageError(`unexpected extra argument: ${arg}`);
        opts.path = arg;
    }
    if (inline !== undefined && ['--list-checks', '-v', '--version', '-h', '--help'].includes(arg)) {
      throw new UsageError(`${arg} does not take a value`);
    }
  }
  if (!isFormat(opts.format)) throw new UsageError(`--format must be one of ${FORMATS.join(', ')} (got "${opts.format}")`);
  return opts;
}

/**
 * Resolves configuration and runs the scan. Throws UsageError / ConfigError for exit code 2.
 * @param {{path?: string, failOn?: string, minScore?: string, config?: string}} opts
 * @param {Date} [now]
 * @returns {Report}
 */
export function runScan(opts, now) {
  const target = resolve(opts.path ?? '.');
  if (!existsSync(target) || !statSync(target).isDirectory()) throw new UsageError(`not a directory: ${opts.path ?? '.'}`);

  /** @type {string | undefined} */
  let configPath;
  if (opts.config) {
    configPath = resolve(opts.config);
    if (!existsSync(configPath)) throw new UsageError(`config file not found: ${opts.config}`);
  } else if (existsSync(join(target, CONFIG_FILE_NAME))) {
    configPath = join(target, CONFIG_FILE_NAME);
  }
  const config = configPath ? loadConfig(configPath) : defaultConfig();
  if (opts.failOn !== undefined) config.failOn = parseFailOn(opts.failOn, '--fail-on');
  if (opts.minScore !== undefined) config.minScore = parseMinScore(opts.minScore, '--min-score');

  try {
    return scan(target, { config, configPath, now });
  } catch (err) {
    if (err instanceof ScanError) throw new UsageError(err.message);
    throw err;
  }
}

/** @param {string} format */
function listChecks(format) {
  if (format === 'json') {
    const list = CHECKS.map(({ id, title, category, severity, severityNote, rationale, fix, detection }) => ({ id, title, category, severity, severityNote, rationale, fix, detection }));
    return `${JSON.stringify(list, null, 2)}\n`;
  }
  const rows = CHECKS.map((c) => `${c.id.padEnd(10)} ${c.severity.padEnd(9)} ${c.category.padEnd(13)} ${c.title}`);
  return `${'ID'.padEnd(10)} ${'SEVERITY'.padEnd(9)} ${'CATEGORY'.padEnd(13)} TITLE\n${rows.join('\n')}\n`;
}

/**
 * @param {string[]} argv
 * @returns {number} exit code
 */
export function main(argv) {
  try {
    const opts = parseArgs(argv);
    if (opts.help) {
      process.stdout.write(HELP);
      return EXIT.PASS;
    }
    if (opts.version) {
      process.stdout.write(`${VERSION}\n`);
      return EXIT.PASS;
    }
    if (opts.listChecks) {
      process.stdout.write(listChecks(opts.format));
      return EXIT.PASS;
    }
    const report = runScan(opts);
    const text = render(report, /** @type {Format} */ (opts.format));
    if (opts.out) {
      const outPath = resolve(opts.out);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, text);
      process.stdout.write(
        `prodproof: gate ${report.gate.passed ? 'PASSED' : 'FAILED'}, score ${report.score}/100, ${report.summary.active} active finding(s); ${opts.format} report written to ${opts.out}\n`,
      );
    } else {
      process.stdout.write(text);
    }
    return report.gate.passed ? EXIT.PASS : EXIT.GATE_FAILED;
  } catch (err) {
    if (err instanceof UsageError || err instanceof ConfigError) {
      process.stderr.write(`prodproof: ${err.message}\nRun "prodproof --help" for usage.\n`);
      return EXIT.USAGE;
    }
    const e = /** @type {Error} */ (err);
    process.stderr.write(`prodproof: internal error: ${e.stack ?? e.message}\n`);
    return EXIT.USAGE;
  }
}
