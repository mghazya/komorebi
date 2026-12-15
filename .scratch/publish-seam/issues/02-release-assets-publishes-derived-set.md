# 02: Release Assets publishes the derived publish set

**What to build:** A maintainer can produce a deployable copy of the site that contains exactly what the app needs and nothing else. The Release Assets module derives the **publish set** from the browser module graph it already walks to build the importmap (starting at the app entry module), plus a fixed list of deploy files: the entry HTML, the stylesheet, the service worker, the web manifest, the favicon, the icons folder and the runtime data folder. Adding a new imported browser module ships it with no list to edit. Repo-only material (specs and issues, tests, scripts, docs, authoring data, the dev server, root markdown files) is excluded because it isn't in the set, not because a deny-list names it. See the spec: `.scratch/publish-seam/spec.md` (Implementation Decisions → "The Release Assets module owns the publish set").

**Blocked by:** 01 (Package manifest pins the repo commands)

**Status:** resolved

- [x] The Release Assets module exposes `publish(rootDir, outDir)`, which copies the publish set into `outDir` preserving relative paths.
- [x] The Release Assets module exposes `isPublished(rootDir, relativePath)`, which answers from the same derivation `publish` uses.
- [x] A `publish <outDir>` CLI command exists alongside `stamp` and `verify`, and an `npm run publish` script invokes it.
- [x] `publish` fails with an error naming the module when a module reachable from the entry module is missing on disk.
- [x] `stamp` and `verify` behaviour and interfaces are unchanged.
- [x] `verify` passes when pointed at a fresh `publish` output of the real repo.
- [x] The service worker is published at the output root (its scope is the site root).
- [x] Fixture-repo tests, in the same style as the existing release-assets tests, cover:
  - [x] transitive and subfolder modules are included;
  - [x] fixed-list files and nested runtime data (e.g. radical images) are included;
  - [x] tests, scripts, specs and issues, docs, authoring data, the dev server and root markdown files are excluded even when they sit beside published files;
  - [x] a newly imported module appears with no other change;
  - [x] a missing imported module makes `publish` fail;
  - [x] `verify` passes on the output of a correctly stamped fixture, and fails when the output is missing an importmap target;
  - [x] `isPublished` agrees with `publish` for published, excluded and non-existent paths.
- [x] `npm test` passes.

## Comments

- Resolved on integration branch `feat/publish-seam` (commit `9e68dbe`, merged at `4bbd1a1`; CLI arg parsing refined in `6aff89b`). All 16/16 tests in `tests/release-assets.test.mjs` pass and `npm run publish` + `npm run verify -- --root <tmpOut>` passes against the real repo.
