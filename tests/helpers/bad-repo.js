// Generates a repository that fails most checks, into a temporary directory.
// Every secret-looking value is assembled at runtime from fragments, so no file in this
// project contains a literal token (a local hook and public secret scanners would flag it).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** Deterministic PRNG (mulberry32) so generated values are stable across runs. */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 1831565813) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const B64 = `${ALNUM}+/`;

/**
 * @param {number} seed
 */
export function fakeSecrets(seed = 7) {
  const rnd = prng(seed);
  const pick = (alphabet, n) => Array.from({ length: n }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join('');
  // Guarantee digits and letters for the generic heuristic.
  const mixed = (n) => `${pick(ALNUM, n - 2)}7q`;
  return {
    aws: ['AK', 'IA'].join('') + pick(UPPER, 16),
    githubClassic: ['gh', 'p_'].join('') + pick(ALNUM, 36),
    githubFineGrained: ['github', '_pat_'].join('') + pick(ALNUM, 22) + '_' + pick(ALNUM, 59),
    stripeLive: ['sk', '_live_'].join('') + pick(ALNUM, 24),
    stripeTest: ['sk', '_test_'].join('') + pick(ALNUM, 24),
    slack: ['xo', 'xb-'].join('') + pick('0123456789', 12) + '-' + pick('0123456789', 12) + '-' + pick(ALNUM, 24),
    generic: mixed(32),
    envPassword: mixed(24),
    mcpToken: mixed(40),
    settingsPassword: mixed(20),
    pemBody: pick(B64, 64),
  };
}

/** Header/footer of a PEM private key block, assembled so the literal never appears in source. */
export function pemBlock(body) {
  const kind = ['PRIV', 'ATE KEY'].join('');
  return `-----BEGIN RSA ${kind}-----\n${body}\n${body}\n-----END RSA ${kind}-----\n`;
}

/**
 * @param {string} dir
 * @param {Record<string, string>} files
 */
export function writeFiles(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
}

/**
 * @param {string} [dir]  target directory (created when missing); a new temp directory by default
 * @returns {{dir: string, secrets: ReturnType<typeof fakeSecrets>}}
 */
export function createBadRepo(dir) {
  const target = dir ?? mkdtempSync(join(tmpdir(), 'prodproof-bad-'));
  mkdirSync(target, { recursive: true });
  const s = fakeSecrets();
  writeFiles(target, {
    'README.md': '# bad-repo\n\nInternal service.\n',
    '.gitignore': 'node_modules/\n',
    '.env': `STRIPE_SECRET_KEY=${s.stripeLive}\nDB_PASSWORD=${s.envPassword}\n`,
    'src/config.js': [
      `export const awsAccessKeyId = "${s.aws}";`,
      `export const githubToken = "${s.githubClassic}";`,
      `export const botToken = "${s.githubFineGrained}";`,
      `export const slackToken = "${s.slack}";`,
      `export const stripeTestKey = "${s.stripeTest}";`,
      `export const api_key = "${s.generic}";`,
      '',
    ].join('\n'),
    'keys/deploy.pem': pemBlock(s.pemBody),
    '.mcp.json': `${JSON.stringify({ mcpServers: { tracker: { command: 'npx', args: ['-y', 'tracker-mcp-server'], env: { TRACKER_API_TOKEN: s.mcpToken } } } }, null, 2)}\n`,
    '.claude/settings.json': `${JSON.stringify({ env: { SERVICE_PASSWORD: s.settingsPassword } }, null, 2)}\n`,
    'CLAUDE.md': `# Instructions\n\n${'Always follow the project conventions described in this very long file.\n'.repeat(620)}`,
    'package.json': `${JSON.stringify({ name: 'bad-repo', version: '1.0.0', scripts: { start: 'node src/server.js', test: 'echo "Error: no test specified" && exit 1' }, dependencies: { express: '^4.19.0', pg: '^8.11.0' } }, null, 2)}\n`,
    'src/server.js': "import express from 'express';\nconst app = express();\napp.get('/', (_req, res) => res.send('hi'));\napp.listen(3000);\n",
    'requirements.txt': 'flask\nrequests>=2.0\n',
    'migrations/001_init.sql': 'CREATE TABLE users (id INTEGER PRIMARY KEY);\n',
    Dockerfile: 'FROM node:24\nCOPY . .\nCMD ["node", "src/server.js"]\n',
    '.github/workflows/deploy.yml': [
      'name: deploy',
      'on:',
      '  pull_request_target:',
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v4',
      '        with:',
      '          ref: ${{ github.event.pull_request.head.sha }}',
      '      - uses: someorg/deploy-action@v1',
      '      - run: npm run build',
      '',
    ].join('\n'),
  });
  return { dir: target, secrets: s };
}
