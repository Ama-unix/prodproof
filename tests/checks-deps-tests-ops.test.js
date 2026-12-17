import test from 'node:test';
import assert from 'node:assert/strict';
import { unpinnedRequirementLines } from '../src/checks/deps.js';
import { findingsFor, goodRepoWith, makeRepo, scanDir, statusOf } from './helpers/repo.js';

const pkg = (deps) => JSON.stringify({ name: 'x', version: '1.0.0', dependencies: deps });

test('TEST-001: test files, test directories or a real test script', () => {
  assert.equal(findingsFor(scanDir(makeRepo({ 'src/a.js': '' })), 'TEST-001')[0].severity, 'high');
  assert.equal(findingsFor(scanDir(makeRepo({ 'package.json': JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }) })), 'TEST-001').length, 1);
  for (const files of [{ 'src/a.test.ts': '' }, { 'pkg/foo_test.go': '' }, { 'test_app.py': '' }, { 'spec/a_spec.rb': '' }, { 'tests/run.sh': '' }, { 'package.json': JSON.stringify({ scripts: { test: 'vitest run' } }) }]) {
    assert.equal(statusOf(scanDir(makeRepo(files)), 'TEST-001'), 'pass', Object.keys(files)[0]);
  }
});

test('DEP-001: npm lockfile in the package directory or a workspace ancestor', () => {
  assert.equal(findingsFor(scanDir(makeRepo({ 'package.json': pkg({ a: '^1.0.0' }) })), 'DEP-001').length, 1);
  assert.equal(statusOf(scanDir(makeRepo({ 'package.json': pkg({ a: '^1.0.0' }), 'pnpm-lock.yaml': '' })), 'DEP-001'), 'pass');
  assert.equal(statusOf(scanDir(makeRepo({ 'package.json': '{}', 'package-lock.json': '{}', 'packages/a/package.json': pkg({ b: '1.0.0' }) })), 'DEP-001'), 'pass');
  assert.equal(statusOf(scanDir(makeRepo({ 'package.json': JSON.stringify({ name: 'no-deps' }) })), 'DEP-001'), 'not_applicable');
});

test('DEP-001: python, go, rust, ruby and php manifests', () => {
  const pyproject = '[project]\nname = "x"\ndependencies = [\n  "httpx>=0.27",\n]\n';
  assert.match(findingsFor(scanDir(makeRepo({ 'pyproject.toml': pyproject })), 'DEP-001')[0].message, /uv\.lock/);
  assert.equal(statusOf(scanDir(makeRepo({ 'pyproject.toml': pyproject, 'uv.lock': '' })), 'DEP-001'), 'pass');
  const poetry = '[tool.poetry.dependencies]\npython = "^3.12"\nrequests = "^2.31"\n';
  assert.equal(findingsFor(scanDir(makeRepo({ 'pyproject.toml': poetry })), 'DEP-001').length, 1);
  assert.equal(statusOf(scanDir(makeRepo({ 'pyproject.toml': '[tool.poetry.dependencies]\npython = "^3.12"\n' })), 'DEP-001'), 'not_applicable');
  const go = findingsFor(scanDir(makeRepo({ 'go.mod': 'module x\n\ngo 1.22\n\nrequire github.com/a/b v1.0.0\n' })), 'DEP-001');
  assert.match(go[0].message, /go\.sum/);
  assert.equal(findingsFor(scanDir(makeRepo({ 'Cargo.toml': '[package]\nname = "x"\n' })), 'DEP-001').length, 1);
  assert.equal(statusOf(scanDir(makeRepo({ 'Cargo.toml': '', 'crates/a/Cargo.toml': '', 'Cargo.lock': '' })), 'DEP-001'), 'pass');
  assert.equal(findingsFor(scanDir(makeRepo({ Gemfile: "gem 'rails'\n" })), 'DEP-001').length, 1);
  assert.equal(findingsFor(scanDir(makeRepo({ 'composer.json': '{"require":{"php":">=8.2","monolog/monolog":"^3"}}' })), 'DEP-001').length, 1);
});

test('DEP-001: requirements files must pin every line with ==', () => {
  assert.deepEqual(unpinnedRequirementLines('# comment\nflask==3.0.0\nrequests>=2\n-r other.txt\nnumpy\nx===1.0 # pinned\nlib @ git+https://h/r@' + 'b'.repeat(40) + '\n'), [3, 5]);
  const f = findingsFor(scanDir(makeRepo({ 'requirements-dev.txt': 'pytest\n' })), 'DEP-001');
  assert.deepEqual(f.map((x) => [x.path, x.line]), [['requirements-dev.txt', 1]]);
});

