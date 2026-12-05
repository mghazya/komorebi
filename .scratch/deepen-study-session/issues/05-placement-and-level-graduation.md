# 05: Placement mode, early streak finish, and level graduation

**What to build:** Move **Placement** checks and post-placement level graduation behind `createStudySession` and wire the Browser UI to use them. Learners receive a sample prioritizing their start level, never get missed prompts re-queued, finish early after an 8-answer streak only once every already-started **Subject** has completed all of its parts, see a `saving` state while granted Guru I **Subjects** save (with safe rollback on failure), and can graduate remaining unlocked **Subjects** from the completion screen.

**Blocked by:** 01: Study Session controller seam, async-save guard, and Free Practice

**Status:** ready-for-agent

- [ ] Starting **Placement** captures the learner’s current level (`placementLevel`), selects not-yet-Guru **Subjects** up to that level, records `placementExpected`, and returns an informative notice without starting if no eligible **Subjects** exist.
- [ ] Missed **Placement** questions are never re-queued; **Retry** leaves `placementAnswers`, counters, and queue untouched; `continueAnswer()` ends **Placement** early on an 8-answer streak only when no already-answered **Subject** still has queued parts.
- [ ] Passing **Placement** synchronously enters `phase: 'saving'`, persists `markAsGuruMany` + `recordLevelUnlock` through the shared async-save guard, discards stale completions if owner/session changes mid-save, rolls back to `quiz` (`saveFailed: true`) on save failure so work isn’t lost, and computes `graduateCandidates` for the completion summary on success.
- [ ] `graduatePlacement()` marks remaining `graduateCandidates` Guru I through the shared async-save guard, reports `levelUnlocked`, clears `graduateCandidates` only on save success, and updates `extraGraduated` count.
- [ ] Direct `node:test` seam tests verify start-level capture, incomplete-**Subject** streak guard, `saving` phase + failed-save rollback, stale-owner discard, and `graduatePlacement`.

## Review Follow-ups

- [ ] Restore the missing **Placement** quiz `.session-footnote` (*"Placement only marks Guru when you pass (≥90% or an 8-answer streak). Nothing is demoted."*) in the Browser UI **Study Session** renderer.
- [ ] Standardize on a single completion field name (`extraGraduated` or `placementExtra`) across `createStudySession` and Browser UI instead of projecting duplicate alias fields.

## Comments

- **2026-12-05 (Code Review):** Flagged missing **Placement** `.session-footnote` in Browser UI rendering and duplicate `placementExtra`/`extraGraduated` alias in `view().completion`.
