Status: ready-for-agent

# Deepen Subject Reading Knowledge and Subject Info Projection

## Problem Statement

Kanji **Reading Category** knowledge and **Subject** info projection are fragmented across three modules (`Learning Engine`, `Quiz Feedback`, and `Browser UI`), creating drift, duplicated markup, and fake test stubs:

1. **Three separate consumers of kanji reading data**: The Learning Engine, Quiz Feedback, and Browser UI modules each import the Kanji Readings dataset independently and re-derive `primaryType`, **Reading Category** lists, and **Taught Reading** extraction (`readingsOf`) with subtly different rules—for example, Quiz Feedback uses un-normalized `.some(...)` matching and ignores `nanori`, while the Learning Engine normalizes kana and matches `.every(...)` across all three **Reading Categories**.
2. **Duplicated Subject info HTML and inconsistent reading extraction**: The Browser UI module renders the same **Subject** details (meanings, mnemonics, categorized kanji readings or vocabulary readings, other readings, building blocks, context sentences, and source links) in two separate places—the modal/lesson detail card and the quiz `"Item Info"` drawer—while defining its own `readingsOf` helper that does not handle structured reading objects.
3. **Hardcoded test fakes and `node:vm` string-slicing**: Because Subject-info rendering and kanji reading grid formatting live inside the Browser UI module, existing tests slice `renderStudySession` and `renderComponents` out of the Browser UI source inside `node:vm` and pass a handwritten fake `renderKanjiReadings` stub alongside duplicated `KANJI_READINGS` wiring.

## Solution

Consolidate all **Subject** reading knowledge and **Subject** info projection into the Learning Engine, keep Quiz Feedback focused on feedback formatting and hint rules, and extract pure DOM-free Subject-info HTML formatting into a dedicated Subject View module:

1. **Single source of truth for reading knowledge**: The Learning Engine becomes the sole importer of the Kanji Readings dataset, exposing normalized `readingsOf`, a `classifyKanjiReadings` helper (including `onyomi`, `kunyomi`, `nanori`, `primaryType`, `taughtCategory`, and per-category other-reading flags), and an HTML-free `subjectInfo` projection.
2. **Consistent hint banners across all Reading Categories**: Quiz Feedback delegates reading extraction and kanji classification to the Learning Engine, eliminating its Kanji Readings import and adding `nanori` parity for multi-reading hints while preserving existing `onyomi` and `kunyomi` banner triggers and 3-character typo near-miss behavior.
3. **One shared Subject View module**: Extract `renderKanjiReadings`, `renderBuildingBlocks`, and `renderSubjectInfo` (plus quiz `"Item Info"` drawer formatting) into a pure, DOM-free Subject View module driven by the `subjectInfo` projection and passed-in `glyph` / subject-lookup **adapters**, retiring the Browser UI duplicates and the handwritten test stubs.

## User Stories

1. As a learner studying a kanji **Subject** in a **Lesson**, **Review**, **Placement**, or **Free Practice** **Study Session**, I want the quiz prompt and **Retry** message to identify the expected **Reading Category** (`on’yomi`, `kun’yomi`, or `nanori`) using the same normalized classification rules as post-answer hints, so that prompts and feedback never contradict each other.
2. As a learner entering a valid alternative reading of a kanji **Subject**, I want a **Retry** without penalty telling me which **Reading Category** is expected, so that I can adjust to the **Taught Reading** without losing SRS progress.
3. As a learner answering a kanji reading question correctly during a **Study Session**, I want the post-answer hint banner to tell me when the kanji has other `on’yomi`, `kun’yomi`, or `nanori` readings I may encounter, so that all three **Reading Categories** behave consistently.
4. As a learner answering a vocabulary reading question correctly when the word has multiple readings, I want the hint banner to tell me that the word has other readings I may encounter, so that I stay aware of alternate pronunciations.
5. As a learner answering a meaning question with multiple accepted meanings or a close near-miss typo, I want the existing multiple-meaning and near-miss spelling hint banners to work unchanged—including near-miss detection on short 3-letter words—so that helpful spelling feedback is preserved.
6. As a learner opening a **Subject** card from the dashboard, study library, or building-block chips, I want to see the full **Subject** details (meanings, meaning mnemonic, categorized kanji readings with the primary **Reading Category** highlighted, reading mnemonic, building blocks, context sentences, SRS status, optional mark-Guru action, and external source link) rendered consistently.
7. As a learner browsing a **Lesson**, I want the **Subject** details formatted identically to the library detail card without repeating SRS review status, so that learning and reference views stay visually uniform.
8. As a learner checking `"Item Info"` after answering one half of a kanji or vocabulary **Subject** during a quiz, I want only the already-tested part (meaning or reading) revealed—and context sentences shown only once both meaning and reading are revealable—so that the remaining queued question is never spoiled.
9. As a learner viewing a kanji **Subject** whose readings include a `kun’yomi` or `nanori` **Taught Reading** or structured reading objects, I want the 3-column reading grid (`On’yomi`, `Kun’yomi`, `Nanori`) to highlight the primary **Reading Category** reliably and fall back cleanly to plain reading text if no dictionary breakdown exists.
10. As a learner clicking a building-block chip inside either a **Subject** detail modal or the quiz `"Item Info"` drawer, I want unknown or unloaded building-block **Subjects** to still display their fallback character, name, and type cleanly without breaking navigation, so that multi-level dependencies always render gracefully.
11. As a learner clicking a source link on a **Subject** card or quiz drawer, I want unsafe URLs (`javascript:`, `data:`, malformed links) filtered out through the URL-safety **adapter** before rendering, so that external links remain safe.
12. As a maintainer, I want only the Learning Engine to import and interpret the Kanji Readings dataset, so that `primaryType` and normalized reading matching never drift across modules.
13. As a maintainer, I want Quiz Feedback to avoid duplicating `KANJI_READINGS` lookups and `readingsOf` normalization, so that feedback and prompt classification share one implementation.
14. As a maintainer, I want `node:test` suites to verify kanji reading classification, **Subject** info gating, building blocks, and rendered markup directly against real imported module interfaces rather than slicing Browser UI source code inside `node:vm` with fake `renderKanjiReadings` stubs.

