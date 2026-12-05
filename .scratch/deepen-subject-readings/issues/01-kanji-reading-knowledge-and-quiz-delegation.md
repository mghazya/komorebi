# 01: Unify kanji reading classification in Learning Engine and delegate Quiz Feedback

**What to build:** Make the Learning Engine the sole consumer of the Kanji Readings dataset by exposing normalized **Taught Reading** extraction (`readingsOf`) and structured **Reading Category** classification (`classifyKanjiReadings`), and cut Quiz Feedback (`hintBanners`, `feedbackSummary`) over to those helpers—removing Quiz Feedback's direct Kanji Readings import and duplicate `readingsOf`, and adding `nanori` multi-reading hint parity alongside `onyomi` and `kunyomi`. Leave the Browser UI module untouched so all existing functionality stays green.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Learning Engine remains the only module importing the Kanji Readings dataset (Quiz Feedback drops its Kanji Readings import and local `readingsOf` helper).
- [ ] Learning Engine exports `readingsOf(subject)` supporting both plain reading strings and `{ reading, text }` objects while filtering empty values (use `subject`, not `_Avoid_: item`, in the newly exported **Subject** parameter).
- [ ] Learning Engine exports `classifyKanjiReadings(subject)` returning `null` for non-kanji **Subjects**, and for kanji returning `{ onyomi, kunyomi, nanori, hasDataset, primaryType, taughtCategory, hasOtherInTaughtCategory }` (use `subject` and `category` instead of `_Avoid_: item` / `type` in new internal/exported bindings while keeping `primaryType` for dataset compatibility):
  - `taughtCategory` matches the normalized `.every()` **Reading Category** rule used by `readingTypeLabel` (preferring `primaryType` when multiple categories match, or a single matching category, else `null`).
  - `primaryType` uses the dataset's `primaryType` when present, falling back via normalized matching against `kunyomi` → `nanori` → `onyomi`.
  - `hasOtherInTaughtCategory` is `true` when `taughtCategory` is non-null and either that category has more than one reading in the dataset or the **Subject** has more than one **Taught Reading** (preserving existing `onyomi`/`kunyomi` trigger semantics for `去`, `川`, `心`, `上`).
- [ ] `readingTypeLabel`, `readingPrompt`, `readingSubtext`, and `checkAnswer` share the same internal classification helper as `classifyKanjiReadings` with zero behavior change.
- [ ] `hintBanners` in Quiz Feedback delegates to `classifyKanjiReadings` and `readingsOf`, preserves existing `onyomi`, `kunyomi`, and vocabulary reading banners, and emits `'This kanji has other nanori readings you may encounter.'` when a `nanori` kanji has multiple `nanori` readings.
- [ ] Quiz Feedback keeps its existing `nearMissMeaning` Levenshtein check (`dist > 0 && dist <= 2`, including 3-letter words) unchanged; do NOT replace it with the Learning Engine's accepted-typo matcher (`maxAllowedDistance`).
- [ ] Direct `node:test` cases cover `readingsOf` (strings and objects), `classifyKanjiReadings` (real Level 1–60 kanji, `nanori` multi-reading fixture, and unmapped kanji fallback), and `hintBanners` `nanori` parity while the full existing test suite passes.
