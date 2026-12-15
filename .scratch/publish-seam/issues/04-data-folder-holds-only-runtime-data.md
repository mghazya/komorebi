# 04: The data folder holds only runtime data

**What to build:** A content author can tell runtime content from authoring material at a glance. The data folder holds only what the app fetches at runtime (Subject levels, the level manifest, **Grammar Packs**, radical images). The Grammar Pack coverage checklist, read only by authoring scripts, moves to a new top-level authoring folder and stops shipping to learners. The authoring pipeline keeps working. See the spec: `.scratch/publish-seam/spec.md` (Implementation Decisions → "Runtime-only data folder").

**Blocked by:** None (can start immediately). It must land before ticket 06 so the checklist is not in the first workflow deploy.

**Status:** resolved

- [x] The Grammar Pack coverage checklist lives in a new top-level authoring folder; it no longer exists under the data folder.
- [x] The Grammar Pack validator reads the checklist from its new location, and its parity error message names the new location.
- [x] The checklist document generator reads the checklist from its new location and still produces the same generated doc.
- [x] The existing Grammar Pack validator tests in the Practice in Context test file pass, with path references updated as needed.
- [x] Nothing else moves (specs and issues, docs, release notes, the glossary and the word-annotation script stay put).
- [x] The browser app never referenced the checklist; confirm nothing under the browser module graph mentions it.
- [x] `npm test` passes (or the existing manual test command, if ticket 01 has not landed yet).

## Comments

- Resolved on integration branch `feat/publish-seam` (commit `d1f7808`, merged at `9869d92`; shared `CHECKLIST_RELATIVE_PATH` constant and test helper extracted in `6aff89b`). All 24/24 tests in `tests/context-practice.test.mjs` pass and `scripts/generate-checklist-doc.mjs` produces identical output.
