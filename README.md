# prodproof

A deterministic production-readiness gate for code repositories, whether the code was written by AI agents or by people.

> AI writes the code; engineering ships it.

prodproof scans a repository folder and produces an evidence-based report: every finding cites a file (and a line when relevant), never an opinion from a language model. It computes a score and a pass/fail gate you can enforce locally, in CI, or from inside a coding agent. One engine, three ways to run it:

- a **CLI** (`prodproof`),
- an **agent skill** (`skills/prodproof/SKILL.md`) for Claude Code and other Agent Skills compatible tools,
- a **GitHub composite Action** (`action.yml`).

> Status: 0.1.0, unreleased. The package is not published to npm yet and the repository is private. License: to be chosen by the owner before the first public release (MIT or Apache-2.0 proposed).

## The problem

Coding agents produce working code quickly. What they skip, and what reviewers miss under volume, is the part that makes code safe to ship: secrets kept out of the repository, tests that run in CI, pinned dependencies and actions, least-privilege workflows, a way to roll back, a restore procedure for the database. Agents also bring new configuration surfaces into the repository, such as `.mcp.json` files with tokens pasted into `env` blocks, or MCP servers launched with `npx -y <package>` that execute whatever version the registry serves that day.

## Why prodproof

- **Deterministic.** Same repository, same report. No network calls, no LLM, no telemetry. It can be a CI gate, and it can be the check an agent runs before it says "done".
- **Evidence-based.** Each finding names the check ID, the file and line, and a concrete fix. The rationale and detection logic of every check are documented in [docs/checks.md](docs/checks.md).
- **Covers agent configuration.** MCP config secrets, unpinned MCP servers and AGENTS.md / CLAUDE.md hygiene, next to the classic hygiene checks (docs, secrets, CI supply chain, tests, dependency pinning, operability).
- **Waivers are accountable.** Accepting a risk requires a reason and an expiry date. A waiver without them is ignored and reported.
- **Secrets are masked.** Detected values are never printed in any output format: `[redacted, 40 chars]`.
- **Zero runtime dependencies.** Plain ESM JavaScript, Node.js >= 20.

It is not a malware scanner for skills, an MCP/OpenAPI tool-surface reviewer, or a SAST tool. It is a fast, explainable gate for the engineering basics that decide whether code is ready to run in production.

## Install

### CLI

Until the package is published, run it from a clone:

```sh
git clone <repository-url> prodproof
node prodproof/bin/prodproof.js path/to/repo
```

Planned after publication (pin the version):

```sh
npx prodproof@0.1.0 path/to/repo
```

### Agent skill

Copy `skills/prodproof/` into your agent's skills directory, for example `.claude/skills/prodproof/` in a project or `~/.claude/skills/prodproof/` for all projects. The skill tells the agent to run prodproof before declaring work done, fix findings or waive them with a reason, and re-run, and forbids weakening the gate. Once the repository is public it can also be installed with the skills.sh CLI.

### GitHub Action

```yaml
permissions:
  contents: read

jobs:
  prodproof:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@<full-commit-sha> # pin by SHA
        with:
          persist-credentials: false
      - id: prodproof
        uses: <owner>/prodproof@<full-commit-sha> # pin by SHA once released
        with:
          path: .
          fail-on: high
          min-score: "70"
          sarif-file: prodproof.sarif
```

The action uses the runner's Node.js (no third-party actions inside), writes the Markdown report to the job summary, emits annotations for findings, and exposes the outputs `report-path`, `score` and `passed`. Inputs: `path`, `fail-on`, `min-score`, `format` (format of the file at `report-path`, default `json`), `sarif-file`, `config`.

To upload SARIF to GitHub code scanning, add a step with `github/codeql-action/upload-sarif` (pinned by SHA, `if: always()`, and `security-events: write` on that job), since the prodproof step fails the job when the gate fails.

## Usage

```text
prodproof [path] [options]

  --format <md|json|sarif>  output format (default: md)
  --out <file>              write the report to a file instead of stdout
  --fail-on <severity>      critical, high, medium, low, info, none (default: high)
  --min-score <0-100>       minimum score (default: 70)
  --config <file>           config file (default: <path>/.prodproof.json if present)
  --list-checks             list checks and exit (honours --format json)
  -v, --version             print the version
  -h, --help                print help
```

Exit codes: `0` gate passed, `1` gate failed, `2` usage, configuration or internal error.

```sh
prodproof .                                        # Markdown report on stdout
prodproof . --format json --out prodproof.json     # machine-readable report
prodproof . --format sarif --out prodproof.sarif   # GitHub code scanning
prodproof . --fail-on medium --min-score 85        # stricter gate
```

### Sample output

Produced by running prodproof on the deliberately broken example repository generated by `node scripts/make-bad-repo.js <dir>` (all values in it are fake; the scanned path is shortened and the "How to fix" and "Checks" sections are omitted):

