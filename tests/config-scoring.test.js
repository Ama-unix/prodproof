import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError, validateConfig, isIsoDate } from '../src/config.js';
import { computeGate, computeScore } from '../src/scoring.js';
import { evaluateWaivers } from '../src/engine.js';
import { findingsFor, goodRepoWith, scanDir, statusOf } from './helpers/repo.js';

/** @param {unknown} raw @param {RegExp} pattern */
function rejects(raw, pattern) {
  assert.throws(() => validateConfig(raw, '.prodproof.json'), (err) => err instanceof ConfigError && pattern.test(err.message));
}

test('config: defaults and valid values', () => {
  const c = validateConfig({ $schema: 'x', failOn: 'medium', minScore: 80, disabledChecks: ['OPS-004'], ignore: ['tests/fixtures/'], maxFiles: 500, waivers: [{ id: 'SEC-003', path: '.env.test', reason: 'fixture values only', expires: '2027-01-31' }] });
  assert.equal(c.failOn, 'medium');
  assert.equal(c.minScore, 80);
  assert.deepEqual(c.disabledChecks, ['OPS-004']);
  assert.equal(c.waivers.length, 1);
  assert.deepEqual(validateConfig({}), { failOn: 'high', minScore: 70, disabledChecks: [], waivers: [], ignore: [], maxFiles: 20000 });
});

test('config: strict validation with clear messages', () => {
  rejects([], /must be a JSON object/);
  rejects({ failon: 'high' }, /unknown key "failon"/);
  rejects({ failOn: 'severe' }, /"failOn" must be one of critical, high, medium, low, info, none/);
  rejects({ minScore: '80' }, /"minScore" must be a number/);
  rejects({ minScore: 101 }, /between 0 and 100/);
  rejects({ maxFiles: 0 }, /positive integer/);
  rejects({ disabledChecks: ['NOPE-1'] }, /unknown check ID "NOPE-1"/);
  rejects({ disabledChecks: ['CFG-001'] }, /CFG-001 cannot be disabled/);
  rejects({ ignore: [''] }, /"ignore" must be an array/);
  rejects({ waivers: {} }, /"waivers" must be an array/);
  rejects({ waivers: [{ id: 'SEC-002', reason: 'x', expires: '2027-01-01', note: 1 }] }, /waivers\[0\] has unknown key "note"/);
  rejects({ waivers: [{ id: 'XYZ' }] }, /waivers\[0\]\.id must be a known check ID/);
  rejects({ waivers: [{ id: 'CFG-001', reason: 'x', expires: '2027-01-01' }] }, /cannot be waived/);
  rejects({ waivers: [{ id: 'SEC-002', reason: 'x', expires: '31/12/2027' }] }, /YYYY-MM-DD/);
  rejects({ waivers: [{ id: 'SEC-002', reason: 'x', expires: '2027-02-30' }] }, /YYYY-MM-DD/);
  rejects({ waivers: [{ id: 'SEC-002', reason: 42, expires: '2027-01-01' }] }, /reason must be a string/);
  assert.equal(isIsoDate('2028-02-29'), true);
  assert.equal(isIsoDate('2027-02-29'), false);
});

test('waivers: missing reason, missing expiry and past expiry are reported, not applied', () => {
  const { active, problems } = evaluateWaivers(
    [
      { id: 'DOC-002', reason: 'license pending', expires: '2026-12-17' },
      { id: 'DOC-003', reason: '  ', expires: '2027-01-01' },
      { id: 'SEC-001', reason: 'later' },
      { id: 'OPS-002', reason: 'old', expires: '2026-12-16' },
    ],
    '2026-12-17',
    '.prodproof.json',
  );
  assert.deepEqual(active.map((w) => w.id), ['DOC-002'], 'expiry date is inclusive');
  assert.equal(problems.length, 3);
  assert.match(problems[0].message, /no reason/);
  assert.match(problems[1].message, /no expiry/);
  assert.match(problems[2].message, /expired on 2026-12-16/);
});

test('waivers end to end: valid waiver hides the finding from score and gate; invalid ones raise CFG-001', () => {
  const base = goodRepoWith({ LICENSE: null, 'CHANGELOG.md': null });
  const plain = scanDir(base);
  assert.equal(plain.score, 100 - 7 - 3);

  const waived = scanDir(base, {
    waivers: [
      { id: 'DOC-002', reason: 'owner has not chosen a license yet', expires: '2027-03-01' },
      { id: 'DOC-003', reason: '', expires: '2027-03-01' },
    ],
  });
  const doc2 = findingsFor(waived, 'DOC-002');
  assert.equal(doc2[0].waived, true);
  assert.equal(doc2[0].waiver?.reason, 'owner has not chosen a license yet');
  assert.equal(statusOf(waived, 'DOC-002'), 'waived');
  assert.equal(findingsFor(waived, 'DOC-003')[0].waived, false, 'waiver without reason is not applied');
  assert.equal(findingsFor(waived, 'CFG-001').length, 1);
  assert.equal(waived.score, 100 - 3 - 7, 'DOC-002 no longer counts, CFG-001 (medium) does');

  const expired = scanDir(base, { waivers: [{ id: 'DOC-002', reason: 'old decision', expires: '2026-01-01' }] });
  assert.equal(findingsFor(expired, 'DOC-002')[0].waived, false);
  assert.match(findingsFor(expired, 'CFG-001')[0].message, /expired on 2026-01-01/);
});

test('waivers with a path only match findings on that path', () => {
  const dir = goodRepoWith({ '.gitignore': 'node_modules/\n', '.env': 'A=1\n', 'api/.env': 'A=1\n' });
  const report = scanDir(dir, { waivers: [{ id: 'SEC-003', path: 'api/', reason: 'local fixture values', expires: '2027-01-01' }] });
  assert.deepEqual(findingsFor(report, 'SEC-003').map((f) => [f.path, f.waived]), [['.env', false], ['api/.env', true]]);
});

test('disabled checks are listed as disabled and produce no findings', () => {
  const report = scanDir(goodRepoWith({ LICENSE: null }), { disabledChecks: ['DOC-002'] });
  assert.equal(statusOf(report, 'DOC-002'), 'disabled');
  assert.equal(findingsFor(report, 'DOC-002').length, 0);
});

test('scoring: each check counts once at its highest active severity', () => {
  const f = (checkId, severity, waived = false) => ({ checkId, severity, waived, title: '', category: 'docs', message: '', fix: '' });
  assert.equal(computeScore([]), 100);
  assert.equal(computeScore([f('A', 'low'), f('A', 'critical'), f('A', 'medium')]), 70);
  assert.equal(computeScore([f('A', 'high'), f('B', 'medium'), f('C', 'low'), f('D', 'info')]), 100 - 15 - 7 - 3);
  assert.equal(computeScore([f('A', 'critical', true)]), 100);
  assert.equal(computeScore(Array.from({ length: 5 }, (_, i) => f(`X${i}`, 'critical'))), 0);
});

test('gate: failOn threshold and minScore', () => {
  const f = (severity) => ({ checkId: 'A', severity, waived: false, title: '', category: 'docs', message: '', fix: '' });
  assert.equal(computeGate([f('medium')], 93, 'high', 70).passed, true);
  assert.equal(computeGate([f('medium')], 93, 'medium', 70).passed, false);
  assert.equal(computeGate([f('critical')], 70, 'none', 70).passed, true);
  const g = computeGate([f('high')], 60, 'high', 70);
  assert.equal(g.passed, false);
  assert.equal(g.reasons.length, 2);
});
