# 02: Expose HTML-free Subject info projection and wire Study Session view

**What to build:** Expose a pure, HTML-free `subjectInfo(item, { revealMeaning, revealReading })` projection from the Learning Engine covering meanings, mnemonics, categorized kanji readings or non-kanji readings, building-block descriptors, context sentences, and source links, and attach `sv.subjectInfo` (gated by `revealable` when `canShowInfo` is true) on the **Study Session** controller's `view()` output while leaving the Browser UI module unchanged.

**Blocked by:** 01: Unify kanji reading classification in Learning Engine and delegate Quiz Feedback

**Status:** ready-for-agent

- [ ] Learning Engine exports `subjectInfo(subject, { revealMeaning = true, revealReading = true } = {})` returning a plain, HTML-free object with header fields (`id`, `type`, `level`, `meaning`, `readings`), `meaningSection`, `readingSection`, `components`, `sentences`, and `sourceUrl` (use `subject`, not `_Avoid_: item`, in the newly exported **Subject** parameter).
- [ ] `meaningSection` is `null` when `!revealMeaning`, otherwise `{ meanings, mnemonic }` (preserving fallback meaning mnemonic behavior when `meaningMnemonic` is absent).
- [ ] `readingSection` is `null` when `!revealReading`, `item.type === 'radical'`, or `readingsOf(item)` is empty; otherwise `{ isKanji, kanjiReadings, readings, mnemonic, otherReadings }` where:
  - `kanjiReadings` is the `classifyKanjiReadings(item)` result when `hasDataset` is true, or `null` when the kanji has no dataset entry.
  - `otherReadings` is populated **only** for non-kanji **Subjects** (`item.type !== 'kanji'`) that define `otherReadings`, and empty otherwise.
- [ ] `components` maps each building block to `{ id, name, character, fallbackType }` (`'radical'` when `id` starts with `'radical:'`, otherwise `'kanji'`), preserving missing or unloaded references cleanly.
- [ ] `sentences` contains `{ japanese, english }` entries **only** when both `revealMeaning && revealReading` are true (otherwise an empty array), and `sourceUrl` preserves `item.sourceUrl` or `null`.
- [ ] **Study Session**'s `view()` attaches `subjectInfo: subjectInfo(item, revealable)` when `quizzing && item && canShowInfo`, and `null` otherwise (including during a **Retry** or before answering).
- [ ] Direct `node:test` tests cover `subjectInfo` (full visibility, meaning-only reveal, reading-only reveal, unmapped kanji fallback, non-kanji `otherReadings`, radical omission, and building blocks) and **Study Session**'s `view().subjectInfo` gating (no premature spoiler of untested reading, meaning, or context sentences, and `null` on **Retry**) while the full existing test suite passes.