```markdown
# prodproof report

**Gate: FAILED** | Score: **0/100** | fail-on: `high` | min-score: 70

- 14 active finding(s) at or above "high"
- score 0 is below the minimum of 70

Active findings: 32 (critical 6, high 8, medium 11, low 5, info 2); waived: 0.

Scanned `./bad-repo` (14 files) at 2026-12-17T01:13:07.492Z with prodproof 0.1.0.

## Findings (32)

| Severity | Check | Location | Finding |
| --- | --- | --- | --- |
| critical | SEC-002 | `.env:1` | Stripe live secret or restricted key [redacted, 32 chars]. |
| critical | SEC-002 | `keys/deploy.pem:1` | PEM private key block. |
| critical | SEC-002 | `src/config.js:1` | AWS access key ID [redacted, 20 chars]. |
| critical | SEC-002 | `src/config.js:2` | GitHub token (classic format) [redacted, 40 chars]. |
| critical | SEC-002 | `src/config.js:3` | GitHub fine-grained personal access token [redacted, 93 chars]. |
| critical | SEC-002 | `src/config.js:4` | Slack token [redacted, 55 chars]. |
| high | AGENT-001 | `.claude/settings.json:3` | High-entropy value assigned to "SERVICE_PASSWORD" [redacted, 20 chars] in agent configuration. |
| high | AGENT-001 | `.mcp.json:10` | High-entropy value assigned to "TRACKER_API_TOKEN" [redacted, 40 chars] in agent configuration. |
| high | CI-003 | `.github/workflows/deploy.yml:10` | Workflow triggered by pull_request_target checks out the pull request head. |
| high | SEC-002 | `.env:2` | High-entropy value assigned to "DB_PASSWORD" [redacted, 24 chars]. |
| high | SEC-002 | `src/config.js:5` | Stripe test secret or restricted key [redacted, 32 chars]. |
| high | SEC-002 | `src/config.js:6` | High-entropy value assigned to "api_key" [redacted, 32 chars]. |
| high | SEC-003 | `.env` | Environment file .env is committed (not ignored by .gitignore). |
| high | TEST-001 | (repository) | No test files, test directories or test script found. |
| medium | AGENT-002 | `.mcp.json:7` | MCP server "tracker" runs "npx tracker-mcp-server" without an exact version. |
| medium | CI-001 | `.github/workflows/deploy.yml` | CI configuration found (1 file(s)) but no step that runs the tests was detected. |
| medium | CI-002 | `.github/workflows/deploy.yml:11` | "someorg/deploy-action@v1" is pinned to a mutable ref ("v1"), not a full commit SHA. |
| medium | CI-004 | `.github/workflows/deploy.yml` | .github/workflows/deploy.yml has no top-level permissions block. |
| medium | DEP-001 | `package.json` | package.json declares dependencies but no npm/pnpm/yarn/bun lockfile was found. |
| medium | DEP-001 | `requirements.txt:1` | requirements.txt has 2 requirement(s) not pinned with == (line 1, 2). |
| medium | DOC-001 | `README.md` | README.md does not document installation or usage (no matching heading or command found). |
| medium | DOC-002 | (repository) | No LICENSE file at the repository root. |
| medium | OPS-002 | (repository) | No rollback or runbook documentation found (no runbook file and no heading mentioning rollback). |
| medium | OPS-003 | (repository) | A database is used (database dependency pg) but no documentation mentions both backup and restore. |
| medium | SEC-004 | `.gitignore` | .gitignore does not ignore .env files. |
| low | AGENT-003 | `CLAUDE.md` | CLAUDE.md is 44 KB (limit 40 KB); it is loaded into every agent session. |
| low | CI-002 | `.github/workflows/deploy.yml:8` | "actions/checkout@v4" is pinned to a mutable ref ("v4"), not a full commit SHA. |
| low | DEP-002 | (repository) | No Dependabot or Renovate configuration found. |
| low | DOC-003 | (repository) | No CHANGELOG found at the repository root or in docs/. |
| low | SEC-001 | (repository) | No SECURITY.md found at the root, in .github/ or in docs/. |
| info | OPS-001 | (repository) | Looks like a service (container file Dockerfile) but no health endpoint, HEALTHCHECK or probe was found. |
| info | OPS-004 | (repository) | No error tracking or observability dependency detected. |
```

## Checks

Full rationale, detection logic and fixes: [docs/checks.md](docs/checks.md) (generated from the code, also shipped in the skill as `references/checks.md`). `prodproof --list-checks` prints the same list.

| ID | Default severity | Check |
| --- | --- | --- |
| DOC-001 | high | README with installation and usage |
| DOC-002 | medium | LICENSE file present (SPDX reported when recognised) |
| DOC-003 | low | CHANGELOG present |
| SEC-001 | low | SECURITY.md (vulnerability disclosure policy) |
| SEC-002 | critical | No committed secrets (values masked) |
| SEC-003 | high | No committed .env files |
| SEC-004 | medium | .gitignore covers .env |
| AGENT-001 | critical | No literal secrets in MCP / agent configuration |
| AGENT-002 | medium | MCP servers pinned to an exact version |
| AGENT-003 | low | Agent instruction file (AGENTS.md / CLAUDE.md) present and concise |
| TEST-001 | high | Automated tests present |
| CI-001 | high | CI runs the tests |
| CI-002 | medium | GitHub Actions pinned to a full commit SHA |
| CI-003 | high | No pull_request_target with checkout of the PR head |
| CI-004 | medium | Workflows declare top-level permissions |
| DEP-001 | medium | Lockfile present for each dependency manifest |
| DEP-002 | low | Automated dependency updates (Dependabot or Renovate) |
| OPS-001 | info | Health endpoint or container HEALTHCHECK |
| OPS-002 | medium | Rollback / runbook documentation |
| OPS-003 | medium | Backup and restore documentation (when a database is used) |
| OPS-004 | info | Error tracking or observability dependency |
| CFG-001 | medium | Waivers have a reason and a valid expiry |

