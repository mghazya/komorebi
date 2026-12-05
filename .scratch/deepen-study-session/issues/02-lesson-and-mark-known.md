# 02: Lesson mode and Subject markKnown through Study Session

**What to build:** Move the complete **Lesson** lifecycle and `markKnown` **Subject** graduation behind `createStudySession` and wire the Browser UI to use them. Learners can browse unlocked **Subjects** in a batch during `learn`, step forward/backward or jump via the tray, transition into the randomized quiz, see a `saving` state while completed **Lessons** persist (with newly unlocked level notices and safe rollback on save failure), and mark a **Subject** as Guru I either from any details dialog or mid-**Lesson** (removing it from the active batch or closing cleanly if none remain).

**Blocked by:** 01: Study Session controller seam, async-save guard, and Free Practice

**Status:** ready-for-agent

- [ ] Starting **Lesson** selects eligible unlocked **Subjects** up to the learner’s `batchSize`, supports `stepLesson` (`'next'`, `'prev'`, and numeric tray jump), and transitions from `learn` to `quiz` with randomized meaning/reading prompts.
- [ ] Completing the final **Lesson** quiz question transitions synchronously through `phase: 'saving'`, persists `startLearning` + `recordLevelUnlock` through the shared async-save guard, reports `levelUnlocked` when a new level opens, discards stale completions if owner/session changes mid-save, and rolls back to `quiz` on save failure without losing batch progress.
- [ ] `markKnown(subjectId)` marks an unpassed **Subject** as Guru I through the shared async-save guard (returning an already-known notice if already Guru+), reports `levelUnlocked` on success, and if called during a **Lesson** `learn` phase removes the **Subject** from `selected` (clamping `position` or closing the session with `sessionEmptied: true` when the batch becomes empty), leaving `selected` untouched if saving fails.
- [ ] Browser UI delegates **Lesson** start, navigation, quiz submission/continuation, and `markKnown` to `createStudySession` while keeping confirmation prompts, toasts, modal closing, and dashboard navigation in the Browser UI.
- [ ] Direct `node:test` seam tests verify **Lesson** navigation, completion `saving` phase, failed-save rollback, stale-owner discard, `levelUnlocked`, and standalone + mid-**Lesson** `markKnown` (including `sessionEmptied` and failed-save preservation).

## Review Follow-ups

- [x] Deduplicate the level-unlock toast in Browser UI `markKnown` by calling the shared `notifyLevelUnlocked` helper instead of repeating `setTimeout(() => toast(...), 0)`.

## Comments

- **2026-12-05 (Code Review):** Flagged duplicated `setTimeout` level-unlock toast inside `markKnown`.
