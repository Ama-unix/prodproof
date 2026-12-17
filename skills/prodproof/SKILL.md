---
name: prodproof
description: Runs prodproof, a deterministic production-readiness gate, on a repository and turns its evidence-based findings into fixes. It reports committed secrets (masked), literal secrets and unpinned servers in MCP/agent configs, missing tests or CI, mutable GitHub Action refs, risky pull_request_target workflows, missing lockfiles, and missing rollback or backup docs, with a score and a pass/fail gate. Use before declaring a coding task done, before opening or merging a pull request, when asked whether a repository is ready for production or ready to ship, and after changing CI workflows, dependencies, MCP or agent configuration, or secrets handling.
---

# prodproof: production-readiness gate

prodproof scans a repository folder and reports findings that each cite a file (and a line when relevant). It never calls a network service or a language model, so the same repository gives the same result. Your job with this skill: run it, fix what it finds, and re-run until the gate passes, without weakening the gate.

## When to run it

- Before you tell the user a task is done, or before you open a pull request.
- When the user asks "is this ready to ship / production-ready?".
- After you touch `.github/workflows/`, dependency manifests or lockfiles, `.mcp.json` / `.cursor/mcp.json` / `.vscode/mcp.json` / `.claude/settings*.json`, `.env*` files or `.gitignore`.

## How to run it

From the repository root, use the first option that works:

1. A local checkout of prodproof: `node <path-to-prodproof>/bin/prodproof.js . --format md`
2. If the package is installed in the project: `npx prodproof . --format md`
3. Once the package is published to npm, pin the version: `npx prodproof@0.1.0 . --format md`

Useful options: `--format json` (machine-readable), `--format sarif --out prodproof.sarif` (GitHub code scanning), `--list-checks`.

Exit codes: `0` gate passed, `1` gate failed, `2` usage or configuration error (fix the command or `.prodproof.json`, do not ignore it).

## Workflow

1. Run prodproof and read the whole report: the gate line, the score, every finding and the "How to fix" section.
2. Fix findings from the highest severity down: `critical`, `high`, `medium`, then `low`. `info` findings are suggestions.
3. For each finding, open the cited file and line. The check reference in [references/checks.md](references/checks.md) explains why each check exists, how it detects issues and how to fix them.
4. Re-run prodproof after your changes and confirm the findings are gone. Repeat until the gate passes.
5. Report to the user: final score, gate result, what you fixed, and anything you could not fix (with the reason).

## Secrets (SEC-002, SEC-003, AGENT-001)

- prodproof masks secret values (`[redacted, N chars]`). Never print, copy, log or echo the value yourself, and never paste it into a commit message, issue or chat.
- Removing the line is not enough: tell the user the credential must be revoked and rotated, because it may already be in git history and clones. Rotation is a human action; do not claim it was done.
- Replace literals with environment references: `process.env.X` / `os.environ["X"]` in code, `"${API_TOKEN}"` in `.mcp.json` env blocks, and keep real values out of the repository. Add `.env` and `.env.*` to `.gitignore` and commit a `.env.example` with placeholders.

## Waivers: only for accepted, time-boxed risk

Some findings are deliberate (for example a fixture `.env` with fake values). Record them in `.prodproof.json`:

```json
{
  "waivers": [
    { "id": "SEC-003", "path": "tests/fixtures/.env", "reason": "Fake values used by the test suite; reviewed by <name>", "expires": "2027-03-31" }
  ]
}
```

A waiver needs a real reason and an expiry date (YYYY-MM-DD). Without them it is ignored and reported as CFG-001. Only add a waiver when the user agrees the risk is acceptable, and say so in your report.

## Rules you must follow

- Never weaken the gate to make it pass: do not lower `failOn` or `minScore`, add checks to `disabledChecks`, add broad `ignore` patterns, or write waivers with vague reasons or far-off expiry dates, unless the user explicitly asks for that specific change.
- Never delete or rewrite tests, CI steps or documentation just to satisfy a check; fix the underlying gap.
- Do not report "production ready" while the gate fails. Quote the score and the remaining findings instead.
- prodproof checks are heuristics with documented limits. A passing gate is evidence, not proof: still run the project's own tests and review the change.