Some checks report a lower severity in specific cases (for example CI-002 is `low` for first-party `actions/*`, OPS-002 is `low` for repositories that do not look like a service). Checks that do not apply (no workflows, no database, not a service) are reported as `n/a` and do not affect the score.

## Configuration

Optional `.prodproof.json` at the root of the scanned repository (or `--config <file>`). Unknown keys, wrong types, unknown check IDs and malformed dates are rejected with exit code 2.

```json
{
  "failOn": "high",
  "minScore": 70,
  "disabledChecks": ["OPS-004"],
  "ignore": ["tests/fixtures/"],
  "maxFiles": 20000,
  "waivers": [
    {
      "id": "SEC-003",
      "path": "examples/.env.demo",
      "reason": "Demo values only, no real credentials; reviewed by the maintainers",
      "expires": "2027-03-31"
    }
  ]
}
```

| Key | Default | Meaning |
| --- | --- | --- |
| `failOn` | `high` | The gate fails on any active finding at or above this severity (`critical`, `high`, `medium`, `low`, `info`, `none`). |
| `minScore` | `70` | The gate fails when the score is below this value (0 to 100). |
| `disabledChecks` | `[]` | Check IDs not to run. Disabled checks are listed as `DISABLED` in every report. CFG-001 cannot be disabled. |
| `ignore` | `[]` | Extra gitignore-style patterns excluded from the scan (on top of `.gitignore` files and the built-in skip list). |
| `maxFiles` | `20000` | File cap; the report flags a partial scan when it is reached. |
| `waivers` | `[]` | Accepted risks: `id` (required), `path` (optional file, directory or glob), `reason`, `expires` (`YYYY-MM-DD`, inclusive, UTC). |

A waiver applies to the findings of its check (restricted to `path` when given). Waived findings stay in the report, marked as waived with their reason, and are excluded from the score and the gate. A waiver with an empty or missing reason, no expiry or a past expiry is not applied and is reported as a CFG-001 finding (medium). This repository's own `.prodproof.json` ignores `tests/fixtures/`, because the passing fixture deliberately contains a Dockerfile, migrations and other files that do not describe prodproof itself.

## Scoring

```text
score = max(0, 100 - sum over checks of weight(highest active severity of that check))
weights: critical 30, high 15, medium 7, low 3, info 0
gate passes when: no active finding >= failOn  AND  score >= minScore
```

Each check counts once, so forty unpinned actions cost the same as one; the findings list still shows all forty. Waived findings and checks that are disabled or not applicable do not count. The formula is fixed in `src/scoring.js` and covered by tests.

## Limits

prodproof is a set of documented heuristics, not proof of production readiness.

- **Not git-aware.** It scans the working tree and approximates "committed" by honouring `.gitignore` files. It does not read git history, so a secret that was committed and later deleted is not found. Use a history scanner (for example gitleaks or trufflehog) for that.
- **Pattern-based secret detection.** Only the listed providers plus a generic high-entropy rule; false negatives and occasional false positives are expected. Files over 1 MB, binary files and lockfiles are not scanned.
- **Text-level YAML and TOML reading.** Workflows and manifests are read line by line, not with full parsers, so unusual formatting can be missed.
- **Documentation checks look for presence, not quality.** A heading that mentions rollback satisfies OPS-002; whether the procedure works is for humans to verify (for example with a rollback drill).
- **Service and database detection are heuristics** based on files and dependency names; OPS-001/003/004 can be skipped or applied when they should not be. Use `disabledChecks` or waivers, which stay visible in the report.
- **GitHub Actions and SARIF**: the composite action and the SARIF upload path have been tested locally against the documented formats, not yet on GitHub.

## Roadmap

Ideas under consideration, not commitments:

- Optional git-aware mode (scan tracked files only, flag secrets in recent history).
- More agent configuration surfaces (for example Codex and Gemini CLI configs, skill folders shipped in the repository).
- Container checks (non-root user, pinned base image digests).
- Per-check severity overrides in the configuration.
- JSON Schema for `.prodproof.json` and for the JSON report.

## Development

```sh
npm ci
npm test            # node:test suites (unit and end-to-end)
npm run typecheck   # tsc --checkJs on src/, bin/ and scripts/
npm run docs        # regenerate docs/checks.md and the skill reference
npm run self-check  # run prodproof on this repository
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for adding a check and for the release and rollback procedure, and [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## License

License: to be chosen by the owner before the first public release (MIT or Apache-2.0 proposed). Until then, no license is granted.
