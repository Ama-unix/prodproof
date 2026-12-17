import { npmDependencyNames, packageJsons, workflowFiles } from '../facts.js';
import { dirOf, isObject, joinPosix, parseJson, selfAndAncestors } from '../util.js';

/** @typedef {import('../types.js').Check} Check */
/** @typedef {import('../types.js').Context} Context */
/** @typedef {import('../types.js').RawFinding} RawFinding */

const NPM_LOCKS = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock'];
const PY_LOCKS = ['uv.lock', 'poetry.lock', 'pdm.lock', 'Pipfile.lock', 'pylock.toml'];

/**
 * @param {Context} ctx
 * @param {string} dir
 * @param {string[]} names
 * @param {boolean} ancestors  also look in parent directories (workspaces / monorepos)
 */
function findLock(ctx, dir, names, ancestors) {
  for (const d of ancestors ? selfAndAncestors(dir) : [dir]) {
    for (const name of names) if (ctx.has(joinPosix(d, name))) return joinPosix(d, name);
  }
  return undefined;
}

/** @param {string} name */
function isRequirementsFile(name) {
  return /^requirements.*\.txt$/i.test(name);
}

/**
 * Line numbers of requirement lines that are not pinned with == / === (or a git URL at a full SHA).
 * @param {string} text
 * @returns {number[]}
 */
export function unpinnedRequirementLines(text) {
  /** @type {number[]} */
  const out = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/\s+#.*$/, '').trim();
    if (!line || line.startsWith('#') || line.startsWith('-')) return;
    const pinned = /[^=!<>~]===?[^=]/.test(line) || /@\s*git\+\S+@[0-9a-f]{40}\b/i.test(line);
    if (!pinned) out.push(i + 1);
  });
  return out;
}

