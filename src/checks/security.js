import { isIgnored, parseIgnore } from '../glob.js';
import { mask, scanSecrets } from '../secrets.js';
import { isAgentConfigPath } from './agent.js';

/** @typedef {import('../types.js').Check} Check */
/** @typedef {import('../types.js').RawFinding} RawFinding */

/** @type {Check} */
export const SEC_001 = {
  id: 'SEC-001',
  title: 'SECURITY.md (vulnerability disclosure policy)',
  category: 'security',
  severity: 'low',
  rationale:
    'A security policy tells researchers how to report a vulnerability privately. Without one, reports arrive as public issues, or not at all.',
  fix: 'Add SECURITY.md (root, .github/ or docs/) describing supported versions and a private reporting channel, for example GitHub private vulnerability reporting.',
  detection: 'Looks for SECURITY.md (or .rst/.txt) at the root, in .github/ or in docs/ (case-insensitive).',
  run(ctx) {
    const hit = ctx.files.find((f) => /^(?:\.github\/|docs\/)?security\.(md|rst|txt|markdown)$/i.test(f.path));
    if (!hit) return { findings: [{ message: 'No SECURITY.md found at the root, in .github/ or in docs/.' }] };
    return { details: { policy: hit.path } };
  },
};

const LOCKFILE_NAMES = new Set([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'poetry.lock', 'uv.lock',
  'pdm.lock', 'pipfile.lock', 'cargo.lock', 'go.sum', 'gemfile.lock', 'composer.lock', 'packages.lock.json',
]);

const MAX_FINDINGS_PER_FILE = 25;
const MAX_FINDINGS_TOTAL = 500;

/**
 * @param {string} name
 */
export function isEnvStyleFile(name) {
  return /^\.env(\.[\w.-]+)?$/i.test(name) || /\.env$/i.test(name);
}

/** @type {Check} */
export const SEC_002 = {
  id: 'SEC-002',
  title: 'No committed secrets',
  category: 'security',
  severity: 'critical',
  severityNote: 'critical for provider credentials and private keys; high for Stripe test keys, Slack webhooks and generic high-entropy assignments',
  rationale:
    'A secret committed to a repository must be treated as leaked: it stays in git history, in forks and in clones, and automated scanners harvest public repositories within minutes. Agents also copy secrets they find in context into new files.',
  fix: 'Revoke and rotate the credential first, then remove it from the code (read it from the environment or a secret manager) and purge it from git history if the repository was ever shared. prodproof never prints the value: open the file at the reported line.',
  detection:
    'Scans every text file under 1 MB (lockfiles and agent configs excluded; agent configs are covered by AGENT-001) for AWS access key IDs, GitHub classic and fine-grained tokens, Stripe live/test secret and restricted keys, Slack tokens and webhooks, PEM private key blocks with key material, and generic assignments (api_key, secret, token, password...) whose quoted value is 16+ characters, mixes letters and digits, has Shannon entropy >= 3.5 bits/char and does not look like a placeholder. Values are masked in every output.',
  run(ctx) {
    /** @type {RawFinding[]} */
    const findings = [];
    for (const f of ctx.files) {
      if (findings.length >= MAX_FINDINGS_TOTAL) break;
      const lower = f.name.toLowerCase();
      if (f.binary || f.large || LOCKFILE_NAMES.has(lower) || isAgentConfigPath(f.path)) continue;
      if (/\.min\.(js|css)$/.test(lower) || lower.endsWith('.map')) continue;
      const text = ctx.readText(f.path, false);
      if (text === null) continue;
      const matches = scanSecrets(text, { envStyle: isEnvStyleFile(f.name) }).slice(0, MAX_FINDINGS_PER_FILE);
      for (const m of matches) {
        const detail = m.detector === 'private-key-block' ? '' : ` ${mask(m.value)}`;
        findings.push({ severity: m.severity, path: f.path, line: m.line, message: `${m.label}${detail}.` });
      }
    }
    return { findings };
  },
};

/** @param {string} name */
export function isCommittedEnvFile(name) {
  if (!isEnvStyleFile(name)) return false;
  return !/[.-](example|sample|template|tpl|dist|schema)$/i.test(name) && !/\.(example|sample|template)\./i.test(name);
}

/** @type {Check} */
export const SEC_003 = {
  id: 'SEC-003',
  title: 'No committed .env files',
  category: 'security',
  severity: 'high',
  rationale:
    '.env files hold the real configuration of an environment and usually contain credentials. Committing one shares those values with everyone who can read the repository, now and in history.',
  fix: 'Delete the file from the repository (git rm --cached), rotate any credential it contained, add .env to .gitignore, and commit a .env.example with placeholder values instead.',
  detection:
    'Reports files named .env, .env.<anything> or <name>.env that are present and not ignored by .gitignore. Templates ending in .example, .sample, .template, .tpl, .dist or .schema are allowed.',
  run(ctx) {
    const findings = ctx.files
      .filter((f) => isCommittedEnvFile(f.name))
      .map((f) => ({ path: f.path, message: `Environment file ${f.path} is committed (not ignored by .gitignore).` }));
    return { findings };
  },
};

/** @type {Check} */
export const SEC_004 = {
  id: 'SEC-004',
  title: '.gitignore covers .env',
  category: 'security',
  severity: 'medium',
  rationale:
    'Ignoring .env up front prevents the most common way secrets get committed: a developer or an agent running git add -A in a working copy that contains local credentials.',
  fix: 'Add ".env" and ".env.*" to the root .gitignore, plus "!.env.example" if you ship a template.',
  detection: 'Parses the root .gitignore (gitignore pattern subset) and checks that a file named .env at the root would be ignored.',
  run(ctx) {
    if (!ctx.has('.gitignore')) return { findings: [{ message: 'No .gitignore at the repository root, so .env files are not ignored.' }] };
    const rules = parseIgnore(ctx.readText('.gitignore') ?? '', '');
    if (!isIgnored(rules, '.env', false)) {
      return { findings: [{ path: '.gitignore', message: '.gitignore does not ignore .env files.' }] };
    }
    return {};
  },
};

export const SECURITY_CHECKS = [SEC_001, SEC_002, SEC_003, SEC_004];
