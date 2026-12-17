import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAction, escapeCommand } from '../src/action.js';
import { renderSarif } from '../src/format/sarif.js';
import { createBadRepo } from './helpers/bad-repo.js';
import { GOOD_REPO, scanDir, tempDir } from './helpers/repo.js';

const bad = createBadRepo(join(tempDir(), 'bad-repo'));

test('SARIF 2.1.0 shape accepted by GitHub code scanning', () => {
  const report = scanDir(bad.dir, { waivers: [{ id: 'DOC-003', reason: 'tracked in release notes', expires: '2027-06-30' }] });
  const sarif = JSON.parse(renderSarif(report));
  assert.equal(sarif.version, '2.1.0');
  assert.match(sarif.$schema, /sarif-2\.1\.0/);
  assert.equal(sarif.runs.length, 1);
  const run = sarif.runs[0];
  assert.equal(run.tool.driver.name, 'prodproof');
  assert.equal(run.tool.driver.version, '0.1.0');
  const ruleIds = run.tool.driver.rules.map((r) => r.id);
  assert.equal(new Set(ruleIds).size, ruleIds.length, 'rule ids are unique');
  for (const rule of run.tool.driver.rules) {
    assert.ok(rule.shortDescription.text && rule.fullDescription.text && rule.help.text);
    assert.ok(['error', 'warning', 'note'].includes(rule.defaultConfiguration.level));
    assert.ok(/^[A-Z][A-Za-z0-9]*$/.test(rule.name), rule.name);
  }
  assert.equal(run.results.length, report.findings.length);
  for (const result of run.results) {
    assert.equal(run.tool.driver.rules[result.ruleIndex].id, result.ruleId);
    assert.ok(['error', 'warning', 'note'].includes(result.level));
    assert.equal(typeof result.message.text, 'string');
    assert.equal(result.locations.length, 1);
    const loc = result.locations[0].physicalLocation;
    assert.equal(loc.artifactLocation.uriBaseId, '%SRCROOT%');
    assert.ok(!loc.artifactLocation.uri.includes('\\') && !loc.artifactLocation.uri.startsWith('/'));
    assert.ok(Number.isInteger(loc.region.startLine) && loc.region.startLine >= 1);
  }
  const suppressed = run.results.filter((r) => r.suppressions);
  assert.equal(suppressed.length, 1);
  assert.equal(suppressed[0].suppressions[0].kind, 'external');
  const sec = run.tool.driver.rules.find((r) => r.id === 'SEC-002');
  assert.equal(sec.properties['security-severity'], '9.5');
  assert.ok(sec.properties.tags.includes('security'));
});

test('action: writes report, SARIF, job summary and outputs; exit code follows the gate', () => {
  const work = tempDir();
  const summary = join(work, 'summary.md');
  const output = join(work, 'output.txt');
  writeFileSync(summary, '');
  writeFileSync(output, '');
  const logs = [];
  const code = runAction(
    { PRODPROOF_PATH: bad.dir, PRODPROOF_FORMAT: 'json', PRODPROOF_SARIF_FILE: join(work, 'out', 'p.sarif'), PRODPROOF_REPORT_PATH: join(work, 'report.json'), GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, PRODPROOF_FAIL_ON: '', PRODPROOF_MIN_SCORE: '' },
    (t) => logs.push(t),
  );
  assert.equal(code, 1);
  const report = JSON.parse(readFileSync(join(work, 'report.json'), 'utf8'));
  assert.equal(report.gate.passed, false);
  assert.equal(JSON.parse(readFileSync(join(work, 'out', 'p.sarif'), 'utf8')).version, '2.1.0');
  assert.match(readFileSync(summary, 'utf8'), /# prodproof report/);
  const out = readFileSync(output, 'utf8');
  assert.match(out, /^report-path=.+report\.json$/m);
  assert.match(out, /^score=0$/m);
  assert.match(out, /^passed=false$/m);
  const all = logs.join('');
  assert.match(all, /::error file=src\/config\.js,line=1,title=prodproof SEC-002 \(critical\)::/);
  for (const value of Object.values(bad.secrets)) assert.equal(all.includes(value) || readFileSync(summary, 'utf8').includes(value), false);
});

test('action: passing repository and input validation', () => {
  const work = tempDir();
  const output = join(work, 'o.txt');
  writeFileSync(output, '');
  assert.equal(runAction({ PRODPROOF_PATH: GOOD_REPO, PRODPROOF_REPORT_PATH: join(work, 'r.md'), PRODPROOF_FORMAT: 'md', GITHUB_OUTPUT: output }, () => {}), 0);
  assert.match(readFileSync(output, 'utf8'), /passed=true/);
  const logs = [];
  assert.equal(runAction({ PRODPROOF_PATH: GOOD_REPO, PRODPROOF_FORMAT: 'xml' }, (t) => logs.push(t)), 2);
  assert.match(logs.join(''), /::error title=prodproof::/);
  assert.equal(runAction({ PRODPROOF_PATH: GOOD_REPO, PRODPROOF_FAIL_ON: 'bogus', PRODPROOF_REPORT_PATH: join(work, 'x.json') }, () => {}), 2);
});

test('workflow command escaping', () => {
  assert.equal(escapeCommand('a%b\nc'), 'a%25b%0Ac');
  assert.equal(escapeCommand('x:y,z', true), 'x%3Ay%2Cz');
});
