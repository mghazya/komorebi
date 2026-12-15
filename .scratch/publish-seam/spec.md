Status: ready-for-agent

# Separate the Publish Root from the Repo Root

## Problem Statement

Komorebi is a no-build static app deployed by GitHub Pages in **legacy** mode straight from the root of `main`. The repo root therefore does three jobs at once: it is the publish root, the dev server root, and the working directory the tests assume. Because of that:

1. **Folder layout decides what ships.** Every file in the repo is served in production: specs and issues, tests, authoring and verification scripts, release notes, the dev server, and a 3,290-line content-authoring checklist that sits in the runtime data folder. The repo is public, so nothing secret leaks, but any decision about where a file lives is silently also a decision about the production payload. That coupling blocks every later folder restructuring (for example, grouping browser modules into a folder).
2. **Nothing gates a deploy.** Pushing to `main` publishes immediately. Neither the test suite nor the release-asset verification (importmap, cache tags, CSP hash) runs before learners receive the new version. Both only run when someone remembers to run them by hand.
3. **"Works locally, missing in prod" is invisible.** The dev server serves the entire repo root, so it cannot reveal a file that the app needs but that would not be part of a deliberately limited publish set.
4. **Runtime data and authoring data share a folder.** The data folder mixes Subject levels, Grammar Packs and radical images (fetched by the app) with the Grammar Pack coverage checklist (read only by authoring scripts).

## Solution

Introduce a **publish seam**: what ships is a set *derived* from the app's own module graph plus a short fixed list of deploy files, and is published by a GitHub Actions Pages workflow instead of the legacy branch deploy.

- The Release Assets module, which already walks the browser module graph from the app entry module to stamp and verify cache tags, gains the knowledge of the **publish set** and can copy it to an output directory. The importmap and the publish set therefore come from one graph: adding a new browser module ships it with no list to edit.
- A GitHub Actions workflow runs the tests and release-asset verification on every pull request, and on pushes to `main` (or manual dispatch) also publishes the derived set, verifies the *output* on its own, and deploys it to Pages. A failing test or verification blocks the deploy.
- The dev server becomes the second adapter at the publish seam: it serves only files in the publish set, so a missing file 404s locally exactly as it would in production, while edits still show up live.
- The data folder holds only what the app fetches at runtime; the Grammar Pack coverage checklist moves to a new authoring folder.
- A dependency-free package manifest pins how tests, verification, publishing and the dev server are run, and pins the working directory.
- An ADR records why Pages deploys a derived allow-list via Actions rather than the repo root.

Learners see no change in the app. Maintainers get a deploy gate, a dev server that matches production, and freedom to reorganise repo-only folders without affecting production.

## User Stories

