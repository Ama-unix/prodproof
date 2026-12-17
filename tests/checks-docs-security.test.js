import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSpdx } from '../src/checks/docs.js';
import { fakeSecrets } from './helpers/bad-repo.js';
import { findingsFor, goodRepoWith, makeRepo, scanDir, statusOf } from './helpers/repo.js';

const s = fakeSecrets();

test('DOC-001: missing README is high, README without install/usage is medium', () => {
  const none = scanDir(goodRepoWith({ 'README.md': null }));
  assert.deepEqual(findingsFor(none, 'DOC-001').map((f) => f.severity), ['high']);
  const thin = findingsFor(scanDir(goodRepoWith({ 'README.md': '# Title\n\nSome text.\n' })), 'DOC-001');
  assert.equal(thin.length, 1);
  assert.equal(thin[0].severity, 'medium');
  assert.match(thin[0].message, /installation or usage/);
  assert.equal(thin[0].path, 'README.md');
  const rst = scanDir(goodRepoWith({ 'README.md': null, 'README.rst': 'Project\n=======\n\nInstallation\n------------\n\npip install x\n\nUsage\n-----\n\nx --help\n' }));
  assert.equal(statusOf(rst, 'DOC-001'), 'pass');
});

test('DOC-002: missing LICENSE is medium and mentions package.json; SPDX detection', () => {
  const missing = findingsFor(scanDir(goodRepoWith({ LICENSE: null })), 'DOC-002');
  assert.equal(missing[0].severity, 'medium');
  const pkgDeclared = findingsFor(scanDir(makeRepo({ 'package.json': '{"name":"x","license":"MIT"}' })), 'DOC-002');
  assert.match(pkgDeclared[0].message, /package\.json declares "MIT"/);
  const good = scanDir(goodRepoWith({}));
  assert.equal(good.checksRun.find((c) => c.id === 'DOC-002')?.details?.spdx, 'MIT');
  const odd = findingsFor(scanDir(goodRepoWith({ LICENSE: 'All rights reserved by nobody in particular.\n' })), 'DOC-002');
  assert.equal(odd[0].severity, 'info');
  assert.equal(detectSpdx('                                 Apache License\n                           Version 2.0, January 2004'), 'Apache-2.0');
  assert.equal(detectSpdx('SPDX-License-Identifier: MPL-2.0'), 'MPL-2.0');
  assert.equal(detectSpdx('Redistribution and use in source and binary forms ... Neither the name of'), 'BSD-3-Clause');
});

test('DOC-003 and SEC-001: changelog and security policy locations', () => {
  const report = scanDir(goodRepoWith({ 'CHANGELOG.md': null, 'SECURITY.md': null }));
  assert.equal(findingsFor(report, 'DOC-003').length, 1);
  assert.equal(findingsFor(report, 'SEC-001').length, 1);
  const moved = scanDir(goodRepoWith({ 'CHANGELOG.md': null, 'docs/CHANGELOG.md': '# Changes', 'SECURITY.md': null, '.github/SECURITY.md': '# Policy' }));
  assert.equal(statusOf(moved, 'DOC-003'), 'pass');
  assert.equal(statusOf(moved, 'SEC-001'), 'pass');
});

test('SEC-002: reports path:line with masked values and skips lockfiles and agent configs', () => {
  const dir = makeRepo({
    'src/a.js': `\n\nconst t = "${s.githubClassic}";\n`,
    'package-lock.json': `{"x": "${s.githubClassic}"}`,
    '.mcp.json': `{"x": "${s.githubClassic}"}`,
  });
  const findings = findingsFor(scanDir(dir), 'SEC-002');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].path, 'src/a.js');
  assert.equal(findings[0].line, 3);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].message.includes(s.githubClassic), false);
  assert.match(findings[0].message, /\[redacted, 40 chars\]/);
});

test('SEC-002: gitignored files are not scanned (not committed)', () => {
  const dir = makeRepo({ '.gitignore': 'local/\n', 'local/creds.js': `const api_key = "${s.generic}";\n` });
  assert.equal(findingsFor(scanDir(dir), 'SEC-002').length, 0);
});

test('SEC-003: committed .env files, templates allowed', () => {
  const dir = makeRepo({ '.env': 'A=1\n', 'api/.env.production': 'A=1\n', 'prod.env': 'A=1\n', '.env.example': 'A=\n', '.env.sample': 'A=\n', '.envrc': 'use nix\n' });
  const paths = findingsFor(scanDir(dir), 'SEC-003').map((f) => f.path);
  assert.deepEqual(paths, ['.env', 'api/.env.production', 'prod.env']);
});

test('SEC-004: .gitignore must ignore .env', () => {
  assert.match(findingsFor(scanDir(makeRepo({ 'a.txt': '' })), 'SEC-004')[0].message, /No \.gitignore/);
  assert.equal(findingsFor(scanDir(makeRepo({ '.gitignore': 'node_modules/\n' })), 'SEC-004')[0].path, '.gitignore');
  assert.equal(statusOf(scanDir(makeRepo({ '.gitignore': '.env*\n' })), 'SEC-004'), 'pass');
  assert.equal(findingsFor(scanDir(makeRepo({ '.gitignore': '.env\n!.env\n' })), 'SEC-004').length, 1);
});
