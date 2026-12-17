# AGENTS.md

Guidance for coding agents working on prodproof.

## Commands
- `npm test` runs every unit and end-to-end test (node:test).
- `npx tsc --noEmit -p .` type-checks the JSDoc-typed JavaScript.
- `npm run docs` regenerates `docs/checks.md` from the check definitions; a test fails if it is stale.
- `node bin/prodproof.js .` scans this repository; it must keep passing its own gate.

## Rules
- Zero runtime dependencies. Do not add one without an issue that justifies it.
- Every check needs a stable ID, a severity, rationale and fix text, and tests on fixtures that pass and fail.
- Never print a secret value in any output format; fake secrets in tests are assembled at runtime from fragments.
- Do not weaken a check or its test to make a build pass. Waivers need a reason and an expiry.
- Third-party GitHub Actions are pinned to a full commit SHA with the tag as a comment.