1. As a learner, I want the deployed app to behave exactly as before the change, so that my **Study Sessions**, **Practice in Context**, and **Learner Profile** are unaffected.
2. As a learner, I want every browser module, stylesheet, Subject level, **Grammar Pack**, radical image, icon, manifest and service worker to load from the published site, so that no screen breaks after the cutover.
3. As a learner who has enabled **Review Reminders**, I want the service worker to keep its location and scope, so that push notifications and notification clicks keep working.
4. As a learner, I want only deliberately published files to be downloadable from the site, so that the production payload contains the app and nothing else.
5. As a maintainer, I want the set of published files to be derived from the app's module graph, so that adding a new browser module ships it without editing any list.
6. As a maintainer, I want the publish set and the importmap to come from the same graph walk, so that they can never disagree.
7. As a maintainer, I want a module that is imported but missing on disk to fail publishing, so that a broken graph never reaches Pages.
8. As a maintainer, I want specs and issues, tests, scripts, docs, release notes, the dev server, root markdown files and authoring data excluded from the publish set, so that repo-only folders can move freely.
9. As a maintainer, I want the fixed deploy files (entry HTML, stylesheet, service worker, web manifest, favicon, icons, runtime data) to be part of the publish set, so that non-module assets ship too.
10. As a maintainer, I want release-asset verification to run against the published output directory on its own, so that I know the artifact is self-consistent: every importmap entry, the entry script and the CSP hash resolve within what ships.
11. As a maintainer, I want release-asset verification to also run against the repo before publishing, so that stamping mistakes are caught at the source.
12. As a maintainer, I want the full test suite to run before any deploy, so that a red test blocks learners from receiving a regression.
13. As a maintainer opening a pull request, I want the check job (tests and verification) to run without deploying, so that I see problems before merging.
14. As a maintainer pushing to `main`, I want the site to deploy automatically after checks pass, so that releasing stays a single push.
15. As a maintainer, I want to dispatch the deploy manually, so that I can redeploy without a new commit (for example during cutover).
16. As a maintainer, I want deploys never to overlap, so that two pushes in quick succession cannot publish out of order.
17. As a maintainer, I want the dev server to serve only files in the publish set, so that "works locally, missing in prod" shows up as a local 404.
18. As a maintainer, I want the dev server to keep serving my edits live without a rebuild step, so that the no-build workflow is preserved.
19. As a maintainer, I want the dev server and the workflow to ask the same module whether a path is published, so that there is one place that decides what ships.
20. As a maintainer, I want a package manifest with scripts for testing, verifying, publishing and serving, so that every command runs from the repo root without me remembering flags or the working directory.
21. As a maintainer, I want the package manifest to declare no module type and no dependencies, so that how Node interprets existing browser files is unchanged and nothing needs installing.
22. As a maintainer, I want the workflow to pin the Node major version used locally, so that CI and my machine agree.
23. As a content author, I want the data folder to contain only what the app fetches at runtime, so that I can tell runtime content from authoring material at a glance.
24. As a content author, I want the Grammar Pack coverage checklist to live in an authoring folder, so that it stops shipping to learners.
25. As a content author, I want Grammar Pack validation and the checklist document generator to keep working after the move, so that the authoring pipeline is unbroken.
26. As a content author, I want the validator's parity error message to point at the checklist's new location, so that fixing drift is straightforward.
27. As the repository owner, I want the Pages source switched from the legacy branch deploy to the workflow only after the workflow is merged and only with my explicit confirmation, so that the live site never goes dark.
28. As the repository owner, I want a documented rollback (switch the Pages source back to legacy), so that a bad cutover can be reverted in one step.
29. As the repository owner, I want the live site checked with the existing production verification script after cutover, so that the new deploy is proven end to end.
30. As a maintainer, I want the Jekyll opt-out marker removed after cutover, so that no file remains that only mattered for the legacy deploy.
31. As a future architecture reviewer, I want an ADR explaining why Pages deploys a derived allow-list through Actions, so that I don't re-suggest deploying the repo root, the docs folder, or a hard-coded list.
32. As an agent picking up a later restructuring (moving browser modules into a folder, regrouping scripts), I want the publish set to be independent of repo-only folders, so that those moves cannot change production.

## Implementation Decisions