## Implementation Decisions

1. **Single owner for kanji reading knowledge in the Learning Engine module**:
   - The Learning Engine module remains the sole consumer of the Kanji Readings dataset module. No other runtime module (Quiz Feedback, **Study Session**, or Browser UI) imports the Kanji Readings dataset directly.
   - Export `readingsOf(item)` from the Learning Engine, normalizing both plain string readings and `{ reading, text }` objects while filtering empty values.
   - Add a `classifyKanjiReadings(item)` function in the Learning Engine that returns structured reading metadata for a kanji **Subject** (or `null` for non-kanji):
     - Normalized-order `onyomi`, `kunyomi`, and `nanori` arrays from the Kanji Readings dataset (empty arrays when absent).
     - `hasDataset`: boolean indicating whether an entry exists in the Kanji Readings dataset.
     - `primaryType`: dictionary primary **Reading Category** (`onyomi`, `kunyomi`, or `nanori`), falling back via normalized matching against the kanji’s **Taught Readings** (`kunyomi` → `nanori` → `onyomi`).
     - `taughtCategory`: the **Reading Category** matched by `.every()` normalized **Taught Reading**, preferring `primaryType` when multiple categories match or falling back to a single matching category (matching existing `readingTypeLabel` semantics).
     - `hasOtherInTaughtCategory`: boolean indicating whether `taughtCategory` is present and either that category has more than one reading in the dataset or the **Subject** lists more than one **Taught Reading**.
   - Keep `readingTypeLabel`, `readingPrompt`, `readingSubtext`, and `checkAnswer` driven by the same internal classification helper so prompts, **Retry** messages, and hints share one implementation.
2. **HTML-free Subject info projection in the Learning Engine and Study Session modules**:
   - Add a pure `subjectInfo(item, { revealMeaning = true, revealReading = true } = {})` projection in the Learning Engine returning a plain data object describing:
     - Header identity (`id`, `type`, `level`, `meaning`, `readings`).
     - `meaningSection`: `null` when `!revealMeaning`, otherwise `{ meanings, mnemonic }` with fallback meaning mnemonic text when omitted.
     - `readingSection`: `null` when `!revealReading`, `item.type === 'radical'`, or no readings exist; otherwise `{ isKanji, kanjiReadings, readings, mnemonic, otherReadings }` where `kanjiReadings` comes from `classifyKanjiReadings(item)` when dataset entries exist, and `otherReadings` holds non-kanji alternative readings.
     - `components`: normalized building-block list (`{ id, name, character, fallbackType }`) preserving missing/unloaded references cleanly.
     - `sentences`: array of `{ japanese, english }` when `revealMeaning && revealReading` and sentences exist, otherwise an empty array.
     - `sourceUrl`: raw source URL string when present, otherwise `null`.
   - Update the **Study Session** controller’s `view()` output so quiz views include `subjectInfo: subjectInfo(item, revealable)` when `canShowInfo` is true (and `null` otherwise).
3. **Quiz Feedback delegation**:
   - Remove the Kanji Readings dataset import and local `readingsOf` helper from the Quiz Feedback module; import `readingsOf` and `classifyKanjiReadings` from the Learning Engine instead.
   - Update `hintBanners` to use `classifyKanjiReadings(item)` for kanji **Subjects**, supporting `onyomi`, `kunyomi`, and `nanori` uniformly via `taughtCategory` and `hasOtherInTaughtCategory` while preserving existing `onyomi` and `kunyomi` banner copy and adding the matching `nanori` banner (`This kanji has other nanori readings you may encounter.`).
   - Preserve Quiz Feedback’s existing `nearMissMeaning` edit-distance logic (`dist > 0 && dist <= 2`, including 3-letter words) unchanged so incorrect-answer spelling prompts do not regress.
