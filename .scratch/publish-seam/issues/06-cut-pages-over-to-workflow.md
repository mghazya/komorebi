# 06: Cut Pages over to the workflow

**What to build:** Learners are served by the gated workflow deploy instead of the legacy branch deploy, with no visible change to the app. Only the publish set is downloadable from the live site, and the rollback path is known. This ticket changes a repository setting, so the repository owner must explicitly approve the switch before it happens. See the spec: `.scratch/publish-seam/spec.md` (Implementation Decisions → "Cutover sequence").

**Blocked by:** 03 (Dev server serves only the publish set), 04 (The data folder holds only runtime data), 05 (Gated Pages workflow, plus ADR-0001). All three must be merged to `main`.

**Status:** ready-for-human

- [ ] Confirm tickets 03, 04 and 05 are on `main` and the latest check job on `main` is green.
- [ ] **Stop and get the repository owner's explicit go-ahead**, then switch the Pages build type from legacy to workflow.
- [ ] Dispatch the workflow; the deploy job succeeds.
- [ ] Run the existing production verification script against the live site; it passes, with no console errors.
- [ ] Manual live check: the app opens, a Grammar Pack loads, radical images render, and the service worker registers at the site root.
- [ ] Manual live check: URLs for a spec under the specs-and-issues folder, a test file, a script, and the authoring checklist all return 404.
- [ ] Delete the Jekyll opt-out marker in a follow-up commit; the next deploy still succeeds.
- [ ] Rollback is documented in ADR-0001 or the release log: switch the Pages build type back to legacy.

## Comments

- Ready for human execution after `feat/publish-seam` (`dc5f14da`) is merged to `main` and the check job on `main` is green. Rollback is documented in `docs/adr/0001-pages-publishes-derived-allow-list-via-actions.md`.
