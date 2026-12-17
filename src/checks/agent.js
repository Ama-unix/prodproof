import { PLACEHOLDER, keyParts, mask, scanSecrets } from '../secrets.js';
import { isObject, lineOf, parseJsonc } from '../util.js';

/** @typedef {import('../types.js').Check} Check */
/** @typedef {import('../types.js').Context} Context */
/** @typedef {import('../types.js').RawFinding} RawFinding */

/**
 * MCP and agent configuration files that are commonly committed.
 * @param {string} path POSIX relative path
 */
export function isAgentConfigPath(path) {
  const lower = path.toLowerCase();
  const name = lower.slice(lower.lastIndexOf('/') + 1);
  return (
    name === '.mcp.json' ||
    name === 'claude_desktop_config.json' ||
    name === 'mcp_config.json' ||
    /(^|\/)\.[^/]+\/mcp\.json$/.test(lower) || // .cursor/mcp.json, .vscode/mcp.json, .roo/mcp.json ...
    /(^|\/)\.claude\/settings(\.[\w-]+)?\.json$/.test(lower) ||
    /(^|\/)\.gemini\/settings\.json$/.test(lower)
  );
}

/**
 * @param {Context} ctx
 */
function agentConfigFiles(ctx) {
  return ctx.files.filter((f) => isAgentConfigPath(f.path));
}

const SENSITIVE_PARTS = new Set([
  'key', 'apikey', 'token', 'secret', 'password', 'passwd', 'pwd', 'pat', 'auth', 'authorization', 'credential',
  'credentials', 'cookie', 'bearer', 'session',
]);
const NON_SECRET_PARTS = new Set(['public', 'url', 'uri', 'endpoint', 'host', 'path', 'id', 'name', 'file', 'dir', 'region', 'model', 'type']);

/** @param {string} key */
export function isSensitiveKey(key) {
  const parts = keyParts(key);
  return parts.some((p) => SENSITIVE_PARTS.has(p)) && !parts.some((p) => NON_SECRET_PARTS.has(p));
}

/** @param {string} value */
export function isReference(value) {
  return /\$\{[^}]+\}|\$[A-Za-z_][A-Za-z0-9_]*|\{env:[^}]+\}|^env:|%[A-Za-z_][A-Za-z0-9_]*%|\{\{[^}]+\}\}/.test(value);
}

/** @param {string} value */
function isLiteralSecretValue(value) {
  const v = value.replace(/^bearer\s+/i, '').trim();
  return v.length >= 8 && !isReference(v) && !PLACEHOLDER.test(v) && !/^(true|false|null|\d+)$/i.test(v);
}

/**
 * Visits string entries of every `env` / `headers` object, with the MCP server name when known.
 * @param {unknown} node
 * @param {string[]} trail
 * @param {(server: string | undefined, key: string, value: string) => void} visit
 */
function visitEnvEntries(node, trail, visit) {
  if (Array.isArray(node)) {
    node.forEach((child, i) => visitEnvEntries(child, [...trail, String(i)], visit));
    return;
  }
  if (!isObject(node)) return;
  for (const [key, value] of Object.entries(node)) {
    const lower = key.toLowerCase();
    if ((lower === 'env' || lower === 'headers') && isObject(value)) {
      const idx = Math.max(trail.lastIndexOf('mcpServers'), trail.lastIndexOf('servers'));
      const server = idx >= 0 ? trail[idx + 1] : undefined;
      for (const [k, v] of Object.entries(value)) if (typeof v === 'string') visit(server, k, v);
    } else {
      visitEnvEntries(value, [...trail, key], visit);
    }
  }
}

