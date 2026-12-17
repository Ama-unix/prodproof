import test from 'node:test';
import assert from 'node:assert/strict';
import { mask, scanSecrets, shannonEntropy, looksLikeGenericSecret } from '../src/secrets.js';
import { fakeSecrets, pemBlock } from './helpers/bad-repo.js';

const s = fakeSecrets();

/** @param {string} text */
const detectors = (text, opts) => scanSecrets(text, opts).map((m) => m.detector);

test('detects each provider pattern with its line number', () => {
  const text = [
    `aws = "${s.aws}"`,
    `gh = "${s.githubClassic}"`,
    `fine = "${s.githubFineGrained}"`,
    `live = "${s.stripeLive}"`,
    `test = "${s.stripeTest}"`,
    `slack = "${s.slack}"`,
  ].join('\n');
  const matches = scanSecrets(text);
  assert.deepEqual(
    matches.map((m) => [m.detector, m.line]),
    [
      ['aws-access-key-id', 1],
      ['github-classic-token', 2],
      ['github-fine-grained-token', 3],
      ['stripe-live-key', 4],
      ['stripe-test-key', 5],
      ['slack-token', 6],
    ],
  );
  assert.equal(matches.find((m) => m.detector === 'stripe-test-key')?.severity, 'high');
  assert.equal(matches.find((m) => m.detector === 'aws-access-key-id')?.severity, 'critical');
});

test('detects PEM private key blocks only when key material follows', () => {
  assert.deepEqual(detectors(pemBlock(s.pemBody)), ['private-key-block']);
  const header = pemBlock('').split('\n')[0];
  assert.deepEqual(detectors(`Never commit a file starting with ${header} to git.`), []);
});

test('generic assignments need entropy, digits and letters, and no placeholder', () => {
  assert.deepEqual(detectors(`const api_key = "${s.generic}";`), ['generic-secret-assignment']);
  assert.deepEqual(detectors(`"clientSecret": "${s.generic}"`), ['generic-secret-assignment']);
  assert.deepEqual(detectors('const api_key = "your-api-key-goes-here-123";'), []);
  assert.deepEqual(detectors('password = "aaaaaaaaaaaaaaaaaaaa1"'), []);
  assert.deepEqual(detectors('token: "${{ secrets.DEPLOY_TOKEN_2024 }}"'), []);
  assert.deepEqual(detectors(`tokenUrl = "${s.generic}"`), [], 'URL-like key names are not secrets');
  assert.deepEqual(detectors('secret = "0123456789abcdef0123456789abcdef01234567"'), [], 'commit SHA');
});

test('dotenv-style unquoted values are only scanned in env-style files', () => {
  const text = `DB_PASSWORD=${s.envPassword}\n`;
  assert.deepEqual(detectors(text), []);
  assert.deepEqual(detectors(text, { envStyle: true }), ['generic-secret-assignment']);
  assert.deepEqual(detectors('DB_PASSWORD=changeme-please-1234\n', { envStyle: true }), []);
});

test('generic matches overlapping a provider match are dropped', () => {
  const matches = scanSecrets(`githubToken = "${s.githubClassic}"`);
  assert.deepEqual(matches.map((m) => m.detector), ['github-classic-token']);
});

test('mask never reveals any character of the value', () => {
  const masked = mask(s.githubClassic);
  assert.equal(masked, `[redacted, ${s.githubClassic.length} chars]`);
  for (const chunk of [s.githubClassic.slice(0, 4), s.githubClassic.slice(-4)]) assert.equal(masked.includes(chunk), false);
});

test('entropy helper', () => {
  assert.equal(shannonEntropy('aaaa'), 0);
  assert.ok(shannonEntropy(s.generic) > 4);
  assert.equal(looksLikeGenericSecret('api_key', 'example-value-12345678'), false);
});

test('generic detectors stay linear on long identifier-like blobs (no catastrophic backtracking)', () => {
  const blob = 'Ab3'.repeat(350000); // about 1 MB, the per-file content limit
  const started = Date.now();
  scanSecrets(blob, { envStyle: true });
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
});
