# prodproof checks

<!-- Generated from src/checks by `npm run docs`. Do not edit by hand. -->

Every check is deterministic: it reads files, never calls a network service or a language model, and cites the file (and line when relevant) behind each finding. Check IDs are stable and never reused.

Severities: `critical`, `high`, `medium`, `low`, `info`. The gate fails on any active finding at or above `failOn` (default `high`) or when the score is below `minScore` (default 70).

| ID | Category | Severity | Title |
| --- | --- | --- | --- |
| [DOC-001](#doc-001) | docs | high | README with installation and usage |
| [DOC-002](#doc-002) | docs | medium | LICENSE file present |
| [DOC-003](#doc-003) | docs | low | CHANGELOG present |
| [SEC-001](#sec-001) | security | low | SECURITY.md (vulnerability disclosure policy) |
| [SEC-002](#sec-002) | security | critical | No committed secrets |
| [SEC-003](#sec-003) | security | high | No committed .env files |
| [SEC-004](#sec-004) | security | medium | .gitignore covers .env |
| [AGENT-001](#agent-001) | agent | critical | No literal secrets in MCP / agent configuration |
| [AGENT-002](#agent-002) | agent | medium | MCP servers pinned to an exact version |
| [AGENT-003](#agent-003) | agent | low | Agent instruction file (AGENTS.md / CLAUDE.md) present and concise |
| [TEST-001](#test-001) | tests | high | Automated tests present |
| [CI-001](#ci-001) | ci | high | CI runs the tests |
| [CI-002](#ci-002) | ci | medium | GitHub Actions pinned to a full commit SHA |
| [CI-003](#ci-003) | ci | high | No pull_request_target with checkout of the PR head |
| [CI-004](#ci-004) | ci | medium | Workflows declare top-level permissions |
| [DEP-001](#dep-001) | dependencies | medium | Lockfile present for each dependency manifest |
| [DEP-002](#dep-002) | dependencies | low | Automated dependency updates (Dependabot or Renovate) |
| [OPS-001](#ops-001) | operability | info | Health endpoint or container HEALTHCHECK |
| [OPS-002](#ops-002) | operability | medium | Rollback / runbook documentation |
| [OPS-003](#ops-003) | operability | medium | Backup and restore documentation (when a database is used) |
| [OPS-004](#ops-004) | operability | info | Error tracking or observability dependency |
| [CFG-001](#cfg-001) | config | medium | Waivers have a reason and a valid expiry |

## DOC-001

**README with installation and usage**

- Category: docs
- Severity: high (high when no README exists; medium when the README lacks installation or usage instructions)

**Why it matters.** The README is the entry point for every human and agent that touches the repository. Without installation and usage instructions, each consumer reverse-engineers the code, and agents guess commands.

**How to fix.** Add a README.md at the repository root with an "Installation" section and a "Usage" section that contains at least one runnable example.

**Detection.** Looks for README, README.md, README.rst (and similar) at the root. Installation is satisfied by a heading such as Install/Setup/Getting started or by an install command (npm install, pip install, go install, cargo add, docker run, git clone...). Usage is satisfied by a heading such as Usage/Examples/Quick start/CLI.

## DOC-002

**LICENSE file present**

- Category: docs
- Severity: medium (medium when missing; info when present but the license text is not recognised)

**Why it matters.** Without a license file, nobody else has a legal right to use, modify or redistribute the code, and many organisations cannot adopt it. A recognisable license also lets tooling (GitHub, package registries, SBOMs) report it correctly.

**How to fix.** Add a LICENSE file at the repository root containing the full, unmodified text of the chosen license (or an SPDX-License-Identifier line).

**Detection.** Looks for LICENSE, LICENCE, COPYING or UNLICENSE (any extension) at the root and identifies MIT, Apache-2.0, BSD-2/3-Clause, ISC, MPL-2.0, GPL/LGPL/AGPL, Unlicense, BSL-1.0 and CC0-1.0 from their text or an SPDX-License-Identifier line.

## DOC-003

**CHANGELOG present**

- Category: docs
- Severity: low

**Why it matters.** A changelog tells operators what changed between versions, which is what they need when deciding to upgrade or when rolling back after an incident.

**How to fix.** Add a CHANGELOG.md at the root (for example in the "Keep a Changelog" format) and update it with every release.

**Detection.** Looks for CHANGELOG, CHANGES, HISTORY, NEWS or RELEASES (any extension) at the root or in docs/.

## SEC-001

**SECURITY.md (vulnerability disclosure policy)**

- Category: security
- Severity: low

**Why it matters.** A security policy tells researchers how to report a vulnerability privately. Without one, reports arrive as public issues, or not at all.

**How to fix.** Add SECURITY.md (root, .github/ or docs/) describing supported versions and a private reporting channel, for example GitHub private vulnerability reporting.

**Detection.** Looks for SECURITY.md (or .rst/.txt) at the root, in .github/ or in docs/ (case-insensitive).

## SEC-002

**No committed secrets**

- Category: security
- Severity: critical (critical for provider credentials and private keys; high for Stripe test keys, Slack webhooks and generic high-entropy assignments)

**Why it matters.** A secret committed to a repository must be treated as leaked: it stays in git history, in forks and in clones, and automated scanners harvest public repositories within minutes. Agents also copy secrets they find in context into new files.

**How to fix.** Revoke and rotate the credential first, then remove it from the code (read it from the environment or a secret manager) and purge it from git history if the repository was ever shared. prodproof never prints the value: open the file at the reported line.

**Detection.** Scans every text file under 1 MB (lockfiles and agent configs excluded; agent configs are covered by AGENT-001) for AWS access key IDs, GitHub classic and fine-grained tokens, Stripe live/test secret and restricted keys, Slack tokens and webhooks, PEM private key blocks with key material, and generic assignments (api_key, secret, token, password...) whose quoted value is 16+ characters, mixes letters and digits, has Shannon entropy >= 3.5 bits/char and does not look like a placeholder. Values are masked in every output.

## SEC-003

**No committed .env files**

- Category: security
- Severity: high

**Why it matters.** .env files hold the real configuration of an environment and usually contain credentials. Committing one shares those values with everyone who can read the repository, now and in history.

**How to fix.** Delete the file from the repository (git rm --cached), rotate any credential it contained, add .env to .gitignore, and commit a .env.example with placeholder values instead.

**Detection.** Reports files named .env, .env.<anything> or <name>.env that are present and not ignored by .gitignore. Templates ending in .example, .sample, .template, .tpl, .dist or .schema are allowed.

## SEC-004

**.gitignore covers .env**

- Category: security
- Severity: medium

**Why it matters.** Ignoring .env up front prevents the most common way secrets get committed: a developer or an agent running git add -A in a working copy that contains local credentials.

**How to fix.** Add ".env" and ".env.*" to the root .gitignore, plus "!.env.example" if you ship a template.

**Detection.** Parses the root .gitignore (gitignore pattern subset) and checks that a file named .env at the root would be ignored.

## AGENT-001

**No literal secrets in MCP / agent configuration**

- Category: agent
- Severity: critical (critical for recognised credentials; high for literal values of sensitive-looking env vars or headers)

**Why it matters.** MCP and agent config files (.mcp.json, .cursor/mcp.json, .vscode/mcp.json, .claude/settings*.json, claude_desktop_config.json) are shared through the repository and loaded by every collaborator's agent. A token pasted into an env block or header is a committed secret, and the agent can echo it into logs, prompts and new files.

**How to fix.** Rotate the credential, then replace the literal with an environment reference such as "${API_TOKEN}" (Claude Code, Cursor) or an input variable ("${input:api-token}" in VS Code), and keep the real value in the user environment or a secret manager.

**Detection.** Runs the SEC-002 detectors over every agent config file, then parses it (JSONC tolerated) and reports string values in any env or headers object whose key looks sensitive (token, key, secret, password, auth, PAT...) and whose value is a literal of 8+ characters rather than a ${VAR}/{env:VAR}/%VAR% reference or a placeholder. Values are masked.

## AGENT-002

**MCP servers pinned to an exact version**

- Category: agent
- Severity: medium

**Why it matters.** A server launched with "npx -y some-package" (or uvx/bunx/pnpm dlx) downloads and executes whatever version the registry serves at that moment, with the agent's permissions and the user's credentials. A compromised or hijacked release runs on every collaborator's machine at their next session.

**How to fix.** Pin an exact version in the launch arguments, for example "npx -y @scope/server@1.4.2" or "uvx package==1.4.2", and update it deliberately (Dependabot/Renovate cannot see these pins, so review them on a schedule).

**Detection.** Parses mcpServers / servers entries in agent config files. When the command is npx, bunx, pnpx, pnpm dlx, yarn dlx, bun x, uvx or uv tool run (also behind "cmd /c"), the first package argument (or --package/--from value) must carry an exact version (name@1.2.3 or name==1.2.3). Local paths and URLs are ignored.

## AGENT-003

**Agent instruction file (AGENTS.md / CLAUDE.md) present and concise**

- Category: agent
- Severity: low (info when no instruction file exists; low when one exceeds 40 KB)

**Why it matters.** AGENTS.md / CLAUDE.md tell coding agents how to build, test and respect the project's rules, so their changes match the project instead of guessing. These files are loaded into every session: past roughly 40 KB they crowd out the actual task and instructions get ignored.

**How to fix.** Add a short AGENTS.md (or CLAUDE.md) with build, test and lint commands, conventions and no-go areas. If it is over 40 KB, move reference material into linked docs and keep the file to rules and commands.

**Detection.** Looks for AGENTS.md or CLAUDE.md at the root (or .claude/CLAUDE.md) and measures every AGENTS.md, CLAUDE.md and CLAUDE.local.md in the repository.

## TEST-001

**Automated tests present**

- Category: tests
- Severity: high

**Why it matters.** Tests are the only scalable evidence that code does what it claims, and they are what lets a reviewer (or an agent) change it safely later. Agent-written code without tests ships unverified behaviour.

**How to fix.** Add automated tests for the critical paths (for example under tests/ with the language's standard runner) and a "test" command (npm test, pytest, go test, cargo test...) that runs them.

**Detection.** Passes when a file lives under a test, tests, __tests__, spec, specs, e2e or testing directory, or matches a common test file name (*.test.*, *.spec.*, *_test.go, test_*.py, *_spec.rb, *Test.java...), or when a package.json defines a "test" script other than the npm placeholder.

## CI-001

**CI runs the tests**

- Category: ci
- Severity: high (high when no CI configuration exists; medium when CI exists but no test command was found in it)

**Why it matters.** Tests that only run on a developer's machine do not protect the main branch. CI makes the test suite a gate every change must pass, including changes proposed by agents.

**How to fix.** Add a CI workflow (for example .github/workflows/ci.yml) that installs dependencies and runs the test command on every push and pull request.

**Detection.** Looks for GitHub Actions workflows (.github/workflows/*.yml) and other CI configs (GitLab, CircleCI, Azure Pipelines, Jenkins, Bitbucket, Travis, Buildkite, Drone, Woodpecker), then searches them for a test command (npm/pnpm/yarn/bun test, node --test, pytest, tox, go test, cargo test, mvn/gradle test, dotnet test, make test...).

## CI-002

**GitHub Actions pinned to a full commit SHA**

- Category: ci
- Severity: medium (medium for third-party actions; low for first-party actions (actions/*, github/*))

**Why it matters.** Tags and branches are mutable: whoever controls the action repository can move "v1" to new code, which then runs in your workflows with your tokens and secrets (as in the tj-actions/changed-files compromise of March 2025). A 40-character commit SHA is immutable.

**How to fix.** Pin each action to the full commit SHA of the release you reviewed and keep the tag as a comment, e.g. "uses: owner/action@<40-char-sha> # v1.2.3". Let Dependabot or Renovate propose SHA updates.

**Detection.** Reads every "uses:" line in .github/workflows/*.yml, action.yml and .github/actions/**/action.yml. Local actions (./...) and docker:// references are skipped; any other reference whose ref is not a 40-character hexadecimal SHA is reported.

## CI-003

**No pull_request_target with checkout of the PR head**

- Category: ci
- Severity: high

**Why it matters.** pull_request_target runs with the base repository's secrets and a write-capable token. Checking out the pull request head in that context lets anyone who opens a PR run their code with those privileges ("pwn request").

**How to fix.** Use the pull_request trigger for anything that builds or runs PR code. If pull_request_target is required (labelling, commenting), never check out or execute the PR head; pass data to a separate unprivileged workflow instead.

**Detection.** In workflows that mention the pull_request_target trigger, reports lines where a ref:, repository:, git checkout/fetch or gh pr checkout uses github.event.pull_request.head.sha/ref/repo.full_name, github.head_ref or refs/pull/.

## CI-004

**Workflows declare top-level permissions**

- Category: ci
- Severity: medium

**Why it matters.** Without a permissions block, the GITHUB_TOKEN gets the repository or organisation default, which is read-write on older repositories. A compromised step or action then has write access to code, releases and packages.

**How to fix.** Add a top-level "permissions:" block with the minimum needed (usually "contents: read") and grant extra scopes per job only where required.

**Detection.** Reports each .github/workflows/*.yml file that has no "permissions:" key at column 0.

## DEP-001

**Lockfile present for each dependency manifest**

- Category: dependencies
- Severity: medium

**Why it matters.** Without a lockfile, every install resolves version ranges again, so CI, production and each developer can run different code, and a malicious release that matches the range is picked up silently. A committed lockfile makes builds reproducible and reviewable.

**How to fix.** Generate and commit the lockfile for the ecosystem (npm install, pnpm install, yarn, bun install, uv lock, poetry lock, go mod tidy, cargo generate-lockfile, bundle lock, composer update) and install from it in CI (npm ci, uv sync --frozen, ...). Pin every line of requirements*.txt with ==.

**Detection.** package.json with dependencies needs package-lock.json, npm-shrinkwrap.json, pnpm-lock.yaml, yarn.lock, bun.lock or bun.lockb in its directory or an ancestor (workspaces). pyproject.toml with dependencies needs uv.lock, poetry.lock, pdm.lock, Pipfile.lock, pylock.toml or a requirements*.txt next to it; Pipfile needs Pipfile.lock; every requirements*.txt line must be pinned with ==. go.mod with requires needs go.sum; Cargo.toml needs Cargo.lock (directory or ancestor); Gemfile needs Gemfile.lock; composer.json with packages needs composer.lock.

## DEP-002

**Automated dependency updates (Dependabot or Renovate)**

- Category: dependencies
- Severity: low

**Why it matters.** Pinned dependencies and actions are only safe if someone updates them. An update bot turns security fixes into reviewable pull requests instead of relying on someone remembering to check.

**How to fix.** Add .github/dependabot.yml (or a Renovate config) covering each package ecosystem and "github-actions".

**Detection.** Looks for .github/dependabot.yml, renovate.json(5), .renovaterc(.json), .github/renovate.json(5) or a "renovate" key in the root package.json. Not applicable when the repository has no dependency manifest and no workflow.

## OPS-001

**Health endpoint or container HEALTHCHECK**

- Category: operability
- Severity: info

**Why it matters.** Load balancers, orchestrators and uptime monitors need a cheap way to ask "is this instance able to serve?". Without it, a hung process keeps receiving traffic and deploys cannot be verified automatically.

**How to fix.** Expose a lightweight /healthz (liveness) and, if useful, /readyz (dependencies reachable) endpoint, and declare it as a Docker HEALTHCHECK or Kubernetes probe.

**Detection.** Heuristic, only for repositories that look like a service (container or compose file, deployment file such as Procfile/fly.toml, or a server framework dependency). Passes on a Dockerfile HEALTHCHECK, a compose healthcheck, a Kubernetes liveness/readiness/startup probe, or a string route like "/health", "/healthz", "/livez" or "/readyz" in source code (first 5000 code files).

## OPS-002

**Rollback / runbook documentation**

- Category: operability
- Severity: medium (medium for repositories that look like a service; low otherwise (for libraries and tools, "rollback" means reverting a bad release))

**Why it matters.** Every deploy or release eventually goes wrong. Teams that wrote down how to roll back (and how to know it worked) recover in minutes; teams that did not improvise under pressure. Agents shipping code make this more frequent, not less.

**How to fix.** Add a runbook (for example docs/RUNBOOK.md, or a "Rollback" section in README/CONTRIBUTING) that states how to revert to the previous version, who can do it, and how to verify recovery.

**Detection.** Passes when a documentation file is named like runbook, rollback, playbook, operations, releasing or deploy(ment), or when any Markdown heading mentions rollback, rolling back, runbook or reverting a release/deploy. It does not judge the quality of the content.

## OPS-003

**Backup and restore documentation (when a database is used)**

- Category: operability
- Severity: medium

**Why it matters.** A backup that has never been restored is a hope, not a backup. When the project owns a database, the restore procedure is what turns a data-loss incident into an inconvenience, and it must be written before it is needed.

**How to fix.** Document where backups are taken, how often, how long they are kept, and the exact restore steps; schedule a periodic restore test and record the result.

**Detection.** Only when a database is detected (database client/ORM dependency, Prisma/Alembic/Knex/Drizzle config, a migrations directory, or a database image in a compose file). Passes when one documentation file mentions both "backup" and "restore".

## OPS-004

**Error tracking or observability dependency**

- Category: operability
- Severity: info

**Why it matters.** If production errors are only visible in a container log nobody reads, users find the bugs first. An error tracker or tracing/metrics library makes failures visible and attributable to a release.

**How to fix.** Add an error tracking or observability SDK (for example Sentry, OpenTelemetry, Datadog, New Relic, Honeybadger, Rollbar, Prometheus client) and initialise it at startup with the release version.

**Detection.** Heuristic, only for repositories that look like a service (see OPS-001). Passes when a dependency matches a known error-tracking or observability package (@sentry/*, sentry-sdk, @opentelemetry/*, dd-trace, newrelic, prom-client, prometheus_client, ...).

## CFG-001

**Waivers have a reason and a valid expiry**

- Category: config
- Severity: medium

**Why it matters.** A waiver is a recorded decision to accept a risk for a limited time. Without a reason nobody can review the decision; without an expiry it becomes a permanent blind spot. Invalid waivers are not applied, and are reported so they cannot silently hide findings.

**How to fix.** Give every waiver in .prodproof.json a "reason" (why the risk is accepted, by whom) and an "expires" date (YYYY-MM-DD). When a waiver expires, fix the finding or renew the waiver with a fresh justification.

**Detection.** Reports each waiver in the configuration that has an empty or missing reason, no expiry date, or an expiry date before the scan date (UTC). This check cannot be disabled or waived.