- **Mechanism.** GitHub Pages switches from legacy branch deploy to an Actions workflow that uploads a Pages artifact. Rejected alternatives: serving from the docs folder (the only subfolder legacy Pages accepts; it collides with the docs folder's meaning), publishing a dedicated app folder as-is (deferred until browser modules are actually moved into a folder), and a hard-coded file list in the workflow (a shallow list that drifts when modules are added).
- **The Release Assets module owns the publish set.** Its interface grows from `stamp | verify` to also include:
  - `publish(rootDir, outDir)`: copies the publish set into `outDir` (preserving relative paths) and fails if any module reachable from the entry module is missing.
  - `isPublished(rootDir, relativePath)`: answers whether a repo-relative path belongs to the publish set, using the same derivation as `publish`.
  - A `publish <outDir>` CLI command alongside the existing `stamp` and `verify` commands.
  - The publish set is the union of the browser module graph reachable from the app entry module (the same walk that already builds the importmap) and a fixed list of deploy files and folders: the entry HTML, the stylesheet, the service worker, the web manifest, the favicon, the icons folder, and the runtime data folder.
  - `stamp` and `verify` keep their current behaviour and interface; `verify` already accepts a root directory, which is how it is pointed at the output.
- **Exclusions are by construction, not by deny-list.** Anything not reachable from the entry module and not on the fixed list is not published. The existing excluded-root-files and excluded-dirs rules for the graph walk stay as they are.
- **Service worker location is fixed.** It stays at the publish root because its registration scope is the site root and Pages cannot send a `Service-Worker-Allowed` header.
- **Dev server is a thin adapter.** It returns 404 for any request path where `isPublished` is false, and otherwise serves from the repo root exactly as today (live edits, no-cache headers). It stays where it is; regrouping scripts is a separate candidate.
- **Workflow shape.** One workflow file with:
  - a check job on pull requests, pushes to `main`, and manual dispatch: install nothing, run the test suite, run release-asset verification against the repo;
  - a deploy job only on pushes to `main` and manual dispatch, depending on the check job: run `publish` to a temporary output directory, run release-asset verification against that output, upload it as the Pages artifact, deploy it;
  - `concurrency` group for Pages so deploys never overlap; Node 24.
- **Package manifest.** New, dependency-free, no `type` field, `private: true`. Scripts: `test` (Node's built-in test runner over the tests folder), `verify`, `publish`, `serve`. CI invokes these scripts so local and CI commands are identical.
- **Runtime-only data folder.** The data folder holds only files the app fetches at runtime. The Grammar Pack coverage checklist moves to a new top-level authoring folder; the Grammar Pack validator and the checklist document generator read it from there, and the validator's parity message names the new location. Nothing else moves.
- **Cutover sequence (after merge).** Merge the workflow to `main` while legacy Pages keeps serving → switch the Pages build type to `workflow` (only with the owner's explicit go-ahead) → dispatch the workflow → run the existing production verification script against the live site → delete the Jekyll opt-out marker. Rollback: switch the build type back to `legacy`.
- **ADR.** Create the ADR folder lazily and record ADR-0001: "Pages publishes a derived allow-list via Actions", covering the alternatives above and why the publish set is derived from the module graph.
- **Branching.** Work on a new branch off the current branch (`deepen-workspace-shell`). The three unmerged branches (cloud/profile unification, CDP verification harness, curriculum SVG loading) overlap these files by one line each, so this work does not wait for them; expect trivial merges.

## Testing Decisions

- **One seam: the Release Assets module's interface.** Tests exercise `publish`, `isPublished` and `verify` against throwaway fixture repos built in a temp directory, and assert only on externally observable results (files present or absent in the output, return values, thrown errors). They never inspect how the graph walk is implemented.
- **Behaviours to cover:**
  - The output contains every module reachable from the entry module, including modules reached transitively and via relative paths in subfolders.
  - The output contains each fixed-list file and folder (including nested runtime data such as radical images).
  - The output excludes tests, scripts, specs and issues, docs, authoring data, the dev server, and root markdown files, even when they sit beside published files.
  - A newly added, imported module appears in the output with no other change.
  - An imported but missing module makes `publish` fail with an error naming it.
  - `verify` passes on a fresh `publish` output of a correctly stamped fixture, and fails if the output is missing an importmap target.
  - `isPublished` agrees with `publish` for published paths, excluded paths, and paths that don't exist.
- **Prior art.** The existing release-assets tests already build fixture repos in temp directories with root-level entry, engine and server modules and run `stamp`/`verify` against them; the new tests follow the same style and helpers.
- **Not directly tested:**
  - the dev server, a thin adapter whose only decision is delegated to `isPublished`;
  - the workflow file, proven by its own check job on the pull request that introduces it and by the production verification script after cutover.
- **Regression coverage for the checklist move.** The existing Grammar Pack validator tests in the Practice in Context test file must pass unchanged in intent once the validator reads the checklist from the authoring folder.
- **Whole suite stays green** when run via the package manifest's `test` script from the repo root.

## Out of Scope

- Moving browser modules into an app folder, or making that folder the Pages root (separate review candidate; revisit the mechanism then).
- Regrouping the scripts folder by role or adopting the shared CDP verification harness (separate candidate, partly on an unmerged branch).
- Inverting the Learning Engine → Learner Profile dependency (separate candidate).
- Reorganising tests per module or replacing source-reading tests (separate candidate).
- A single Grammar Pack catalog, and deleting the word-annotation authoring script (separate candidate).
- Moving or deleting specs and issues, docs, release notes, or the glossary.
- Merging the two public configuration modules (already planned on the cloud/profile unification branch).
- Adding a bundler, minifier, or any build dependency.
- Offline caching or fetch interception in the service worker.

## Further Notes

- The repo is public, so the motivation is decoupling folder layout from the production payload and gating deploys, not secrecy.
- Legacy Pages only accepts the root or the docs folder as a source, so any allow-list or subfolder publish requires the Actions build type.
- Switching the Pages build type is a repository-settings change; the implementing agent must stop and ask the owner before performing it.
- Origin: candidate 1 ("Separate the publish root from the repo root") of the 2026-12-15 folder-structure architecture review, refined through a grilling session (decisions Q1–Q12).
