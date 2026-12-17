import { actionDefinitionFiles, workflowFiles } from '../facts.js';

/** @typedef {import('../types.js').Check} Check */
/** @typedef {import('../types.js').Context} Context */
/** @typedef {import('../types.js').RawFinding} RawFinding */

const OTHER_CI_FILES = [
  '.gitlab-ci.yml', '.circleci/config.yml', 'azure-pipelines.yml', 'Jenkinsfile', 'bitbucket-pipelines.yml',
  '.travis.yml', '.buildkite/pipeline.yml', '.drone.yml', '.woodpecker.yml',
];

export const TEST_COMMAND =
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|\bnpm\s+t\b|\bnpx\s+(?:jest|vitest|mocha|ava|playwright\s+test)\b|\bnode\s+--test\b|\b(?:pytest|tox|nox|rspec|phpunit|vitest|jest|mocha|ctest)\b|\bpython\d?(?:\.\d+)?\s+-m\s+(?:pytest|unittest)\b|\bgo\s+test\b|\bcargo\s+(?:test|nextest)\b|\b(?:mvn|mvnw|gradle|gradlew)\b[^\n]*\b(?:test|verify|check)\b|\bdotnet\s+test\b|\bdeno\s+test\b|\b(?:make|just|task)\s+test\b|\bbundle\s+exec\s+(?:rspec|rake)\b|\bmix\s+test\b|\bflutter\s+test\b|\bswift\s+test\b/i;

/**
 * Lines with comments removed (YAML `#` comments; good enough for the patterns used here).
 * @param {string} text
 * @returns {Array<{n: number, line: string}>}
 */