/** @param {string} text */
function pyprojectHasDependencies(text) {
  if (/^\s*dependencies\s*=\s*\[[^\]]*["'][A-Za-z]/m.test(text)) return true;
  const poetry = /^\s*\[tool\.poetry\.(?:group\.[\w-]+\.)?dependencies\]\s*$([\s\S]*?)(?=^\s*\[|(?![\s\S]))/m.exec(text);
  return Boolean(poetry && /^\s*(?!python\s*=)[A-Za-z0-9][\w.-]*\s*=/m.test(poetry[1]));
}

/** @type {Check} */
export const DEP_001 = {
  id: 'DEP-001',
  title: 'Lockfile present for each dependency manifest',
  category: 'dependencies',
  severity: 'medium',
  rationale:
    'Without a lockfile, every install resolves version ranges again, so CI, production and each developer can run different code, and a malicious release that matches the range is picked up silently. A committed lockfile makes builds reproducible and reviewable.',
  fix: 'Generate and commit the lockfile for the ecosystem (npm install, pnpm install, yarn, bun install, uv lock, poetry lock, go mod tidy, cargo generate-lockfile, bundle lock, composer update) and install from it in CI (npm ci, uv sync --frozen, ...). Pin every line of requirements*.txt with ==.',
  detection:
    'package.json with dependencies needs package-lock.json, npm-shrinkwrap.json, pnpm-lock.yaml, yarn.lock, bun.lock or bun.lockb in its directory or an ancestor (workspaces). pyproject.toml with dependencies needs uv.lock, poetry.lock, pdm.lock, Pipfile.lock, pylock.toml or a requirements*.txt next to it; Pipfile needs Pipfile.lock; every requirements*.txt line must be pinned with ==. go.mod with requires needs go.sum; Cargo.toml needs Cargo.lock (directory or ancestor); Gemfile needs Gemfile.lock; composer.json with packages needs composer.lock.',
  run(ctx) {
    /** @type {RawFinding[]} */
    const findings = [];
    /** @type {Set<string>} */
    const ecosystems = new Set();

    for (const { path, dir, data } of packageJsons(ctx)) {
      if (npmDependencyNames(data).length === 0) continue;
      ecosystems.add('npm');
      if (!findLock(ctx, dir, NPM_LOCKS, true)) findings.push({ path, message: `${path} declares dependencies but no npm/pnpm/yarn/bun lockfile was found.` });
    }

    for (const f of ctx.files) {
      const dir = dirOf(f.path);
      const lower = f.name.toLowerCase();
      if (lower === 'pyproject.toml') {
        if (!pyprojectHasDependencies(ctx.readText(f.path) ?? '')) continue;
        ecosystems.add('python');
        const hasRequirements = ctx.files.some((o) => dirOf(o.path) === dir && isRequirementsFile(o.name));
        if (!findLock(ctx, dir, PY_LOCKS, true) && !hasRequirements) {
          findings.push({ path: f.path, message: `${f.path} declares dependencies but no uv.lock, poetry.lock, pdm.lock, Pipfile.lock or pinned requirements file was found.` });
        }
      } else if (f.name === 'Pipfile') {
        ecosystems.add('python');
        if (!ctx.has(joinPosix(dir, 'Pipfile.lock'))) findings.push({ path: f.path, message: `${f.path} has no Pipfile.lock.` });
      } else if (isRequirementsFile(f.name)) {
        ecosystems.add('python');
        const lines = unpinnedRequirementLines(ctx.readText(f.path) ?? '');
        if (lines.length > 0) {
          const shown = lines.slice(0, 10).join(', ') + (lines.length > 10 ? ', ...' : '');
          findings.push({ path: f.path, line: lines[0], message: `${f.path} has ${lines.length} requirement(s) not pinned with == (line ${shown}).` });
        }
      } else if (f.name === 'go.mod') {
        if (!/^\s*require\b/m.test(ctx.readText(f.path) ?? '')) continue;
        ecosystems.add('go');
        if (!ctx.has(joinPosix(dir, 'go.sum')) && !findLock(ctx, dir, ['go.work.sum'], true)) findings.push({ path: f.path, message: `${f.path} has requirements but no go.sum.` });
      } else if (f.name === 'Cargo.toml') {
        ecosystems.add('rust');
        if (!findLock(ctx, dir, ['Cargo.lock'], true)) findings.push({ path: f.path, message: `${f.path} has no Cargo.lock in its directory or a parent workspace.` });
      } else if (f.name === 'Gemfile') {
        ecosystems.add('ruby');
        if (!ctx.has(joinPosix(dir, 'Gemfile.lock'))) findings.push({ path: f.path, message: `${f.path} has no Gemfile.lock.` });
      } else if (f.name === 'composer.json') {
        const data = parseJson(ctx.readText(f.path) ?? '');
        const req = isObject(data) && isObject(data.require) ? Object.keys(data.require).filter((k) => k !== 'php' && !k.startsWith('ext-')) : [];
        if (req.length === 0) continue;
        ecosystems.add('php');
        if (!ctx.has(joinPosix(dir, 'composer.lock'))) findings.push({ path: f.path, message: `${f.path} has no composer.lock.` });
      }
    }

    if (ecosystems.size === 0) return { notApplicable: 'no supported dependency manifest with dependencies detected' };
    return { findings, details: { ecosystems: [...ecosystems].sort().join(', ') } };
  },
};

const UPDATE_BOT_FILES = [
  '.github/dependabot.yml', '.github/dependabot.yaml', 'renovate.json', 'renovate.json5', '.renovaterc',
  '.renovaterc.json', '.renovaterc.json5', '.github/renovate.json', '.github/renovate.json5', '.gitlab/renovate.json',
];

/** @type {Check} */
export const DEP_002 = {
  id: 'DEP-002',
  title: 'Automated dependency updates (Dependabot or Renovate)',
  category: 'dependencies',
  severity: 'low',
  rationale:
    'Pinned dependencies and actions are only safe if someone updates them. An update bot turns security fixes into reviewable pull requests instead of relying on someone remembering to check.',
  fix: 'Add .github/dependabot.yml (or a Renovate config) covering each package ecosystem and "github-actions".',
  detection: 'Looks for .github/dependabot.yml, renovate.json(5), .renovaterc(.json), .github/renovate.json(5) or a "renovate" key in the root package.json. Not applicable when the repository has no dependency manifest and no workflow.',
  run(ctx) {
    const hit = UPDATE_BOT_FILES.find((p) => ctx.has(p));
    if (hit) return { details: { config: hit } };
    const rootPkg = packageJsons(ctx).find((p) => p.dir === '');
    if (rootPkg && isObject(rootPkg.data.renovate)) return { details: { config: 'package.json#renovate' } };
    const manifests = /^(package\.json|pyproject\.toml|requirements.*\.txt|pipfile|go\.mod|cargo\.toml|gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?|.*\.csproj)$/i;
    const hasManifest = ctx.files.some((f) => manifests.test(f.name));
    if (!hasManifest && workflowFiles(ctx).length === 0) return { notApplicable: 'no dependency manifest or workflow to update' };
    return { findings: [{ message: 'No Dependabot or Renovate configuration found.' }] };
  },
};

export const DEP_CHECKS = [DEP_001, DEP_002];