/** @type {Check} */
export const AGENT_001 = {
  id: 'AGENT-001',
  title: 'No literal secrets in MCP / agent configuration',
  category: 'agent',
  severity: 'critical',
  severityNote: 'critical for recognised credentials; high for literal values of sensitive-looking env vars or headers',
  rationale:
    'MCP and agent config files (.mcp.json, .cursor/mcp.json, .vscode/mcp.json, .claude/settings*.json, claude_desktop_config.json) are shared through the repository and loaded by every collaborator\'s agent. A token pasted into an env block or header is a committed secret, and the agent can echo it into logs, prompts and new files.',
  fix: 'Rotate the credential, then replace the literal with an environment reference such as "${API_TOKEN}" (Claude Code, Cursor) or an input variable ("${input:api-token}" in VS Code), and keep the real value in the user environment or a secret manager.',
  detection:
    'Runs the SEC-002 detectors over every agent config file, then parses it (JSONC tolerated) and reports string values in any env or headers object whose key looks sensitive (token, key, secret, password, auth, PAT...) and whose value is a literal of 8+ characters rather than a ${VAR}/{env:VAR}/%VAR% reference or a placeholder. Values are masked.',
  run(ctx) {
    /** @type {RawFinding[]} */
    const findings = [];
    for (const f of agentConfigFiles(ctx)) {
      const text = ctx.readText(f.path);
      if (text === null) continue;
      const matches = scanSecrets(text);
      for (const m of matches) {
        findings.push({ severity: m.severity === 'critical' ? 'critical' : 'high', path: f.path, line: m.line, message: `${m.label} ${mask(m.value)} in agent configuration.` });
      }
      const data = parseJsonc(text);
      if (data === undefined) continue;
      visitEnvEntries(data, [], (server, key, value) => {
        if (!isSensitiveKey(key) || !isLiteralSecretValue(value)) return;
        if (matches.some((m) => value.includes(m.value))) return;
        const where = server ? ` of MCP server "${server}"` : '';
        findings.push({ severity: 'high', path: f.path, line: lineOf(text, value) ?? lineOf(text, `"${key}"`), message: `Literal value ${mask(value)} for "${key}"${where}; use an environment reference instead.` });
      });
    }
    return { findings };
  },
};

const EXACT_NPM_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** @param {string} spec */
export function isExactNpmSpec(spec) {
  const at = spec.lastIndexOf('@');
  if (at <= 0) return false;
  return EXACT_NPM_VERSION.test(spec.slice(at + 1));
}

/** @param {string} spec */
export function isExactPythonSpec(spec) {
  return /^[A-Za-z0-9._-]+(\[[^\]]*\])?(==\d[\w.+!-]*|@\d+(\.\d+)*[\w.+-]*)$/.test(spec.replace(/\s+/g, ''));
}

/** @param {string} command */
function commandName(command) {
  const base = command.replace(/\\/g, '/').split('/').pop() ?? '';
  return base.replace(/\.(cmd|exe|bat|ps1)$/i, '').toLowerCase();
}

/**
 * Returns the launcher and package spec when a server is started from a registry package without an exact version.
 * @param {string} command
 * @param {string[]} args
 * @returns {{launcher: string, pkg: string} | null}
 */
export function unpinnedLaunch(command, args) {
  let rest = [...args];
  if (rest.length === 0 && /\s/.test(command.trim())) {
    rest = command.trim().split(/\s+/);
    command = /** @type {string} */ (rest.shift());
  }
  let cmd = commandName(command);
  if (cmd === 'cmd' && /^\/c$/i.test(rest[0] ?? '')) {
    rest.shift();
    cmd = commandName(rest.shift() ?? '');
  }
  let launcher;
  if (cmd === 'npx' || cmd === 'bunx' || cmd === 'pnpx') {
    launcher = cmd;
  } else if ((cmd === 'pnpm' || cmd === 'yarn') && rest[0] === 'dlx') {
    launcher = `${cmd} dlx`;
    rest.shift();
  } else if (cmd === 'bun' && rest[0] === 'x') {
    launcher = 'bun x';
    rest.shift();
  } else if (cmd === 'uvx') {
    launcher = 'uvx';
  } else if (cmd === 'uv' && rest[0] === 'tool' && rest[1] === 'run') {
    launcher = 'uv tool run';
    rest = rest.slice(2);
  } else {
    return null;
  }

  let pkg;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '-p' || a === '--package' || a === '--from') {
      pkg = rest[i + 1];
      break;
    }
    const inline = /^--(?:package|from)=(.+)$/.exec(a);
    if (inline) {
      pkg = inline[1];
      break;
    }
    if (a.startsWith('-')) continue;
    pkg = a;
    break;
  }
  if (!pkg || /^(\.|\/|[A-Za-z]:[\\/]|file:|git\+|https?:)/.test(pkg)) return null;
  const python = launcher === 'uvx' || launcher === 'uv tool run';
  const pinned = python ? isExactPythonSpec(pkg) : isExactNpmSpec(pkg);
  return pinned ? null : { launcher, pkg };
}