test('DEP-002: Dependabot or Renovate', () => {
  assert.equal(findingsFor(scanDir(makeRepo({ 'package.json': pkg({}) })), 'DEP-002').length, 1);
  assert.equal(statusOf(scanDir(makeRepo({ 'package.json': pkg({}), 'renovate.json': '{}' })), 'DEP-002'), 'pass');
  assert.equal(statusOf(scanDir(makeRepo({ 'package.json': JSON.stringify({ renovate: { extends: [] } }) })), 'DEP-002'), 'pass');
  assert.equal(statusOf(scanDir(makeRepo({ 'notes.txt': '' })), 'DEP-002'), 'not_applicable');
});

test('OPS-001: only for services; HEALTHCHECK, probes or health routes pass', () => {
  assert.equal(statusOf(scanDir(makeRepo({ 'index.js': '' })), 'OPS-001'), 'not_applicable');
  const svc = { 'package.json': pkg({ express: '4.19.2' }), 'package-lock.json': '{}' };
  assert.deepEqual(findingsFor(scanDir(makeRepo(svc)), 'OPS-001').map((f) => f.severity), ['info']);
  assert.equal(statusOf(scanDir(makeRepo({ ...svc, 'src/app.ts': "app.get('/healthz', h);" })), 'OPS-001'), 'pass');
  assert.equal(statusOf(scanDir(makeRepo({ ...svc, 'k8s/deploy.yaml': 'livenessProbe:\n  httpGet: {}\n' })), 'OPS-001'), 'pass');
  assert.equal(statusOf(scanDir(makeRepo({ Dockerfile: 'FROM x\nHEALTHCHECK CMD true\n' })), 'OPS-001'), 'pass');
});

test('OPS-002: rollback docs; severity depends on service detection', () => {
  assert.deepEqual(findingsFor(scanDir(makeRepo({ 'README.md': '# x' })), 'OPS-002').map((f) => f.severity), ['low']);
  assert.deepEqual(findingsFor(scanDir(makeRepo({ Dockerfile: 'FROM x' })), 'OPS-002').map((f) => f.severity), ['medium']);
  assert.equal(statusOf(scanDir(makeRepo({ 'README.md': '# x\n\n## Rolling back a release\n\nRe-tag.\n' })), 'OPS-002'), 'pass');
  assert.equal(statusOf(scanDir(makeRepo({ 'docs/runbook.md': 'Steps.' })), 'OPS-002'), 'pass');
  assert.equal(findingsFor(scanDir(makeRepo({ 'README.md': 'We never roll back in prose only.' })), 'OPS-002').length, 1);
});

test('OPS-003: backup/restore docs only when a database is detected', () => {
  assert.equal(statusOf(scanDir(makeRepo({ 'README.md': '# x' })), 'OPS-003'), 'not_applicable');
  for (const files of [{ 'package.json': pkg({ pg: '8.0.0' }) }, { 'db/migrations/1.sql': '' }, { 'prisma/schema.prisma': '' }, { 'compose.yaml': 'services:\n  db:\n    image: postgres:16\n' }]) {
    assert.equal(findingsFor(scanDir(makeRepo(files)), 'OPS-003').length, 1, Object.keys(files)[0]);
  }
  assert.equal(statusOf(scanDir(makeRepo({ 'migrations/1.sql': '', 'docs/ops.md': 'Backups run nightly. Restore with pg_restore.' })), 'OPS-003'), 'pass');
  assert.equal(findingsFor(scanDir(makeRepo({ 'migrations/1.sql': '', 'docs/ops.md': 'Backups run nightly.' })), 'OPS-003').length, 1);
});

test('OPS-004: observability dependency for services', () => {
  const svc = { 'requirements.txt': 'fastapi==0.115.0\n' };
  assert.equal(findingsFor(scanDir(makeRepo(svc)), 'OPS-004').length, 1);
  assert.equal(statusOf(scanDir(makeRepo({ 'requirements.txt': 'fastapi==0.115.0\nsentry-sdk==2.0.0\n' })), 'OPS-004'), 'pass');
  assert.equal(statusOf(scanDir(goodRepoWith({})), 'OPS-004'), 'pass');
});
