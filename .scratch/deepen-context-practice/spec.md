Status: ready-for-agent

# Deepen the Practice in Context Module

## Problem Statement

Learners using **Practice in Context** across Beginner **Grammar Packs** encounter drift, split state logic, and fragile test coverage:

1. **Stale catalog presentation and hardcoded Pack 1 defaults**: The dashboard **Practice in Context** panel still describes *"four progressive packs"* and displays Pack 1's pattern/question count and completion status in its header even though 10 **Grammar Packs** are live, while the **Review** completion screen hardcodes a static Pack 1 call-to-action rather than guiding learners to their next uncompleted **Grammar Pack**.
2. **Split session state and concurrency gaps**: Choice evaluation, **Follow-up** transitions, **Word Help** toggling, and completion recording live inside the **Practice in Context** module, whereas question advancement, reading-hint toggling, busy locking during async pack downloads, and stale-owner guards during completion saves live inside the Browser UI module alongside DOM rendering.
3. **Render-time domain reconstruction and VM-sliced tests**: The Browser UI module reconstructs dialogue-turn fallbacks, computes global word indices across speaker turns, and clusters trailing punctuation during HTML rendering—forcing automated tests to slice raw UI functions out of source text into `node:vm` and manually mutate six internal session fields to advance questions.

## Solution

Consolidate the entire **Practice in Context** lifecycle—catalog projection, on-demand **Grammar Pack** loading, question and **Follow-up** progression, reading toggles, **Word Help** indexing and punctuation clustering, scoring, and save-locking—into a single, deep, HTML-free **Practice in Context** module behind one clean **seam**:

1. Learners see accurate, dynamically derived **Grammar Pack** counts and completion progress on the dashboard, and the **Review** completion screen guides them to their next uncompleted **Grammar Pack**.
2. Async pack loading and completion saving share uniform busy-locking and stale-owner/stale-run guards, keeping **Practice in Context** strictly isolated from **Study Sessions** and SRS progress (`progress`, `unlockedLevel`, `history`).
3. The Browser UI module becomes a thin renderer and event dispatcher free of offset math and leftover `session` state, while tests exercise real **Practice in Context** behavior directly across one deterministic **seam**.

## User Stories

1. As a learner on the dashboard, I want to see the accurate total number of available **Grammar Packs** and how many I have completed, so that my progress across the catalog is clear at a glance.
2. As a learner finishing a **Review**, I want the **Practice in Context** button on the completion screen to offer my next uncompleted **Grammar Pack** (falling back to Pack 1 once all are complete), so that I progress naturally through the grammar sequence.
3. As a learner opening a **Grammar Pack** from the dashboard or **Review** summary, I want the pack downloaded on demand (never at app startup) with a loading indicator while fetching, so that initial app startup stays fast and a failed download leaves **Lessons** and **Reviews** usable.
4. As a learner switching accounts, exiting, or starting another action while a **Grammar Pack** download is still in flight, I want the stale load discarded cleanly, so that an old pack never opens over my new view.
5. As a learner viewing a **Pattern** card, I want to see its title, gloss, summary, optional reading note, examples, and clickable linked Level 1 **Subjects** without seeing any "mark Guru" shortcut while inside **Practice in Context**, so that SRS progress stays untouched.
6. As a learner answering a primary question correctly on the first try, I want immediate affirmative feedback explaining why the choice works and the ability to advance to the next question, so that I confirm understanding and move smoothly forward.
7. As a learner answering a primary question incorrectly, I want the question locked against immediate repeat, a targeted explanation of why my choice doesn't work, and a prompt to try a fresh **Follow-up** on the same **Pattern**, so that I test the distinction on a new sentence instead of guessing.
8. As a learner trying to advance past a missed primary question before completing its **Follow-up**, I want a clear prompt asking me to try the **Follow-up** first, so that missed **Patterns** are reinforced before moving on.
9. As a learner answering a **Follow-up** correctly, I want my first-attempt miss preserved separately from my **Follow-up** success, so that my summary accurately shows both what I missed initially and what I understood afterward.
10. As a learner also missing the **Follow-up**, I want a step-by-step **Worked Example** displayed and the question resolved so I can review the breakdown and continue.
11. As a learner reading a Japanese prompt or **Pattern** examples, I want to toggle readings on and off independently per question (or per speaker turn in dialogue exercises) without resetting my selected choice or scores, so that I control reading scaffolding.
12. As a learner tapping words in single-sentence or two-speaker (`A:` / `B:`) dialogue prompts, I want **Word Help** to show context-specific kana, romaji, and English meaning in a stable tray, keep trailing punctuation attached cleanly on narrow screens, toggle off on re-tap or `Escape`, and preserve any already-selected choice, so that vocabulary lookup never disrupts answering.
13. As a learner practicing a fill-in-the-blank (`（　）`) cloze question, I want blanks rendered as non-interactive text that never opens **Word Help** or exposes kana, romaji, or meanings—even if targeted programmatically—so that missing answers never leak.
14. As a learner finishing the final question of a **Grammar Pack**, I want to see a saving state while my completion is recorded under `contextPractice` (tracking `lastScore`, `bestScore`, `missedQuestions`, separate `followUp` stats, and `attempts`), and if saving fails or is blocked by cloud sync, I want a clear notice on the summary screen confirming my profile is unchanged.
15. As a learner who leaves a **Grammar Pack** mid-way or reloads before finishing, I want a confirmation prompt before discarding an active run and zero partial completion recorded, so that unfinished runs never pollute completion metrics or touch SRS stages and review dates.
16. As a learner switching profiles, signing out, or encountering a cross-tab storage update while in **Practice in Context**, I want any active run or in-flight save discarded cleanly without leaking across accounts.
17. As a maintainer, I want all **Practice in Context** catalog projection, progression, turn/token indexing, and concurrency guards behind one HTML-free module **interface**, so that tests and future **Grammar Packs** work without slicing UI source text.

