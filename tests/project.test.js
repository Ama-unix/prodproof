// Project-level invariants: skill format, generated docs in sync, version, action and workflow contracts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderChecksDoc } from '../src/checks-doc.js';
import { CHECKS } from '../src/checks/index.js';
import { VERSION } from '../src/version.js';
import { PROJECT_ROOT } from './helpers/repo.js';

const read = (rel) => readFileSync(join(PROJECT_ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

/** Minimal YAML frontmatter parser for `key: value` lines (what the Agent Skills format uses). */
function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  assert.ok(m, 'SKILL.md must start with a --- frontmatter block');
  const data = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([a-z][\w-]*):\s?(.*)$/.exec(line);
    assert.ok(kv, `unparseable frontmatter line: ${line}`);
    data[kv[1]] = kv[2].trim();
  }
  return { data, body: m[2] };
}

test('SKILL.md frontmatter follows the Agent Skills format', () => {
  const skillDir = join(PROJECT_ROOT, 'skills', 'prodproof');
  const { data, body } = frontmatter(read('skills/prodproof/SKILL.md'));
  assert.deepEqual(Object.keys(data).sort(), ['description', 'name']);
  assert.match(data.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(data.name.length <= 64);
  assert.equal(data.name, 'prodproof', 'name must match the folder name');
  assert.ok(readdirSync(join(skillDir, '..')).includes(data.name));
  assert.ok(data.description.length > 0 && data.description.length <= 1024, `description length ${data.description.length}`);
  assert.ok(!/[<>]/.test(data.description), 'no XML-like tags in description');
  assert.match(data.description, /Use (before|when)/, 'description says when to use it');
  assert.ok(body.split('\n').length < 500, 'body under 500 lines');
  assert.match(body, /references\/checks\.md/);
  assert.match(body, /Never weaken the gate/);
});

test('generated check reference is up to date in docs/ and in the skill', () => {
  const expected = renderChecksDoc();
  assert.equal(read('docs/checks.md'), expected, 'run `npm run docs`');
  assert.equal(read('skills/prodproof/references/checks.md'), expected, 'run `npm run docs`');
  for (const c of CHECKS) assert.ok(expected.includes(`## ${c.id}`));
});

test('check registry: unique stable IDs and complete documentation', () => {
  const ids = CHECKS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of CHECKS) {
    assert.match(c.id, /^(DOC|SEC|AGENT|TEST|CI|DEP|OPS|CFG)-\d{3}$/);
    assert.ok(c.title && c.rationale.length > 40 && c.fix.length > 20 && c.detection.length > 20, c.id);
  }
});

test('version is consistent across package.json, src/version.js and CHANGELOG', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, VERSION);
  assert.equal(pkg.private, true, 'stays private until the owner approves publishing');
  assert.equal(pkg.license, 'UNLICENSED');
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [], 'zero runtime dependencies');
  assert.deepEqual(Object.keys(pkg.devDependencies), ['typescript']);
  assert.match(pkg.devDependencies.typescript, /^\d+\.\d+\.\d+$/, 'dev dependency pinned exactly');
  assert.match(read('CHANGELOG.md'), new RegExp(`## \\[${VERSION.replace(/\./g, '\\.')}\\]`));
});

test('action.yml is composite, uses no third-party actions and exposes the documented interface', () => {
  const action = read('action.yml');
  assert.match(action, /using: composite/);
  assert.equal(/^\s*-?\s*uses:/m.test(action), false, 'no actions inside the composite');
  for (const input of ['path', 'fail-on', 'min-score', 'format', 'sarif-file']) assert.match(action, new RegExp(`^  ${input}:`, 'm'));
  for (const output of ['report-path', 'score', 'passed']) assert.match(action, new RegExp(`^  ${output}:`, 'm'));
  assert.equal(/run:.*\$\{\{\s*inputs\./.test(action), false, 'inputs must not be interpolated into shell code');
});

test('CI workflow: top-level read-only permissions, Node 20/22/24 on ubuntu and windows, self-check job', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /^permissions:\n  contents: read$/m);
  assert.match(ci, /node: \[20, 22, 24\]/);
  assert.match(ci, /os: \[ubuntu-latest, windows-latest\]/);
  assert.match(ci, /uses: \.\//);
  for (const m of ci.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) {
    const ref = m[1];
    if (ref.startsWith('./')) continue;
    const pinned = /@[0-9a-f]{40}$/.test(ref);
    const before = ci.slice(0, m.index).split('\n').slice(-2).join('\n');
    assert.ok(pinned || /TODO\(release\): pin/.test(before), `${ref} must be SHA-pinned or carry a TODO`);
  }
});
