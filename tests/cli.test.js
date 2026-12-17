import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createBadRepo } from './helpers/bad-repo.js';
import { GOOD_REPO, cli, makeRepo, tempDir } from './helpers/repo.js';

const bad = createBadRepo(join(tempDir(), 'bad-repo'));
const secretValues = Object.values(bad.secrets);

test('good fixture: exit 0, gate passed, score 100', () => {
  const r = cli([GOOD_REPO, '--format', 'json']);
  assert.equal(r.code, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.gate.passed, true);
  assert.equal(report.score, 100);
  assert.equal(report.summary.active, 0);
});

test('bad repository: exit 1 with findings across at least 6 categories', () => {
  const r = cli([bad.dir, '--format', 'json']);
  assert.equal(r.code, 1, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.gate.passed, false);
  const categories = new Set(report.findings.map((f) => f.category));
  assert.ok(categories.size >= 6, `categories: ${[...categories].join(', ')}`);
  for (const id of ['SEC-002', 'SEC-003', 'SEC-004', 'AGENT-001', 'AGENT-002', 'AGENT-003', 'TEST-001', 'CI-001', 'CI-002', 'CI-003', 'CI-004', 'DEP-001', 'DEP-002', 'OPS-002', 'OPS-003', 'DOC-001', 'DOC-002']) {
    assert.ok(report.findings.some((f) => f.checkId === id), `expected a ${id} finding`);
  }
});

test('JSON report contract', () => {
  const report = JSON.parse(cli([bad.dir, '--format', 'json']).stdout);
  assert.equal(report.schemaVersion, '1.0');
  assert.deepEqual(report.tool, { name: 'prodproof', version: '0.1.0' });
  assert.equal(typeof report.scannedPath, 'string');
  assert.match(report.timestamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(report.checksRun.length, 22);
  for (const c of report.checksRun) assert.ok(['pass', 'fail', 'waived', 'not_applicable', 'disabled', 'error'].includes(c.status));
  for (const f of report.findings) {
    for (const key of ['checkId', 'title', 'category', 'severity', 'message', 'fix', 'waived']) assert.ok(key in f, key);
  }
  assert.equal(typeof report.score, 'number');
  assert.deepEqual(Object.keys(report.gate).sort(), ['failOn', 'minScore', 'passed', 'reasons']);
});

test('secret values never appear in md, json or sarif output (stdout or --out file)', () => {
  assert.ok(secretValues.length >= 10);
  for (const format of ['md', 'json', 'sarif']) {
    const r = cli([bad.dir, '--format', format]);
    assert.equal(r.code, 1);
    const outFile = join(tempDir(), `report.${format}`);
    cli([bad.dir, '--format', format, '--out', outFile]);
    const written = readFileSync(outFile, 'utf8');
    for (const value of secretValues) {
      assert.equal(r.stdout.includes(value), false, `${format} stdout leaks a value`);
      assert.equal(written.includes(value), false, `${format} file leaks a value`);
    }
    assert.match(r.stdout, /\[redacted, \d+ chars\]/);
  }
});

test('markdown output shows gate, findings with locations and fixes', () => {
  const r = cli([bad.dir]);
  assert.match(r.stdout, /^# prodproof report/);
  assert.match(r.stdout, /\*\*Gate: FAILED\*\*/);
  assert.match(r.stdout, /`src\/config\.js:1`/);
  assert.match(r.stdout, /## How to fix/);
});

test('--out writes the file and prints a one-line summary', () => {
  const outFile = join(tempDir(), 'nested', 'r.json');
  const r = cli([GOOD_REPO, '--format', 'json', '--out', outFile]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /gate PASSED, score 100\/100/);
  assert.equal(JSON.parse(readFileSync(outFile, 'utf8')).score, 100);
});

test('--fail-on and --min-score override the defaults', () => {
  const dir = makeRepo({ 'README.md': '# x\n\n## Install\n\nnpm i x\n\n## Usage\n\nx\n' });
  assert.equal(cli([dir, '--fail-on', 'none', '--min-score', '0']).code, 0);
  assert.equal(cli([dir, '--fail-on=critical', '--min-score=0']).code, 0, 'no critical findings');
  assert.equal(cli([dir, '--fail-on=high', '--min-score=0']).code, 1, 'TEST-001 and CI-001 are high');
  assert.equal(cli([dir, '--fail-on=none', '--min-score=100']).code, 1, 'score below 100');
});

test('usage errors exit 2', () => {
  for (const args of [['--format', 'xml'], ['--nope'], ['does-not-exist-dir'], ['--fail-on', 'severe'], ['--min-score', '200'], ['--out'], ['a', 'b'], ['--config', 'missing.json']]) {
    const r = cli(args);
    assert.equal(r.code, 2, `${args.join(' ')} -> ${r.code}`);
    assert.match(r.stderr, /^prodproof: /);
  }
});

test('config errors exit 2 with a clear message', () => {
  const dir = makeRepo({ 'README.md': '# x' });
  writeFileSync(join(dir, '.prodproof.json'), '{ "failOn": "hgh" }');
  const r = cli([dir]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /"failOn" must be one of/);
  writeFileSync(join(dir, '.prodproof.json'), '{ not json');
  assert.match(cli([dir]).stderr, /invalid JSON/);
  writeFileSync(join(dir, '.prodproof.json'), '{ "waivers": [{ "id": "SEC-003", "reason": "x", "expires": "tomorrow" }] }');
  assert.match(cli([dir]).stderr, /YYYY-MM-DD/);
});

test('--config points at an explicit file; invalid waivers are reported, not fatal', () => {
  const dir = makeRepo({ 'README.md': '# x' });
  const cfg = join(tempDir(), 'custom.json');
  writeFileSync(cfg, JSON.stringify({ failOn: 'none', minScore: 0, waivers: [{ id: 'DOC-002', reason: '', expires: '2030-01-01' }] }));
  const r = cli([dir, '--config', cfg, '--format', 'json']);
  assert.equal(r.code, 0);
  const report = JSON.parse(r.stdout);
  assert.ok(report.findings.some((f) => f.checkId === 'CFG-001'));
  assert.equal(report.config.source, cfg);
});

test('--version, --help and --list-checks', () => {
  assert.equal(cli(['--version']).stdout.trim(), '0.1.0');
  const help = cli(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Exit codes:/);
  const list = cli(['--list-checks']);
  assert.match(list.stdout, /AGENT-002 +medium/);
  const json = JSON.parse(cli(['--list-checks', '--format', 'json']).stdout);
  assert.equal(json.length, 22);
  assert.ok(json.every((c) => c.rationale && c.fix && c.detection));
});
