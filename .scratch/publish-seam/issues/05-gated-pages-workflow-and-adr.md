# 05: Gated Pages workflow, plus ADR-0001

**What to build:** Every pull request shows whether the tests and release-asset verification pass. Every push to `main` (or a manual dispatch) also publishes the derived publish set, verifies the published output on its own, and deploys it to GitHub Pages. A red test or failed verification blocks the deploy. The decision to deploy a derived allow-list via Actions, instead of the repo root, is recorded as the repo's first ADR. The deploy job has no effect on the live site until ticket 06 switches the Pages source. See the spec: `.scratch/publish-seam/spec.md` (Implementation Decisions → "Workflow shape", "ADR").

**Blocked by:** 01 (Package manifest pins the repo commands), 02 (Release Assets publishes the derived publish set)

**Status:** resolved

- [x] One GitHub Actions workflow runs a **check** job on pull requests, pushes to `main`, and manual dispatch. It installs nothing, runs `npm test`, then runs `npm run verify` against the repo.
- [x] A **deploy** job runs only on pushes to `main` and manual dispatch, and depends on the check job. It publishes to a temporary output dir, runs release-asset verification against that output dir, uploads it as the Pages artifact, and deploys it.
- [x] The workflow uses Node 24 and a Pages `concurrency` group so deploys never overlap.
- [x] Permissions are the minimum Pages deploys need.
- [x] The workflow invokes the package manifest scripts, so local and CI commands are identical.
- [ ] The check job is green on the pull request that introduces this ticket (this is the ticket's test).
- [x] The ADR folder is created and ADR-0001 records:
  - [x] the decision: Pages publishes a derived allow-list via Actions;
  - [x] the rejected alternatives: docs-folder source, app-folder root, and a hard-coded list;
  - [x] why the publish set is derived from the module graph;
  - [x] that the service worker must stay at the publish root.
- [x] The repository's Pages settings are **not** changed by this ticket.

## Comments

- Resolved on integration branch `feat/publish-seam` (commit `d39cef5`, merged at `7812626`). Added `.github/workflows/pages.yml` and `docs/adr/0001-pages-publishes-derived-allow-list-via-actions.md`. Note: CI check job verification on a GitHub PR remains pending push/PR creation (and requires the pre-existing `tests/subject-view.test.mjs:197` fix from `deepen-workspace-shell` to be committed before merging to `main`).
