# 02: Question progression, Follow-up & Worked Example flow, and completion saving

**What to build:** Implement the complete question, **Follow-up**, **Worked Example**, scoring, and completion-saving lifecycle inside `createContextPractice`, keeping legacy piecemeal exports intact so the Browser UI remains green until Ticket 03. Support primary choice evaluation, wrong-answer locking against immediate sentence repeat, **Follow-up** transition, **Worked Example** attachment when a **Follow-up** is missed, `next()` gating (prompting when advancing before resolving or before attempting a **Follow-up**), final `saving` phase → `saveProfile` → `done` recap projection, strict isolation under `profile.contextPractice[packId]` (never modifying `progress`, `unlockedLevel`, or `history`), `saveFailed` / `'blocked'` handling, and stale-owner discard mid-save. Migrate the wrong-answer, scoring, SRS-invariance, and multi-pack completion tests in the **Practice in Context** test suite onto `createContextPractice`.

**Blocked by:** 01: Practice in Context controller seam, catalog projection, and on-demand pack opening

**Status:** ready-for-agent

- [ ] `choose(choiceId)` evaluates primary questions (recording `firstAttempts`, locking missed sentences into `awaitingFollowUp`, explaining why each choice works or doesn't) and **Follow-up** questions (recording `followUpResults` separately without overwriting `firstAttempts`, attaching `workedExample` with quoted `englishText` when missed, and marking the step resolved).
- [ ] `startFollowUp()` transitions from an awaiting missed primary question to its fresh **Follow-up** and resets reading/choice/feedback state.
- [ ] `next()` refuses to advance before resolution (`blocked: true` with specific notice for `awaitingFollowUp` vs. unselected choice), advances through all questions, and after the final resolved question enters `phase: 'saving'`, builds an isolated profile update under `profile.contextPractice[packId]` (`lastScore`, `bestScore`, `missedQuestions`, `followUp`, `attempts`), and awaits `saveProfile(nextProfile)`.
- [ ] Unlike **Study Session** rollback, if `saveProfile` returns `false`, `'blocked'`, or rejects (or `getProfile()` is missing), `next()` transitions to `phase: 'done'` with `saveFailed: true` (and surfaces the `'blocked'` cloud-sync notice when `'blocked'`), leaving learner SRS `progress`, `unlockedLevel`, and `history` completely untouched; if owner/epoch/run changed mid-save, the continuation discards cleanly (`stale: true`).
- [ ] `view()` projects `phase` (`quiz`, `saving`, `done`), progress counts, `eyebrow`, `pattern` metadata (including `linkedSubjects` resolved via `getItem`), formatted `targetMeaningText`, `choices` state classes, `feedback`, `canStartFollowUp`, `canAdvance`, `nextActionLabel`, and `done` `recap` / `nextPack` / `saveFailed`.
- [ ] Wrong-answer, separate first-attempt vs. **Follow-up** scoring, unfinished-pack guard, multi-pack completion isolation, and populated 9-stage SRS invariance tests in the **Practice in Context** test suite drive `createContextPractice` directly (replacing manual 6-field session object spreads), and the entire test suite passes.

## Review Follow-ups

- [ ] Expose `busy: Boolean(busy || saving)` from `view()` during `phase: 'saving'` (currently `next()` sets `saving = true` while leaving `view().busy` as `false`), and assert `controller.view().busy === true` while a completion save is in flight.
- [ ] Deduplicate the `resolved` / `awaitingFollowUp` check shared by `choose()` and private `selectContextChoice()` inside the **Practice in Context** module, and simplify the overlapping async cancellation tokens (`epoch`, `runToken`, `asyncToken`) if `asyncToken` + `ownerId` cover all stale transitions cleanly.

## Comments

- **2026-12-05 (Code Review):** Flagged `view().busy` returning `false` during `phase: 'saving'`, duplicated `resolved`/`awaitingFollowUp` check in `choose()`, and overlapping async cancellation counters in `createContextPractice`.
