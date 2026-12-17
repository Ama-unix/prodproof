import { packageJsons } from '../facts.js';

/** @typedef {import('../types.js').Check} Check */

const TEST_DIR_SEGMENT = /(^|\/)(test|tests|__tests__|spec|specs|e2e|testing)\//i;
const TEST_FILE = [
  /\.(test|spec)\.[cm]?[jt]sx?$/i,
  /_test\.(go|py|rs|exs?|dart)$/i,
  /^test_.+\.py$/i,
  /_spec\.rb$/i,
  /(Test|Tests|IT)\.(java|kt|cs|scala)$/,
  /Test\.php$/,
  /\.(test|spec)\.(mjs|cjs)$/i,
];
const NPM_DEFAULT_TEST = /no test specified/i;

/** @type {Check} */
export const TEST_001 = {
  id: 'TEST-001',
  title: 'Automated tests present',
  category: 'tests',
  severity: 'high',
  rationale:
    'Tests are the only scalable evidence that code does what it claims, and they are what lets a reviewer (or an agent) change it safely later. Agent-written code without tests ships unverified behaviour.',
  fix: 'Add automated tests for the critical paths (for example under tests/ with the language\'s standard runner) and a "test" command (npm test, pytest, go test, cargo test...) that runs them.',
  detection:
    'Passes when a file lives under a test, tests, __tests__, spec, specs, e2e or testing directory, or matches a common test file name (*.test.*, *.spec.*, *_test.go, test_*.py, *_spec.rb, *Test.java...), or when a package.json defines a "test" script other than the npm placeholder.',
  run(ctx) {
    const testFiles = ctx.files.filter((f) => TEST_DIR_SEGMENT.test(f.path) || TEST_FILE.some((re) => re.test(f.name)));
    const scripts = packageJsons(ctx)
      .map((p) => p.data.scripts)
      .filter((s) => typeof s === 'object' && s !== null);
    const testScript = scripts.some((s) => {
      const t = /** @type {Record<string, unknown>} */ (s).test;
      return typeof t === 'string' && t.trim() !== '' && !NPM_DEFAULT_TEST.test(t);
    });
    if (testFiles.length === 0 && !testScript) {
      return { findings: [{ message: 'No test files, test directories or test script found.' }] };
    }
    return { details: { testFiles: testFiles.length, testScript } };
  },
};

export const TEST_CHECKS = [TEST_001];