4. **Shared pure Subject View module**:
   - Introduce a new DOM-free Subject View module that renders HTML strings from the Learning Engine’s `subjectInfo` projection and passed-in **adapters** (`resolveSubject`, `glyph`, `esc`, `safeHref`).
   - Expose cohesive rendering helpers from the Subject View module:
     - `renderKanjiReadings(kanjiReadings, { esc })` for the 3-column `On’yomi` / `Kun’yomi` / `Nanori` grid with `.is-primary`.
     - `renderBuildingBlocks(components, { resolveSubject, glyph, esc })` for clickable building-block chips.
     - `renderSubjectSections(info, adapters)` for the shared Meaning, Readings, Building Blocks, Context Sentences, and Source Link sections used by both full detail cards and the quiz `"Item Info"` drawer.
     - `renderSubjectDetails(item, options)` (for Library modal and **Lesson** cards, accepting status/mark-known/lesson-context flags) and `renderSubjectInfoDrawer(studyView, adapters)` (for the collapsible `"Item Info"` toggle + revealed sections in a quiz).
   - Keep zero DOM globals (`document`, `window`, `$`) inside the Subject View module so it imports cleanly in Node tests without `node:vm`.
5. **Browser UI simplification and cache-busting tag alignment**:
   - Remove the Kanji Readings dataset import, local `readingsOf`, `renderKanjiReadings`, `renderComponents`, and duplicated `"Item Info"` / `subjectDetails` section templates from the Browser UI module.
   - Route both `subjectDetails` and `renderStudySession`’s `"Item Info"` drawer through the Subject View module.
   - Bump `?v=` import query tags consistently across modules modified by this change (`Learning Engine`, `Quiz Feedback`, **Study Session**, `Subject View`, and `Browser UI`) and update release-tag assertions if any touch bumped modules.

## Testing Decisions

- **Primary seams under test**:
  1. **Learning Engine seam** (`classifyKanjiReadings`, `readingsOf`, `subjectInfo`, `readingTypeLabel`, `checkAnswer`): test directly in `node:test` against real Level 1–60 kanji fixtures and synthetic edge cases (including `nanori` multi-reading kanji, unmapped kanji fallback, object-shaped readings, and `revealMeaning`/`revealReading` gating).
  2. **Quiz Feedback & Study Session seam** (`hintBanners`, `feedbackSummary`, `createStudySession().view().subjectInfo`): verify `hintBanners` preserves existing `onyomi`/`kunyomi`/vocabulary behavior and emits `nanori` hints when multiple `nanori` readings exist, and verify `studySession.view().subjectInfo` enforces `revealable` gating (never leaking untested reading, meaning, or context sentences).
  3. **Subject View seam** (`renderKanjiReadings`, `renderBuildingBlocks`, `renderSubjectSections`, `renderSubjectDetails`, `renderSubjectInfoDrawer`): import and test directly in `node:test` with simple function **adapters** (`glyph`, `resolveSubject`, `safeHref`)—no `node:vm` string-slicing of the Browser UI module and no handwritten fake `renderKanjiReadings` stub.
- **Test suite cleanup**:
  - Replace the hardcoded `renderKanjiReadings` fake and `renderComponents` `node:vm` slicing in the Review Flow test suite with direct imports from the Learning Engine and Subject View modules.
  - Remove `KANJI_READINGS`, `renderKanjiReadings`, and `readingsOf` stubs from the Study Session render test helper (or replace the Subject-info assertions with direct Subject View calls while keeping `renderStudySession` tests focused on quiz prompt secrecy and layout).
- **Prior art**: Follow the pure ESM `node:test` + `node:assert/strict` adapter-injection style used by the Profile, **Study Session**, and **Practice in Context** test suites.

## Out of Scope

- Unifying **Guest Profile** local storage and Cloud Sync behind a single profile-repository **seam** (Candidate 5).
- Replacing per-import `?v=` cache-busting query strings across the codebase with an import map or build stamp (Candidate 6).
- Renaming the user-facing `"Item Info"` / `"Hide Item Info"` button text or altering visual CSS classes in the stylesheet.
- Modifying entries in the Kanji Readings dataset or curriculum JSON files (`data/level-*.json`).

## Further Notes

- Canonical domain terms (**Subject**, **Study Session**, **Lesson**, **Review**, **Placement**, **Free Practice**, **Retry**, **Reading Category**, **Taught Reading**) are defined in the project domain glossary and should be used consistently across module comments and tests.
- All 2,101 kanji **Subjects** across Levels 1–60 currently have entries in the Kanji Readings dataset; the non-dataset fallback in `classifyKanjiReadings` / `renderSubjectSections` preserves safe rendering for custom or partial fixtures.
