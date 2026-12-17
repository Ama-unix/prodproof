import test from 'node:test';
import assert from 'node:assert/strict';
import { findingsFor, goodRepoWith, makeRepo, scanDir, statusOf } from './helpers/repo.js';

const SHA = 'a'.repeat(40);
const workflow = (body) => ({ '.github/workflows/ci.yml': body });

test('CI-001: no CI is high, CI without tests is medium, other CI systems count', () => {
  assert.deepEqual(findingsFor(scanDir(makeRepo({ 'a.txt': '' })), 'CI-001').map((f) => f.severity), ['high']);
  const noTests = findingsFor(scanDir(makeRepo(workflow('on: push\npermissions: {}\njobs:\n  b:\n    steps:\n      - run: npm run build\n      # - run: npm test\n'))), 'CI-001');
  assert.deepEqual(noTests.map((f) => f.severity), ['medium']);
  for (const [file, body] of [
    ['.gitlab-ci.yml', 'test:\n  script: pytest -q\n'],
    ['.circleci/config.yml', 'jobs:\n  t:\n    steps:\n      - run: go test ./...\n'],
    ['Jenkinsfile', "sh 'mvn -B verify'\n"],
  ]) {
    assert.equal(statusOf(scanDir(makeRepo({ [file]: body })), 'CI-001'), 'pass', file);
  }
});

test('CI-002: mutable refs reported with severity by owner; SHAs, local and docker refs pass', () => {
  const dir = makeRepo(workflow([
    'on: push',
    'permissions:',
    '  contents: read',
    'jobs:',
    '  t:',
    '    steps:',
    '      - uses: actions/checkout@v4',
    `      - uses: actions/setup-node@${SHA} # v4.1.0`,
    '      - uses: "third/party@main"',
    `      - uses: other/action@${SHA}`,
    '      - uses: ./.github/actions/local',
    '      - uses: docker://alpine:3.20',
    '      - uses: no/ref',
    '      # - uses: commented/out@v1',
    '      - run: npm test',
  ].join('\n')));
  const findings = findingsFor(scanDir(dir), 'CI-002');
  assert.deepEqual(findings.map((f) => [f.line, f.severity]).sort((a, b) => a[0] - b[0]), [[7, 'low'], [9, 'medium'], [13, 'medium']]);
  assert.match(findings.find((f) => f.line === 13)?.message ?? '', /no ref at all/);
});

test('CI-002: composite action definitions are checked too', () => {
  const findings = findingsFor(scanDir(makeRepo({ 'action.yml': 'runs:\n  using: composite\n  steps:\n    - uses: someone/thing@v2\n' })), 'CI-002');
  assert.deepEqual(findings.map((f) => f.path), ['action.yml']);
});

test('CI-003: pull_request_target with PR head checkout is high; pull_request is fine', () => {
  const body = (trigger) => `on:\n  ${trigger}:\npermissions:\n  contents: read\njobs:\n  t:\n    steps:\n      - uses: actions/checkout@${SHA}\n        with:\n          ref: \${{ github.event.pull_request.head.sha }}\n      - run: npm test\n`;
  const bad = findingsFor(scanDir(makeRepo(workflow(body('pull_request_target')))), 'CI-003');
  assert.deepEqual(bad.map((f) => [f.severity, f.line]), [['high', 10]]);
  assert.equal(statusOf(scanDir(makeRepo(workflow(body('pull_request')))), 'CI-003'), 'pass');
  const ghpr = findingsFor(scanDir(makeRepo(workflow('on: [pull_request_target]\npermissions: {}\njobs:\n  t:\n    steps:\n      - run: gh pr checkout ${{ github.event.number }}\n'))), 'CI-003');
  assert.equal(ghpr.length, 1);
});

test('CI-004: workflows without top-level permissions; job-level only does not count', () => {
  const dir = makeRepo({
    '.github/workflows/a.yml': 'on: push\njobs:\n  t:\n    permissions:\n      contents: read\n    steps:\n      - run: npm test\n',
    '.github/workflows/b.yml': 'on: push\npermissions: read-all\njobs: {}\n',
  });
  assert.deepEqual(findingsFor(scanDir(dir), 'CI-004').map((f) => f.path), ['.github/workflows/a.yml']);
  assert.equal(statusOf(scanDir(makeRepo({ 'a.txt': '' })), 'CI-004'), 'not_applicable');
});

test('good fixture passes all CI checks', () => {
  const report = scanDir(goodRepoWith({}));
  for (const id of ['CI-001', 'CI-002', 'CI-003', 'CI-004']) assert.equal(statusOf(report, id), 'pass', id);
});