## Implementation Decisions

1. **Unified Practice in Context controller seam**:
   - Deepen the **Practice in Context** module around a single controller factory (`createContextPractice(adapters)`) alongside the existing pack catalog data (`CONTEXT_PACKS`, `CONTEXT_PACK_META`, `getContextPackMeta`), `ContextPackError`, `validateContextPack`, and `loadContextPack`.
   - Retire the legacy piecemeal session-mutation exports (`createContextSession`, `selectContextChoice`, `startContextFollowUp`, `setContextWordHelp`, `scoreContextSession`, `recordContextCompletion`) so callers and tests cross one cohesive **interface**.
   - Provide these controller actions: `catalog(profile)`, `view()`, `open(packId)`, `choose(choiceId)`, `startFollowUp()`, `toggleReading()`, `setWordHelp(wordIndexOrNull)`, `next()`, `leave({ force })`, and `reset()`.
   - Return a uniform outcome structure across mutating actions: `{ ok, view, notice, blocked, stale, loadFailed, saveFailed, advanced, completed }`.
2. **Seam and adapters**:
   - Accept external dependencies at creation time: an optional `fetch` **adapter** for on-demand pack downloads, `getProfile`, an async `saveProfile` **adapter** returning `true`, `false`, or `'blocked'`, `getItem` for resolving linked **Subject** metadata, an `onChange` hook, an `onBusy` hook for loading overlays during `open`, and a `now` clock hook for deterministic testing.
   - Keep `isSafeDataPath` path-safety validation and `validateContextPack` invariant enforcement inside the module.
3. **Catalog projection and Review CTA ownership**:
   - `catalog(profile)` returns `{ totalPacks, completedCount, allCompleted, nextPack, packs }`, deriving total pack count and completion count directly from `CONTEXT_PACKS` and `profile.contextPractice`.
   - `nextPack` selects the learner's first uncompleted **Grammar Pack** in catalog order, falling back to Pack 1 when all packs are completed.
   - The Browser UI dashboard and **Study Session** completion view consume `catalog` instead of hardcoding *"four progressive packs"* or Pack 1 defaults.
4. **Pre-indexed dialogue turns, punctuation clustering, and view projection**:
   - `view()` projects `{ active: false, busy, busyMessage }` when idle and a complete display projection when active (`saving`, `done`, or `quiz`).
   - During `quiz`, `view()` pre-computes prompt eyebrows, formatted `targetMeaningText` and `workedExample.englishText` quoting, reading visibility (avoiding duplicate top-level reading when dialogue turns supply per-turn readings), linked **Subjects**, choice states, and pre-indexed word/blank/punctuation token lists across both ordinary sentences and `A:` / `B:` dialogue turns.
   - Trailing punctuation (`。`, `、`, `！`, `？`, `.`, `,`, `!`, `?`) is attached to the preceding word or blank token inside the module so the Browser UI renders `.context-word-cluster` spans directly without offset arithmetic or regexes.
   - `setWordHelp(wordIndexOrNull)` enforces cloze secrecy at the **interface** by rejecting indices pointing to blanks or punctuation.
