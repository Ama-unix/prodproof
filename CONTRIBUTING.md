# Contributing

Thanks for considering a contribution. prodproof is small on purpose: plain ESM JavaScript, no runtime dependencies, deterministic checks.

## Setup

```sh
npm ci
npm test
npm run typecheck
npm run self-check
```

Node.js 20 or later. The only dev dependency is `typescript`, used for `tsc --checkJs`; Node types come from the small shim in `types/node-shim.d.ts` (extend it when you use a new Node API).

## Principles for checks

- **Deterministic and offline.** A check reads repository files only. No network, no language model, no clock (except waiver expiry), no randomness.
- **Evidence.** Every finding names a file (and a line when it can), or states clearly that it is about the repository as a whole.
- **Explainable.** Each check documents why it matters, how it detects issues and how to fix them, in plain language.
- **Never print secrets.** Use `mask()` from `src/secrets.js` for any value that could be a credential.
- **Stable IDs.** IDs are never renamed or reused. Changing severity or detection is allowed with a CHANGELOG entry.

## Adding a check

1. Pick the category file in `src/checks/` (or add one) and define the check object: `id`, `title`, `category`, `severity`, optional `severityNote`, `rationale`, `fix`, `detection`, `run(ctx)`.
2. Register it in `src/checks/index.js`.
3. Add unit tests (one failing and one passing repository at least) in the matching `tests/checks-*.test.js`. Build any secret-looking test value at runtime from fragments (see `tests/helpers/bad-repo.js`): never commit a literal token, even a fake one.
4. If the good fixture (`tests/fixtures/good-repo`) should pass the new check, update it; if the generated bad repository should fail it, update `tests/helpers/bad-repo.js`.
5. Run `npm run docs` to regenerate `docs/checks.md` and `skills/prodproof/references/checks.md` (a test fails if they are stale).
6. Add a CHANGELOG entry under the unreleased version.

## Pull requests

- Keep changes focused; one check or fix per pull request is easiest to review.
- `npm test`, `npm run typecheck` and `npm run self-check` must pass.
- Use clear commit messages in English (for example `feat(checks): add CI-005 ...`, `fix(sec-002): ...`).

## Releasing

Publishing is decided by the owner; the package stays `"private": true` until then.

1. Update `version` in `package.json` and `src/version.js`, move the CHANGELOG entries under the new version with the date.
2. Run the full checks on Node 20, 22 and 24 (CI does this on Ubuntu and Windows).
3. Tag the release commit (`vX.Y.Z`) and create the GitHub release from the CHANGELOG entry. Users of the Action should pin the release commit SHA.
4. Publish to npm from a clean checkout of the tag.

## Rollback

If a release is broken (false positives that fail healthy pipelines, a crash, a wrong exit code):

1. **Stop the spread.** Mark the npm version deprecated with a message pointing to the last good version: `npm deprecate prodproof@X.Y.Z "broken, use X.Y.W"`. Do not unpublish; pinned users would break.
2. **Restore the last good version for users.** Move the npm `latest` dist-tag back: `npm dist-tag add prodproof@X.Y.W latest`. Action users pinned by SHA are unaffected; those following a moving major tag (if one is ever offered) get it moved back to the last good commit.
3. **Fix forward.** Revert the faulty commit on `main`, add a regression test, and release a patch version.
4. **Verify recovery.** Run `npx prodproof@latest --version` and the self-check, and confirm a known-good repository passes again.
5. Record what happened in the CHANGELOG entry of the patch release.
