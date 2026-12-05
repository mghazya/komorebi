Status: ready-for-agent

# Deepen the Study Session Module

## Problem Statement

Learners studying radicals, kanji, and vocabulary across **Lessons**, **Reviews**, **Placement**, and **Free Practice** rely on fragile, split logic:

1. **Inconsistent save and concurrency behavior**: **Placement** enters a `saving` state and guards against profile changes during cloud saves, whereas **Lesson** completion and **Review** **Subject** completion do not—creating risks of double-submissions, stale-session overwrites, or UI crashes if a save fails mid-session.
2. **Lost Wrap-up state on reload**: Pausing unstarted **Subjects** with **Wrap-up** during a **Review** works in memory, but the paused **Subjects** are not preserved if the learner leaves and resumes the **Review** later.
3. **Scattered rules and brittle verification**: Queue rules, active-pool refilling, milestone detection, prompt/revealability rules, and paused **Review** storage live split across the quiz helper module and the browser UI module, making changes risky and forcing automated tests to extract and run raw UI text inside an isolated VM rather than exercising a real module **interface**.

## Solution

Consolidate the entire **Study Session** lifecycle—across **Lesson**, **Review**, **Placement**, and **Free Practice**—into a single, deep, HTML-free **Study Session** module behind one clean **seam**:

1. Learners get uniform, reliable saving across every study mode: concurrent submissions are blocked while saving, final saves show a dedicated saving state, failed saves keep the session open for retry without losing progress, and stale completions from an exited session or switched learner are safely discarded.
2. Paused **Review** sessions resume cleanly from browser storage with **Wrap-up** state preserved.
3. The browser UI module becomes a thin renderer and event dispatcher, while the test suite exercises real **Study Session** behavior directly across one deterministic **seam**.

## User Stories

1. As a learner starting a **Lesson**, I want the app to select my next unlocked **Subjects** up to my configured batch size and introduce them one by one, so that I can read mnemonics before being quizzed.
2. As a learner browsing a **Lesson**, I want to step forward, step backward, or jump directly to any **Subject** in my batch tray, so that I can revisit explanations before starting the quiz.
3. As a learner finishing the learn phase of a **Lesson**, I want to enter a randomized quiz covering both meaning and reading (where applicable) for every **Subject** in the batch, so that I prove recall before scheduling reviews.
4. As a learner completing a **Lesson** quiz, I want to see a saving state while my progress is persisted, and only reach the completion summary once saving succeeds, so that newly learned **Subjects** are never silently lost.
5. As a learner starting a **Review**, I want due **Subjects** drawn into an active pool of up to 10 **Subjects** while remaining due **Subjects** wait in an unstarted queue, so that my review loop stays focused and responsive.
6. As a learner answering a **Review** **Subject**, I want its SRS stage to advance or demote and save only when all of its queued parts (meaning and reading) are completed without remaining parts in the queue, so that partial answers never prematurely score a **Subject**.
7. As a learner crossing a major SRS milestone during a **Review** (Guru I, Master, Enlightened, or Burned, up or down), I want a milestone notification surfaced without redrawing or clearing my active answer input, so that my typing flow is undisturbed.
8. As a learner pausing a **Review** via **Wrap-up**, I want unstarted **Subjects** moved aside while active **Subjects** finish, and I want to be able to cancel **Wrap-up** repeatedly without losing any unstarted **Subjects**, so that I control when a session ends.
9. As a learner leaving or reloading during a **Review**—including while **Wrap-up** is active—I want my in-progress queue, mistakes, completed **Subjects**, and paused **Wrap-up** **Subjects** saved and resumable from the dashboard, so that I can continue later from the exact question state.
10. As a learner whose saved **Review** record in storage is malformed or empty, I want the corrupted record cleared silently, so that starting fresh reviews never breaks.
11. As a learner answering a meaning prompt with a small typo, I want my answer accepted with a gentle spelling notice, so that minor typos do not penalize recall.
12. As a learner entering a known alternative kanji reading or typing the wrong script (kana for meaning, or non-kana/romaji for reading), I want a **Retry** prompt that does not count as a mistake, does not increment answers, does not advance the queue, and does not reveal **Subject** details, so that I am guided to the expected reading type fairly.
13. As a learner answering a **Subject** whose other part (meaning or reading) is still queued, I want feedback to reveal only the tested part (and hide untested parts until they are no longer waiting), so that feedback never spoils upcoming prompts.
14. As a learner who has received non-**Retry** feedback, I want to toggle **Subject** info open or closed and see context-appropriate hint banners, so that I can inspect mnemonics and alternative readings when helpful.
15. As a learner starting a **Placement** check, I want a sample of not-yet-Guru **Subjects** prioritizing my current level captured at start, so that passing unlocks higher-stage placement fairly.
16. As a learner taking a **Placement** check, I want missed questions not to be re-queued, and I want an 8-answer streak to finish early only after every already-started **Subject** has had all of its parts asked, so that incomplete **Subjects** are never granted Guru I.
17. As a learner passing a **Placement** check, I want a saving state shown while granted **Subjects** are saved at Guru I, and I want the option on the completion screen to graduate remaining unlocked **Subjects** from that placement level, so that I can skip already-known material cleanly.
18. As a learner marking a **Subject** as already known (Guru I) from the details dialog mid-**Lesson**, I want that **Subject** removed from the active **Lesson** batch (and the session closed cleanly if it was the last **Subject**), so that I am not quizzed on something I just graduated.
19. As a learner starting **Free Practice** from the library, I want to practice the visible **Subjects** without affecting my SRS schedule or writing to **Review** storage, so that extra drilling stays risk-free.
20. As a learner whose profile save fails or is blocked by cloud sync during any mode (**Lesson**, **Review**, **Placement**, `markKnown`, or level graduation), I want the session rolled back to its pre-save state and kept open for retry, so that I never see a false completion screen or lose work.
21. As a learner switching profiles or leaving a session while an async save is in flight, I want the stale save continuation discarded without reviving the old session or mutating the new learner’s screen, so that profiles stay strictly isolated.
22. As a maintainer, I want all **Study Session** rules, persistence, and concurrency guards behind one HTML-free module **interface**, so that changes stay localized and automated tests exercise real behavior without VM source slicing.

