import test from 'node:test';
import assert from 'node:assert/strict';
import { isIgnored, parseIgnore, pathMatchesPattern } from '../src/glob.js';
import { walk } from '../src/walk.js';
import { makeRepo, scanDir, findingsFor } from './helpers/repo.js';
import { fakeSecrets } from './helpers/bad-repo.js';

test('gitignore: unanchored names match at any depth', () => {
  const rules = parseIgnore('.env\nnode_modules/\n*.log\n', '');
  assert.equal(isIgnored(rules, '.env', false), true);
  assert.equal(isIgnored(rules, 'apps/web/.env', false), true);
  assert.equal(isIgnored(rules, 'debug.log', false), true);
  assert.equal(isIgnored(rules, 'node_modules', true), true);
  assert.equal(isIgnored(rules, 'node_modules', false), false, 'trailing slash only matches directories');
  assert.equal(isIgnored(rules, '.env.example', false), false);
});

test('gitignore: anchored, globstar and negation', () => {
  const rules = parseIgnore('/build\ndocs/**/*.tmp\n.env*\n!.env.example\n# comment\n', '');
  assert.equal(isIgnored(rules, 'build', true), true);
  assert.equal(isIgnored(rules, 'src/build', true), false);
  assert.equal(isIgnored(rules, 'docs/a/b/x.tmp', false), true);
  assert.equal(isIgnored(rules, 'docs/x.tmp', false), true);
  assert.equal(isIgnored(rules, '.env.local', false), true);
  assert.equal(isIgnored(rules, '.env.example', false), false);
});

test('gitignore: nested rules are scoped to their directory', () => {
  const rules = parseIgnore('secret.txt\n', 'pkg');
  assert.equal(isIgnored(rules, 'pkg/secret.txt', false), true);
  assert.equal(isIgnored(rules, 'other/secret.txt', false), false);
});

test('waiver path patterns: exact, directory prefix and glob', () => {
  assert.equal(pathMatchesPattern('src/config.js', 'src/config.js'), true);
  assert.equal(pathMatchesPattern('src', 'src/a/b.js'), true);
  assert.equal(pathMatchesPattern('src/', 'src/a/b.js'), true);
  assert.equal(pathMatchesPattern('tests/**/*.json', 'tests/x/y.json'), true);
  assert.equal(pathMatchesPattern('src', 'srcx/a.js'), false);
});

test('walker skips built-in directories and honours .gitignore (root and nested)', () => {
  const dir = makeRepo({
    'a.js': '',
    'node_modules/x/index.js': '',
    'dist/out.js': '',
    '.gitignore': 'ignored/\n*.tmp\n',
    'ignored/file.js': '',
    'keep.tmp': '',
    'pkg/.gitignore': 'local.txt\n',
    'pkg/local.txt': '',
    'pkg/kept.txt': '',
  });
  const paths = walk(dir).files.map((f) => f.path);
  assert.deepEqual(paths, ['.gitignore', 'a.js', 'pkg/.gitignore', 'pkg/kept.txt']);
});

test('walker caps the number of files and reports truncation', () => {
  const files = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`f${String(i).padStart(2, '0')}.txt`, 'x']));
  const result = walk(makeRepo(files), { maxFiles: 10 });
  assert.equal(result.files.length, 10);
  assert.equal(result.truncated, true);
});

test('config "ignore" patterns exclude paths from the scan', () => {
  const s = fakeSecrets();
  const dir = makeRepo({ 'fixtures/leak.js': `const api_key = "${s.generic}";\n` });
  assert.equal(findingsFor(scanDir(dir), 'SEC-002').length, 1);
  assert.equal(findingsFor(scanDir(dir, { ignore: ['fixtures/'] }), 'SEC-002').length, 0);
});

test('files over 1 MB and binary files are listed but their content is not scanned', () => {
  const s = fakeSecrets();
  const big = `const api_key = "${s.generic}";\n${'x'.repeat(1024 * 1024 + 10)}`;
  const dir = makeRepo({ 'big.js': big, 'image.png': `const api_key = "${s.generic}";` });
  const report = scanDir(dir);
  assert.equal(report.scan.filesScanned, 2);
  assert.equal(findingsFor(report, 'SEC-002').length, 0);
});
