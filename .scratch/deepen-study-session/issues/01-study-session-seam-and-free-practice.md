# 01: Study Session controller seam, async-save guard, and Free Practice

**What to build:** Introduce the deepened **Study Session** controller (`createStudySession`) behind an HTML-free **seam** while keeping existing exports intact so all current modes remain green. The controller exposes `view()` (covering both idle `resumableReview` state and active sessions), uniform `Outcome` results, and the shared async-save guard (`busy` lock, `saving` phase, `{ ownerId, epoch, sessionToken }` stale-owner/session discard, and rollback on failure). Wire **Free Practice** end-to-end through `createStudySession` in the Browser UI—supporting library pool selection, prompt/subtext/input labels, **Retry** without mistake counting, `canShowInfo`, `revealable` gating, hint banners, and zero SRS mutations—while routing migrated vs. legacy modes cleanly in the Browser UI during transition.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `createStudySession(adapters)` exposes `view()` and named actions (`start`, `stepLesson`, `submitAnswer`, `continueAnswer`, `toggleWrapUp`, `toggleInfo`, `dismissMilestone`, `markKnown`, `graduatePlacement`, `checkpoint`, `leave`, `reset`) returning uniform `Outcome` objects (`{ ok, view, notice, levelUnlocked, retry, blocked, stale, saveFailed, sessionEmptied }`) with zero HTML strings, DOM calls, `toast`, `confirm`, or timers.
- [ ] Shared async-save guard enforces a single in-flight save lock (`blocked: true` on concurrent mutating actions), transitions final saves synchronously to `phase: 'saving'` via `onChange`, discards stale continuations when profile owner or session epoch/token changes mid-save (`stale: true`), and restores the pre-save snapshot (`saveFailed: true`) when `saveProfile` returns `false`, `'blocked'`, or rejects.
- [ ] **Free Practice** runs end-to-end through `createStudySession` and the Browser UI: builds pool from visible filter/search, handles meaning typos and **Retry** (without incrementing answers/mistakes or exposing `canShowInfo`), enforces `revealable` gating and hint banners, toggles `infoOpen`, and performs zero `saveProfile` or `reviewStore` writes.
- [ ] Browser UI routes active `createStudySession` sessions cleanly ahead of legacy `session` state so existing **Lesson**, **Review**, and **Placement** flows continue working unchanged until their tickets land.
- [ ] Direct `node:test` tests cross `createStudySession` using in-memory `saveProfile` and `reviewStore` **adapters** (plus deterministic `now` and `random` hooks) to verify **Free Practice** flow, **Retry** invariants, `canShowInfo`/`revealable`, `busy` locking, stale-owner discard, and rollback, and the entire existing test suite passes.

## Review Follow-ups

- [ ] Preserve the `'blocked'` return value across the Browser UI `saveProfile` **adapter** into `createStudySession` so `runGuardedSave` handles `'blocked'` directly without `updateProfile` converting it to `false` and having callers overwrite the cloud-blocked toast with a generic failure message.
- [ ] Gate `view().revealable` on `canShowInfo` so `{ meaning: false, reading: false }` is returned before feedback and during **Retry**, rather than exposing truthy revealability flags prior to feedback.
- [ ] Remove the internal self-QA comment at the bottom of `createStudySession` and replace the obsolete `'Mode "..." is not migrated yet.'` message with an unsupported-mode message.

## Comments

- **2026-12-05 (Code Review):** Flagged `'blocked'` adapter masking in Browser UI, pre-feedback `revealable` exposure, and minor cleanup inside `createStudySession`.