export function codeLines(text) {
  return text.split(/\r?\n/).map((raw, i) => {
    const trimmed = raw.trimStart();
    const line = trimmed.startsWith('#') ? '' : raw.replace(/\s+#.*$/, '');
    return { n: i + 1, line };
  });
}

/** @param {Context} ctx */
function ciFiles(ctx) {
  const others = OTHER_CI_FILES.filter((p) => ctx.has(p));
  return [...workflowFiles(ctx).map((f) => f.path), ...others];
}

/** @type {Check} */
export const CI_001 = {
  id: 'CI-001',
  title: 'CI runs the tests',
  category: 'ci',
  severity: 'high',
  severityNote: 'high when no CI configuration exists; medium when CI exists but no test command was found in it',
  rationale:
    'Tests that only run on a developer\'s machine do not protect the main branch. CI makes the test suite a gate every change must pass, including changes proposed by agents.',
  fix: 'Add a CI workflow (for example .github/workflows/ci.yml) that installs dependencies and runs the test command on every push and pull request.',
  detection:
    'Looks for GitHub Actions workflows (.github/workflows/*.yml) and other CI configs (GitLab, CircleCI, Azure Pipelines, Jenkins, Bitbucket, Travis, Buildkite, Drone, Woodpecker), then searches them for a test command (npm/pnpm/yarn/bun test, node --test, pytest, tox, go test, cargo test, mvn/gradle test, dotnet test, make test...).',
  run(ctx) {
    const files = ciFiles(ctx);
    if (files.length === 0) return { findings: [{ message: 'No CI configuration found (.github/workflows, GitLab CI, CircleCI, ...).' }] };
    for (const p of files) {
      const text = ctx.readText(p) ?? '';
      if (codeLines(text).some(({ line }) => TEST_COMMAND.test(line))) return { details: { testsRunIn: p } };
    }
    return { findings: [{ severity: 'medium', path: files[0], message: `CI configuration found (${files.length} file(s)) but no step that runs the tests was detected.` }] };
  },
};

const USES = /^\s*-?\s*uses:\s*["']?([^"'\s#]+)/;

/** @type {Check} */
export const CI_002 = {
  id: 'CI-002',
  title: 'GitHub Actions pinned to a full commit SHA',
  category: 'ci',
  severity: 'medium',
  severityNote: 'medium for third-party actions; low for first-party actions (actions/*, github/*)',
  rationale:
    'Tags and branches are mutable: whoever controls the action repository can move "v1" to new code, which then runs in your workflows with your tokens and secrets (as in the tj-actions/changed-files compromise of March 2025). A 40-character commit SHA is immutable.',
  fix: 'Pin each action to the full commit SHA of the release you reviewed and keep the tag as a comment, e.g. "uses: owner/action@<40-char-sha> # v1.2.3". Let Dependabot or Renovate propose SHA updates.',
  detection:
    'Reads every "uses:" line in .github/workflows/*.yml, action.yml and .github/actions/**/action.yml. Local actions (./...) and docker:// references are skipped; any other reference whose ref is not a 40-character hexadecimal SHA is reported.',
  run(ctx) {
    const files = [...workflowFiles(ctx), ...actionDefinitionFiles(ctx)];
    if (files.length === 0) return { notApplicable: 'no GitHub Actions workflows or action definitions' };
    /** @type {RawFinding[]} */
    const findings = [];
    for (const f of files) {
      const text = ctx.readText(f.path);
      if (text === null) continue;
      for (const { n, line } of codeLines(text)) {
        const m = USES.exec(line);
        if (!m) continue;
        const ref = m[1];
        if (ref.startsWith('./') || ref.startsWith('docker://') || ref.startsWith('${{')) continue;
        const at = ref.lastIndexOf('@');
        const version = at === -1 ? '' : ref.slice(at + 1);
        if (/^[0-9a-f]{40}$/i.test(version)) continue;
        const owner = ref.split('/')[0].toLowerCase();
        const firstParty = owner === 'actions' || owner === 'github';
        const what = version ? `a mutable ref ("${version}")` : 'no ref at all';
        findings.push({ severity: firstParty ? 'low' : 'medium', path: f.path, line: n, message: `"${ref}" is pinned to ${what}, not a full commit SHA.` });
      }
    }
    return { findings };
  },
};

const PR_HEAD_CHECKOUT = /\$\{\{\s*github\.(?:event\.pull_request\.head\.(?:sha|ref|repo\.full_name)|head_ref)\s*\}\}|refs\/pull\//;

/** @type {Check} */
export const CI_003 = {
  id: 'CI-003',
  title: 'No pull_request_target with checkout of the PR head',
  category: 'ci',
  severity: 'high',
  rationale:
    'pull_request_target runs with the base repository\'s secrets and a write-capable token. Checking out the pull request head in that context lets anyone who opens a PR run their code with those privileges ("pwn request").',
  fix: 'Use the pull_request trigger for anything that builds or runs PR code. If pull_request_target is required (labelling, commenting), never check out or execute the PR head; pass data to a separate unprivileged workflow instead.',
  detection:
    'In workflows that mention the pull_request_target trigger, reports lines where a ref:, repository:, git checkout/fetch or gh pr checkout uses github.event.pull_request.head.sha/ref/repo.full_name, github.head_ref or refs/pull/.',
  run(ctx) {
    if (workflowFiles(ctx).length === 0) return { notApplicable: 'no GitHub Actions workflows' };
    /** @type {RawFinding[]} */
    const findings = [];
    for (const f of workflowFiles(ctx)) {
      const text = ctx.readText(f.path);
      if (text === null) continue;
      const lines = codeLines(text);
      if (!lines.some(({ line }) => /\bpull_request_target\b/.test(line))) continue;
      for (const { n, line } of lines) {
        const checkoutLike = /\b(ref|repository)\s*:|\bgit\s+(checkout|fetch|switch)\b/.test(line);
        if ((checkoutLike && PR_HEAD_CHECKOUT.test(line)) || /\bgh\s+pr\s+checkout\b/.test(line)) {
          findings.push({ path: f.path, line: n, message: 'Workflow triggered by pull_request_target checks out the pull request head.' });
        }
      }
    }
    return { findings };
  },
};

/** @type {Check} */
export const CI_004 = {
  id: 'CI-004',
  title: 'Workflows declare top-level permissions',
  category: 'ci',
  severity: 'medium',
  rationale:
    'Without a permissions block, the GITHUB_TOKEN gets the repository or organisation default, which is read-write on older repositories. A compromised step or action then has write access to code, releases and packages.',
  fix: 'Add a top-level "permissions:" block with the minimum needed (usually "contents: read") and grant extra scopes per job only where required.',
  detection: 'Reports each .github/workflows/*.yml file that has no "permissions:" key at column 0.',
  run(ctx) {
    if (workflowFiles(ctx).length === 0) return { notApplicable: 'no GitHub Actions workflows' };
    /** @type {RawFinding[]} */
    const findings = [];
    for (const f of workflowFiles(ctx)) {
      const text = ctx.readText(f.path);
      if (text === null) continue;
      if (!/^permissions\s*:/m.test(text)) findings.push({ path: f.path, message: `${f.path} has no top-level permissions block.` });
    }
    return { findings };
  },
};

export const CI_CHECKS = [CI_001, CI_002, CI_003, CI_004];