/** @type {Check} */
export const AGENT_002 = {
  id: 'AGENT-002',
  title: 'MCP servers pinned to an exact version',
  category: 'agent',
  severity: 'medium',
  rationale:
    'A server launched with "npx -y some-package" (or uvx/bunx/pnpm dlx) downloads and executes whatever version the registry serves at that moment, with the agent\'s permissions and the user\'s credentials. A compromised or hijacked release runs on every collaborator\'s machine at their next session.',
  fix: 'Pin an exact version in the launch arguments, for example "npx -y @scope/server@1.4.2" or "uvx package==1.4.2", and update it deliberately (Dependabot/Renovate cannot see these pins, so review them on a schedule).',
  detection:
    'Parses mcpServers / servers entries in agent config files. When the command is npx, bunx, pnpx, pnpm dlx, yarn dlx, bun x, uvx or uv tool run (also behind "cmd /c"), the first package argument (or --package/--from value) must carry an exact version (name@1.2.3 or name==1.2.3). Local paths and URLs are ignored.',
  run(ctx) {
    /** @type {RawFinding[]} */
    const findings = [];
    for (const f of agentConfigFiles(ctx)) {
      const text = ctx.readText(f.path);
      if (text === null) continue;
      const data = parseJsonc(text);
      if (data === undefined) {
        findings.push({ severity: 'info', path: f.path, message: `${f.path} is not valid JSON/JSONC, so its MCP servers could not be checked.` });
        continue;
      }
      if (!isObject(data)) continue;
      const mcp = isObject(data.mcp) ? data.mcp : {};
      for (const group of [data.mcpServers, data.servers, mcp.servers]) {
        if (!isObject(group)) continue;
        for (const [name, server] of Object.entries(group)) {
          if (!isObject(server) || typeof server.command !== 'string') continue;
          const args = Array.isArray(server.args) ? server.args.filter((a) => typeof a === 'string') : [];
          const hit = unpinnedLaunch(server.command, args);
          if (hit) {
            findings.push({ path: f.path, line: lineOf(text, `"${hit.pkg}"`) ?? lineOf(text, `"${name}"`), message: `MCP server "${name}" runs "${hit.launcher} ${hit.pkg}" without an exact version.` });
          }
        }
      }
    }
    return { findings };
  },
};

const INSTRUCTION_FILE = /^(agents|claude|claude\.local)\.md$/i;
export const INSTRUCTION_FILE_LIMIT = 40 * 1024;

/** @type {Check} */
export const AGENT_003 = {
  id: 'AGENT-003',
  title: 'Agent instruction file (AGENTS.md / CLAUDE.md) present and concise',
  category: 'agent',
  severity: 'low',
  severityNote: 'info when no instruction file exists; low when one exceeds 40 KB',
  rationale:
    'AGENTS.md / CLAUDE.md tell coding agents how to build, test and respect the project\'s rules, so their changes match the project instead of guessing. These files are loaded into every session: past roughly 40 KB they crowd out the actual task and instructions get ignored.',
  fix: 'Add a short AGENTS.md (or CLAUDE.md) with build, test and lint commands, conventions and no-go areas. If it is over 40 KB, move reference material into linked docs and keep the file to rules and commands.',
  detection: 'Looks for AGENTS.md or CLAUDE.md at the root (or .claude/CLAUDE.md) and measures every AGENTS.md, CLAUDE.md and CLAUDE.local.md in the repository.',
  run(ctx) {
    /** @type {RawFinding[]} */
    const findings = [];
    const present = ctx.findRoot(['AGENTS.md', 'CLAUDE.md']) ?? (ctx.has('.claude/CLAUDE.md') ? '.claude/CLAUDE.md' : undefined);
    if (!present) findings.push({ severity: 'info', message: 'No AGENTS.md or CLAUDE.md at the repository root.' });
    for (const f of ctx.files) {
      if (INSTRUCTION_FILE.test(f.name) && f.size > INSTRUCTION_FILE_LIMIT) {
        findings.push({ severity: 'low', path: f.path, message: `${f.path} is ${Math.round(f.size / 1024)} KB (limit 40 KB); it is loaded into every agent session.` });
      }
    }
    if (present) return { findings, details: { instructions: present } };
    return { findings };
  },
};

export const AGENT_CHECKS = [AGENT_001, AGENT_002, AGENT_003];
