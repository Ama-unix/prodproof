import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { defaultConfig } from '../../src/config.js';
import { scan } from '../../src/engine.js';
import { writeFiles } from './bad-repo.js';

export const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const GOOD_REPO = join(PROJECT_ROOT, 'tests', 'fixtures', 'good-repo');
export const BIN = join(PROJECT_ROOT, 'bin', 'prodproof.js');
export const FIXED_NOW = new Date('2026-12-17T12:00:00Z');

const created = [];
process.on('exit', () => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

/** @returns {string} new empty temp directory, removed when the test process exits */
export function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'prodproof-test-'));
  created.push(dir);
  return dir;
}

/** Reads a fixture directory into a { relativePath: content } map. */
export function loadFixture(dir = GOOD_REPO) {
  const out = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[relative(dir, p).replace(/\\/g, '/')] = readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

/**
 * Creates a temp repository. Entries with a null value are removed (handy with {...loadFixture(), 'X': null}).
 * @param {Record<string, string | null>} files
 */
export function makeRepo(files) {
  const dir = tempDir();
  writeFiles(dir, Object.fromEntries(Object.entries(files).filter(([, v]) => v !== null)));
  return dir;
}

/** The good fixture with overrides applied, as a temp repository. */
export function goodRepoWith(overrides) {
  return makeRepo({ ...loadFixture(), ...overrides });
}

export function scanDir(dir, config = {}) {
  return scan(dir, { config: { ...defaultConfig(), ...config }, now: FIXED_NOW });
}

export function findingsFor(report, id) {
  return report.findings.filter((f) => f.checkId === id);
}

export function statusOf(report, id) {
  return report.checksRun.find((c) => c.id === id)?.status;
}

/** Runs the CLI in a child process. */
export function cli(args, options = {}) {
  const result = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', cwd: options.cwd ?? PROJECT_ROOT });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}
