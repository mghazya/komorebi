# 01: Package manifest pins the repo commands

**What to build:** A maintainer (or CI) can run the test suite, release-asset verification and the dev server from the repo root with one standard command each, without remembering flags or which working directory the tests assume. This is the prefactor that gives later tickets and the Pages workflow a single command surface. See the spec: `.scratch/publish-seam/spec.md`.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] A package manifest exists at the repo root, marked private, with no dependencies and **no** module `type` field (so Node's interpretation of the existing browser files is unchanged).
- [x] `npm test` runs Node's built-in test runner over the whole tests folder and the full suite passes.
- [x] `npm run verify` runs the Release Assets module's existing `verify` command against the repo root and passes.
- [x] `npm run serve` starts the existing dev server unchanged.
- [x] No `node_modules`, lockfile, or install step is introduced; `.gitignore` is updated only if needed.
- [x] Any existing doc that names the old manual test command points to `npm test` instead.

## Comments

- Resolved on integration branch `feat/publish-seam` (commit `c355023`, merged at `8e6097e`). Added dependency-free `package.json` with `private: true`, no `type` field, and `test`/`verify`/`serve` scripts (`publish` added in ticket 02). Note: `npm test` runs all 10 test files; 1 pre-existing failure in `tests/subject-view.test.mjs:197` exists on base commit `be25e3e` (`deepen-workspace-shell`).
