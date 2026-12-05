# 03: Extract pure DOM-free Subject View renderer

**What to build:** Create a standalone, DOM-free Subject View module that formats the Learning Engine's `subjectInfo` projection and passed-in **adapters** (`glyph`, `resolveSubject`, `esc`, `safeHref`, `icon`) into HTML for the 3-column kanji reading grid, clickable building-block chips, shared **Subject** sections, modal/**Lesson** detail cards, and the quiz `"Item Info"` drawer—preserving exact CSS class distinctions between detail cards and the quiz drawer and verified directly in `node:test` without `node:vm` string-slicing.

**Blocked by:** 02: Expose HTML-free Subject info projection and wire Study Session view

**Status:** ready-for-agent

- [ ] Subject View module has zero DOM global references (`document`, `window`, `$`) and zero Kanji Readings dataset imports, taking formatting/lookup dependencies via explicit **adapters** (`resolveSubject`, `glyph`, `esc`, `safeHref`, `icon`).
- [ ] `renderKanjiReadings(kanjiReadings, { esc })` renders the 3-column `On’yomi`, `Kun’yomi`, and `Nanori` grid with `.is-primary` on the matching `primaryType` column and `None` (with `.is-none`) for empty columns.
- [ ] `renderBuildingBlocks(components, { resolveSubject, glyph, esc })` renders clickable `.component-chip` buttons with `data-action="view-subject"`, falling back cleanly to `character`/`name`/`fallbackType` when `resolveSubject(id)` returns nothing.
- [ ] `renderSubjectSections(info, adapters)` supports both visual CSS modes cleanly without breaking existing styling and without duplicating inner `otherReadings` or sentence-mapping branches:
  - Detail/Lesson mode (`.subject-content` children: `.eyebrow`, `<h3>`, `<p>`, `.sentence`, direct `<a class="source-link">`).
  - Quiz drawer mode (`.collapsed-item-info` children: `.info-eyebrow`, `.info-text`, `.info-mnemonic`, `.info-sentences-list` / `.info-sentence`, `.info-source-section`), while sharing `renderKanjiReadings`, `renderBuildingBlocks`, and shared inner formatting across both modes.
- [ ] `renderSubjectDetails(subject, options)` renders the full **Subject** banner, detail sections, optional `.subject-status` block (when `context === 'detail'`), optional `"Already know this · mark Guru"` action, and safe external source link; `renderSubjectInfoDrawer(studyView, adapters)` renders the collapsible `"Item Info"` toggle button and `.collapsed-item-info` drawer from `studyView.subjectInfo` only when `studyView.canShowInfo` is true.
- [ ] Unsafe `sourceUrl` values rejected by the `safeHref` **adapter** are never emitted as anchor links in either mode.
- [ ] A dedicated `node:test` suite tests Subject View directly via real ES module imports (no `node:vm` slicing, no handwritten `renderKanjiReadings` fakes, using `subject` rather than `_Avoid_: item` in test callbacks, and omitting `esc` where exercising `defaultEsc` instead of duplicating `defaultEsc`) covering kanji reading grid (`onyomi`, `kunyomi`, `nanori` primary columns), unmapped kanji fallback, non-kanji `otherReadings`, building-block chips (resolved and unresolved), partial reveal gating in `renderSubjectInfoDrawer`, and `safeHref` filtering while the full existing test suite passes.
