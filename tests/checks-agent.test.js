import test from 'node:test';
import assert from 'node:assert/strict';
import { isAgentConfigPath, isExactNpmSpec, unpinnedLaunch } from '../src/checks/agent.js';
import { fakeSecrets } from './helpers/bad-repo.js';
import { findingsFor, goodRepoWith, makeRepo, scanDir, statusOf } from './helpers/repo.js';

const s = fakeSecrets();
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

test('agent config paths', () => {
  for (const p of ['.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json', '.claude/settings.json', '.claude/settings.local.json', 'claude_desktop_config.json', 'sub/.mcp.json']) {
    assert.equal(isAgentConfigPath(p), true, p);
  }
  for (const p of ['mcp.json', 'package.json', 'claude/settings.json', 'docs/mcp.md']) assert.equal(isAgentConfigPath(p), false, p);
});

test('AGENT-001: provider token in an MCP env block is critical and masked', () => {
  const dir = makeRepo({ '.cursor/mcp.json': json({ mcpServers: { gh: { command: 'docker', args: ['run', 'x@sha256:abc'], env: { GITHUB_PERSONAL_ACCESS_TOKEN: s.githubClassic } } } }) });
  const findings = findingsFor(scanDir(dir), 'AGENT-001');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'critical');
  assert.equal(findings[0].path, '.cursor/mcp.json');
  assert.equal(findings[0].line, 10);
  assert.equal(findings[0].message.includes(s.githubClassic), false);
});

test('AGENT-001: literal value for a sensitive env key or header is high; references pass', () => {
  const dir = makeRepo({
    '.vscode/mcp.json': '// VS Code allows comments\n' + json({ servers: { api: { type: 'http', url: 'https://example.test/mcp', headers: { Authorization: 'Bearer abcd1234efgh' } } } }),
    '.claude/settings.json': json({ env: { DEBUG: 'true', API_KEY_PATH: '/home/me/key.txt', SERVICE_TOKEN: 'plainvalue99' } }),
    '.mcp.json': json({ mcpServers: { a: { command: 'npx', args: ['-y', 'a@1.0.0'], env: { API_TOKEN: '${API_TOKEN}', OTHER_SECRET: '{env:OTHER}', WIN_PAT: '%MY_PAT%' } } } }),
  });
  const findings = findingsFor(scanDir(dir), 'AGENT-001');
  assert.deepEqual(findings.map((f) => [f.path, f.severity]).sort(), [['.claude/settings.json', 'high'], ['.vscode/mcp.json', 'high']]);
  assert.match(findings.find((f) => f.path === '.vscode/mcp.json')?.message ?? '', /MCP server "api"/);
  for (const f of findings) assert.equal(/abcd1234efgh|plainvalue99/.test(f.message), false);
});

test('AGENT-002: unpinned launchers are reported, exact versions and local paths pass', () => {
  assert.deepEqual(unpinnedLaunch('npx', ['-y', '@modelcontextprotocol/server-github']), { launcher: 'npx', pkg: '@modelcontextprotocol/server-github' });
  assert.deepEqual(unpinnedLaunch('npx', ['-y', 'pkg@latest']), { launcher: 'npx', pkg: 'pkg@latest' });
  assert.deepEqual(unpinnedLaunch('npx', ['-y', 'pkg@^1.2.0']), { launcher: 'npx', pkg: 'pkg@^1.2.0' });
  assert.equal(unpinnedLaunch('npx', ['-y', '@scope/pkg@1.2.3']), null);
  assert.deepEqual(unpinnedLaunch('cmd', ['/c', 'npx', '-y', 'pkg']), { launcher: 'npx', pkg: 'pkg' });
  assert.deepEqual(unpinnedLaunch('npx -y pkg', []), { launcher: 'npx', pkg: 'pkg' });
  assert.deepEqual(unpinnedLaunch('uvx', ['mcp-server-fetch']), { launcher: 'uvx', pkg: 'mcp-server-fetch' });
  assert.equal(unpinnedLaunch('uvx', ['mcp-server-fetch==2025.1.1']), null);
  assert.deepEqual(unpinnedLaunch('pnpm', ['dlx', 'pkg']), { launcher: 'pnpm dlx', pkg: 'pkg' });
  assert.equal(unpinnedLaunch('npx', ['-y', './local-server']), null);
  assert.equal(unpinnedLaunch('node', ['server.js']), null);
  assert.equal(isExactNpmSpec('pkg@1.2.3-beta.1'), true);
  assert.equal(isExactNpmSpec('@scope/pkg'), false);

  const dir = makeRepo({ '.mcp.json': json({ mcpServers: { fs: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'] }, ok: { command: 'npx', args: ['-y', 'ok@1.0.0'] } } }) });
  const findings = findingsFor(scanDir(dir), 'AGENT-002');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 7);
  assert.match(findings[0].message, /"fs"/);
});

test('AGENT-002: unparseable config is reported as info', () => {
  const findings = findingsFor(scanDir(makeRepo({ '.mcp.json': '{ not json' })), 'AGENT-002');
  assert.deepEqual(findings.map((f) => f.severity), ['info']);
});

test('AGENT-003: missing instruction file is info, oversized file is low', () => {
  assert.deepEqual(findingsFor(scanDir(goodRepoWith({ 'AGENTS.md': null })), 'AGENT-003').map((f) => f.severity), ['info']);
  assert.equal(statusOf(scanDir(goodRepoWith({ 'AGENTS.md': null, '.claude/CLAUDE.md': '# x' })), 'AGENT-003'), 'pass');
  const big = findingsFor(scanDir(goodRepoWith({ 'AGENTS.md': 'x'.repeat(41 * 1024) })), 'AGENT-003');
  assert.deepEqual(big.map((f) => [f.severity, f.path]), [['low', 'AGENTS.md']]);
});