## Implementation Decisions

1. **Unified Study Session scope**: The **Study Session** module owns all four **Subject**-based modes (**Lesson**, **Review**, **Placement**, and **Free Practice**). **Practice in Context** remains in its separate module.
2. **Controller interface with unified view projection and uniform outcomes**:
   - Export a single factory (`createStudySession(adapters)`) returning a controller that encapsulates the active **Study Session** state internally.
   - Expose crisp named actions: `start`, `stepLesson`, `submitAnswer`, `continueAnswer`, `toggleWrapUp`, `toggleInfo`, `dismissMilestone`, `markKnown`, `graduatePlacement`, `checkpoint`, `leave`, and `reset`.
   - Expose one synchronous read-only projection `view()` that returns `{ active: false, busy, resumableReview }` when idle (where `resumableReview` summarizes any paused **Review** in storage for the active learner) and `{ active: true, busy, mode, phase, ... }` when a **Study Session** is running.
   - Every mutating action returns a uniform outcome structure: `{ ok, view, notice, levelUnlocked, retry, blocked, stale, saveFailed, sessionEmptied }`.
3. **Seam and adapters**:
   - The **Study Session** module accepts its external dependencies at creation time: curriculum/subject lookup, active learner profile getter, an async `saveProfile` **adapter** returning `true`, `false`, or `'blocked'`, level-options lookup for level-unlock checks, a `reviewStore` **adapter** (`getItem`, `setItem`, `removeItem`, defaulting to browser `localStorage`), an optional `onChange` hook for async state changes (such as entering `saving`), and optional `now` and `random` hooks for deterministic testing.
   - The Learning Engine and kanji reading dataset remain internal in-process dependencies of the **Study Session** module.
4. **HTML-free and UI-effect-free seam**:
   - The **Study Session** module never builds HTML strings and never calls DOM selectors, `toast`, `window.confirm`, browser history methods, or timers.
   - `view()` surfaces all display state needed by the UI: phase (`learn`, `quiz`, `saving`, `done`), tray items, current **Subject** and prompt kind, prompt/subtext/input labels, placeholder and language (`en` or `ja`), `feedback`, `canShowInfo`, `infoOpen`, `revealable` (`{ meaning, reading }`), `hints`, `milestone`, `wrapUp` state, progress counts, and completion summary (including **Placement** graduation candidates).
   - `dismissMilestone()` clears `milestone` silently without firing `onChange`, so the Browser UI can dismiss the milestone banner after 3 seconds without redrawing or disturbing the learner's active answer input.
5. **Paused Review persistence schema compatibility**:
   - The **Study Session** module owns the `komorebi.review-session.<profileId>` storage key and JSON serialization schema inside its implementation, preserving all existing fields (`profileId`, `selectedIds`, `unstartedIds`, `activeIds`, `queue`, `mistakes`, `finished`, `answers`, `correct`, `startedAt`, `wrappingUp`, `totalQuestions`) so existing learners' paused **Reviews** resume seamlessly.
   - Add optional `pausedIds` to the serialized record so **Wrap-up** pauses round-trip cleanly across leave/reload and resume.
   - Corrupt, empty, or mismatched-profile records are evicted silently on read without throwing.
