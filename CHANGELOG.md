# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). Check IDs are stable: a check may change severity or detection in a minor release (noted here), but an ID is never reused for a different check.

## [0.1.0] - Unreleased

### Added

- Scan engine with zero runtime dependencies (Node.js >= 20): gitignore-aware file walk, 1 MB per-file content limit, binary skip, configurable file cap (default 20,000).
- 22 checks with stable IDs: DOC-001..003, SEC-001..004, AGENT-001..003, TEST-001, CI-001..004, DEP-001..002, OPS-001..004, CFG-001. Reference in `docs/checks.md`.
- Secret detection (AWS, GitHub classic and fine-grained, Stripe live/test, Slack, PEM private keys, generic high-entropy assignments) with values masked in every output.
- MCP / agent configuration checks: literal secrets in env and headers, unpinned `npx -y` / `uvx` / `bunx` / `pnpm dlx` servers, AGENTS.md / CLAUDE.md presence and size.
- `.prodproof.json`: `failOn`, `minScore`, `disabledChecks`, `ignore`, `maxFiles` and `waivers` (reason and expiry required; invalid waivers reported as CFG-001).
- Deterministic score (each check counts once at its highest active severity) and pass/fail gate; exit codes 0 / 1 / 2.
- Output formats: Markdown, JSON (`schemaVersion` 1.0) and SARIF 2.1.0.
- Composite GitHub Action (`action.yml`) with job summary, annotations, SARIF file and `report-path` / `score` / `passed` outputs.
- Agent skill (`skills/prodproof/SKILL.md`) with the check reference.