5. **Async-load / async-save locking and stale-owner protection**:
   - Both `open(packId)` and final completion in `next()` capture `{ ownerId, epoch, runToken, asyncToken }` before awaiting `fetch` or `saveProfile`. If the learner switches accounts, resets, or force-leaves while awaiting, the continuation discards its result (`stale: true`) without mutating the active view.
   - On completion, `next()` enters `phase: 'saving'`, writes only to `profile.contextPractice[packId]` (never modifying `progress`, `unlockedLevel`, or `history`), and transitions to `phase: 'done'` with `saveFailed: true` and an explanatory notice if `saveProfile` fails or returns `'blocked'`.
6. **Browser UI simplification and Study Session separation**:
   - Remove the leftover global `session` variable and all inline **Practice in Context** orchestration (`beginContextPractice`, `chooseContextAnswer`, `beginContextFollowUp`, `toggleContextReading`, `toggleWordHelp`, `nextContextQuestion`, `finishContextPractice`) from the Browser UI module, replacing them with thin delegation to `contextPractice` and a pure `renderContextSession(cv)` template.
   - Ensure starting a **Grammar Pack** tears down any active **Study Session** and starting a **Study Session** tears down any active **Practice in Context** run, with `subjectDetails` checking the active **Practice in Context** view instead of `session?.mode`.
   - Bump the Browser UI's import cache-busting tag for the **Practice in Context** module to `?v=20261205-context-practice` so browsers cannot load a stale cached version alongside updated Browser UI code.
7. **Validator script update**:
   - Update the context-pack mechanical validator script to iterate `pack.patterns.flatMap(...)` directly instead of calling the retired `createContextSession` export, while preserving its startup on-demand check (`app` startup never references `loadContextPack`).

## Testing Decisions

- **Single primary testing seam**: Test **Practice in Context** behavior directly through `createContextPractice` (injecting mock `fetch`, `getProfile`, `saveProfile`, `getItem`, and deterministic `now` **adapters**), plus `validateContextPack` and `loadContextPack` for pack contract and network-failure tests.
- **Replace, don't layer**: Migrate all existing behavioral tests in the **Practice in Context** test suite—including wrong-answer **Follow-up** branching, **Worked Example** triggers, separate first-attempt vs. **Follow-up** scoring, unfinished-run isolation, **Word Help** state preservation, cloze blank secrecy, dialogue turn indexing, multi-pack completion isolation, and populated 9-stage SRS invariance—to drive `createContextPractice` directly instead of calling retired helpers or manually mutating session objects.
- **Eliminate UI flow slicing in `node:vm`**: Remove `node:vm` slicing of `beginContextPractice..leaveSession` and `dashboard` from the **Practice in Context** test suite; add coverage through the controller **seam** for `catalog()` progression, `open()` loading/error handling, `next()` gating/completion saving, `saveFailed` / `'blocked'` handling, and stale-owner cancellation mid-open and mid-save.
- **Targeted markup checks**: Keep lightweight markup verification (matching the **Study Session** render-helper pattern) solely for verifying rendered HTML invariants such as `A:` / `B:` dialogue turn DOM, `.context-word-cluster` punctuation wrapping, non-clickable cloze blanks, and long **Word Help** card rendering.
- **Release-readiness test alignment**: Update the asset-tag assertion in the release-readiness test to expect `?v=20261205-context-practice` on the **Practice in Context** module import.
- **Prior art**: Mirror the controller-harness and render-helper testing style established by the **Study Session** test suite and existing **Practice in Context** sync tests.

## Out of Scope

- Deepening profile backup I/O or guest-vs-cloud profile storage (`profile`, `sync`, `cloud` modules).
- Consolidating kanji reading classification (`primaryType` and other-reading hints) across Learning Engine, quiz helpers, and Browser UI.
- Replacing manual `?v=` asset version query strings project-wide.
- Authoring new JLPT N5 **Grammar Packs** (Packs 11+) or changing CSS layout/styling.

## Further Notes

- Canonical domain terms (**Practice in Context**, **Grammar Pack**, **Pattern**, **Follow-up**, **Worked Example**, **Word Help**, **Study Session**, **Subject**, **Review**, **Lesson**) are recorded in the project domain glossary and should be used consistently across module comments, symbols, and tests.
- Preserving existing DOM selectors, `data-action` hooks, `data-pack` attributes, and CSS classes inside `renderContextSession` ensures existing headless-browser verification scripts continue working unchanged.