6. **Uniform async-save guard, rollback, and stale-owner protection**:
   - All five save-producing paths—**Review** **Subject** completion, **Lesson** completion, passing **Placement** completion, **Placement** level graduation, and `markKnown`—pass through one shared async-save guard.
   - While a save is in flight (`busy: true`), concurrent mutating actions are rejected immediately with `blocked: true` (except explicit `reset` / forced leave).
   - Session-completing saves (**Lesson** quiz finish, passing **Placement** finish) synchronously enter `phase: 'saving'` and notify `onChange` before awaiting `saveProfile`.
   - Before awaiting `saveProfile`, the guard captures `{ ownerId, epoch, sessionToken }`. If the learner profile changed or the session was reset/left while awaiting, the continuation discards its result (`stale: true`), clears orphaned state if the owner changed, and never mutates the new session or storage.
   - If `saveProfile` returns `false`, returns `'blocked'`, or rejects, the guard restores the pre-save snapshot (leaving `queue`, `finished`, counters, `selected`, or `graduateCandidates` intact and keeping the session open rather than advancing to `done`) and returns `saveFailed: true` with a user-facing notice.
7. **Level-unlock reporting**:
   - Whenever a profile save succeeds, the module compares learner level before and after using the Learning Engine, records permanent unlocks, and reports any newly unlocked level via `outcome.levelUnlocked` so the Browser UI displays the toast notification.
8. **Browser UI simplification**:
   - The Browser UI module removes its internal session state variables, queue/pool management, placement finishing orchestration, `markKnown` batch surgery, `withLevelRecord`, and `localStorage` review-session persistence functions, delegating them to the **Study Session** controller.
   - The Browser UI module retains HTML rendering from `view()`, live incremental romaji-to-hiragana input conversion, input focus/cursor preservation, confirmation dialogs, toast display, browser history management, and the 3-second milestone timer.

## Testing Decisions

- **Single primary testing seam**: Test directly at the **Study Session** controller **interface** (`createStudySession` → actions + `view()` + outcomes), supplying controllable in-memory `saveProfile` and `reviewStore` **adapters** plus deterministic `now` and `random` hooks. Do not reach past the **seam** into internal helpers or splice browser UI source code inside `node:vm`.
- **Replace, don't layer**: Migrate existing review-flow and reading-prompt behavioral tests onto `createStudySession`, removing obsolete tests for extracted shallow helpers and removing `node:vm` string-slicing tests of session logic.
- **Required behavioral coverage at the seam**:
  - **Lesson**: batch slicing, learn-phase navigation/jump, quiz queue completeness, `saving` phase on completion, rollback on failed save, and mid-**Lesson** `markKnown` removal (including closing when last **Subject** is removed).
  - **Review**: active pool cap of 10, unstarted replenishment, per-**Subject** atomic SRS save only after all parts pass, milestone detection (stages `5, 7, 8, 9`), silent `dismissMilestone`, reversible **Wrap-up**, and `reviewStore` save/resume/corruption-eviction including `pausedIds` round-trip.
  - **Placement**: start-level capture, missed questions not re-queued, early 8-streak finish never leaving an already-started **Subject** incomplete, `saving` phase, failed-save rollback, and `graduatePlacement`.
  - **Free Practice**: unscored pool execution with zero `saveProfile` or `reviewStore` writes.
  - **Cross-cutting invariants**: **Retry** non-penalization across all four modes, `canShowInfo` hidden on **Retry** and available after non-**Retry** feedback, `revealable` gating preventing untested reading/meaning leaks, double-submit blocking while `busy`, and stale-owner/stale-session discard mid-save.
- **Markup verification**: Keep only minimal, targeted markup checks for the Browser UI template if HTML attributes/classes (such as subject-kind labels, info-drawer visibility, or not leaking the answer in rendered DOM) are still verified separately, without duplicating session state-machine tests in `node:vm`.
- **Prior art**: Follow the existing `node:test` + `node:assert/strict` adapter-injection pattern already used in the repository's **Practice in Context** and cloud-sync tests.

## Out of Scope

- Refactoring **Practice in Context** session management or pack-catalog metadata.
- Unifying profile backup file I/O or guest-vs-cloud profile persistence into a separate repository module.
- Replacing manual `?v=` asset version query strings across ES module imports.
- Consolidating kanji reading classification (`primaryType` and other-reading hints) out of the Learning Engine or redesigning visual styling.

## Further Notes

- Canonical domain terms are defined in the project domain glossary (**Subject**, **Study Session**, **Lesson**, **Review**, **Placement**, **Free Practice**, **Wrap-up**, **Retry**, **Practice in Context**) and should be used consistently in module comments, symbols, and test names.
- Backward compatibility of `komorebi.review-session.<profileId>` in browser `localStorage` is a hard constraint so in-progress **Reviews** stored before this refactor resume without data loss.
