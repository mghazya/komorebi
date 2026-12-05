# 04: Cut Browser UI over to Subject View, retire legacy reading/VM stubs, and bump cache tags

**What to build:** Switch the Browser UI module's **Subject** detail modal/**Lesson** card and quiz `"Item Info"` drawer over to the Subject View module; delete the Browser UI's Kanji Readings import, local `readingsOf`, `renderKanjiReadings`, `renderComponents`, and duplicated Subject-info markup; retire the handwritten `renderKanjiReadings` fake, `KANJI_READINGS`/`readingsOf` stubs, and `renderComponents` `node:vm` slicing from the Review Flow tests and Study Session render helper; align `?v=` cache-busting query tags across modified modules; and verify the full test suite passes green.

**Blocked by:** 03: Extract pure DOM-free Subject View renderer

**Status:** ready-for-agent

- [ ] Browser UI deletes its Kanji Readings dataset import, local `readingsOf`, `renderKanjiReadings`, and `renderComponents`, routing `subjectDetails` and `renderStudySession`'s `"Item Info"` drawer through the Subject View module (`renderSubjectDetails` and `renderSubjectInfoDrawer`, plus `readingsOf` from Learning Engine where banner readings are rendered).
- [ ] Study Session render test helper removes `KANJI_READINGS`, `renderKanjiReadings`, and `readingsOf` stubs and passes `renderSubjectInfoDrawer` (or wired Subject View adapter) for `renderStudySession` tests, keeping existing quiz prompt secrecy and layout assertions green.
- [ ] Review Flow test suite deletes the handwritten `renderKanjiReadings` fake and the `renderComponents` `node:vm` string-slicing test harness, testing real imported Subject View and Learning Engine interfaces directly (including **Study Session** `view()` → `renderSubjectInfoDrawer` end-to-end revealability checks).
- [ ] Bump `?v=` import tags consistently across all modules modified by this feature (`Learning Engine`, `Quiz Feedback`, **Study Session**, `Subject View`, and `Browser UI`) and verify any release-tag test assertions remain consistent.
- [ ] Run the full `node --test` suite and verify all tests pass with zero failures or skipped assertions.
