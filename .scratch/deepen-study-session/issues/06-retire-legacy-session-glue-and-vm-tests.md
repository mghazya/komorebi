# 06: Retire legacy Browser UI session glue and VM-sliced tests

**What to build:** Complete the expand–contract migration by removing the legacy session state, `localStorage` review-session helpers, and level-unlock helpers from the Browser UI once all four modes run through `createStudySession`, removing unused shallow helpers from the **Study Session** module if no callers remain, and replacing the `node:vm` string-slicing session tests with direct `createStudySession` seam tests.

**Blocked by:** 02: Lesson mode and Subject markKnown through Study Session, 04: Review Wrap-up and paused-session persistence (reviewStore), 05: Placement mode, early streak finish, and level graduation

**Status:** done

- [x] Remove legacy Browser UI session orchestration (`begin`, `makeQuiz`, `submitAnswer`, `continueAnswer`, `beginPlacement`, `finishPlacement`, `graduatePlacementLevel`, `withLevelRecord`, `saveReviewSession`, `loadReviewSession`, `clearReviewSession`, `resumeReviewSession`, and legacy `session` state) so all four **Study Session** modes run exclusively through `createStudySession`.
- [x] Remove any unused shallow exports from the **Study Session** module that are fully internalized behind `createStudySession` with no remaining external callers.
- [x] Replace `node:vm` string-slicing tests of session/quiz logic (`submitAnswer`, `saveReviewSession`/`loadReviewSession`, `dismissLevelUp`, `toggleReviewWrapUp`) with direct tests against `createStudySession`, keeping only minimal markup verification if any HTML attribute/leak check still targets the Browser UI template directly.
- [x] Preserve all non-session tests in the suite (security checks, `safeHref`, document security headers, dashboard vocabulary grid CSS, building-block chips, `KANJI_READINGS` dataset checks, and **Practice in Context** tests) and verify the full test suite passes cleanly.

## Review Follow-ups

- [x] Call `teardownStudySession()` when switching or adding a guest profile in `openProfiles` so a finished **Study Session** (or **Placement** graduation summary) never carries over across guest learners.
- [x] Retire the remaining unused shallow exports (`toggleReviewWrapUp`, `buildQuizQueue`, `shuffle`, and any internalized helpers with zero remaining callers) and migrate the remaining direct `toggleReviewWrapUp` and `buildQuizQueue` tests in the review-flow test suite to cross `createStudySession` directly.
- [x] Fix the dead assertion in the reading-prompts **Retry** test (`progress.answeredCount` does not exist on `view().progress`; assert real fields such as `remaining`, `finishedCount`, and `completed`).
- [x] Remove leftover expand–contract transition guards (`typeof activeStudyView === 'function'`, `typeof teardownStudySession === 'function'`, `typeof studySession !== 'undefined'`, `typeof dismissRetryTooltip === 'function'`, `typeof showRetryTooltip === 'function'`, `typeof clearMilestoneTimer === 'function'`) and single-use `beginLesson`/`beginReview` forwarders in Browser UI, and separate **Practice in Context** session clearing from **Study Session** teardown so `teardownStudySession()` does not silently clear unrelated **Practice in Context** state.
- [x] Deduplicate the `renderStudySession` `node:vm` markup-test harness shared across the review-flow and reading-prompts test files.

## Comments

- **2026-12-05 (Code Review):** Flagged guest profile switch missing `teardownStudySession()`, leftover `quiz.mjs` exports/tests, dead `progress.answeredCount` assertion, leftover transition guards, and duplicated render test harness.
