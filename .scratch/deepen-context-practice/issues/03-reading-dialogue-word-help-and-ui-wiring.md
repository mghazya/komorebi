# 03: Reading toggle, pre-indexed dialogue turns, Word Help clustering, and Browser UI wiring

**What to build:** Move reading-hint toggling (`toggleReading()`), **Word Help** toggling (`setWordHelp()`), explicit `A:` / `B:` dialogue turn normalization, global word-help indexing, and trailing-punctuation clustering behind `createContextPractice` and `view()`, then switch the Browser UI end-to-end onto `contextPractice` and a pure `renderContextSession(cv)` template in one pass. Enforce cloze blank secrecy inside `setWordHelp()` even when a blank or punctuation index is passed directly, wire all Browser UI **Practice in Context** actions (`subjectDetails` Guru-button suppression, `Escape` closing **Word Help**, `beforeunload`, `popstate`, mutual teardown with `studySession`, and teardown on profile switch / sign-out / cloud refresh / cross-tab storage conflict), and migrate the **Word Help**, explicit dialogue, and end-to-end flow tests onto `createContextPractice` plus a lightweight markup helper.

**Blocked by:** 02: Question progression, Follow-up & Worked Example flow, and completion saving

**Status:** ready-for-agent

- [ ] `toggleReading()` flips `showReading` without clearing `selectedChoice`, `activeWordHelp`, or scores, and `view()` suppresses duplicate top-level `reading` whenever dialogue turns supply per-turn readings while exposing `reading` on **Pattern** examples when `showReading` is true.
- [ ] `setWordHelp(wordIndexOrNull)` toggles or sets `activeWordHelp` without altering `selectedChoice` or scores, and rejects indices targeting cloze blanks or punctuation tokens so cloze blanks never expose kana, romaji, or meanings.
- [ ] `view()` projects pre-indexed `dialogue` turns and `tokens` (`word`, `blank`, `punct`) with global `wordIndex`, `active` flag, and `trailingPunct` attached (`。`, `、`, `！`, `？`, `.`, `,`, `!`, `?`), plus `wordHelp: { available, activeWord }`.
- [ ] Browser UI instantiates `contextPractice` via `createContextPractice`, delegates open/choose/follow-up/reading/word-help/next/exit actions to it, renders `renderContextSession(cv)` purely from `view()` (preserving existing DOM selectors, `data-action`, `data-pack`, `data-word-index`, `aria-*` attributes, `.context-word-cluster`, and `.context-word-btn ...` classes), disables "Already know this · mark Guru" in `subjectDetails` via `!activeContextView()`, handles `Escape` for active **Word Help**, and tears down cleanly across `studySession` starts, guest profile switches, sign-out, cloud reload, and cross-tab conflicts.
- [ ] **Word Help**, explicit dialogue formatting, and end-to-end **Practice in Context** flow tests drive `createContextPractice` directly, using a shared lightweight render-markup helper (matching the **Study Session** render helper pattern) only for verifying HTML invariants (`A:` / `B:` turn DOM, `.context-word-cluster`, non-clickable cloze blanks, and long **Word Help** card markup) without `node:vm` flow-handler slicing.

## Review Follow-ups

- [ ] Pass `saveProfile: (next) => saveProfileRaw(next)` (not `updateProfile(next)`) into `createContextPractice` in the Browser UI so `'blocked'` is preserved rather than masked as `false` and having `next-context-question`'s generic save-failure toast overwrite the cloud-sync toast.
- [ ] Include `activeContextView()?.busy` in the Browser UI `bind()` `[data-action]` guard alongside `busy || sv?.busy` so clicks are blocked while a **Practice in Context** completion save is in flight.
- [ ] Deduplicate the busy and cloud-sync guard shared by `beginContextPractice` and `startStudySession` in the Browser UI, drop the unneeded `CONTEXT_PACK_META` import/default (`contextPractice.open` already defaults to Pack 1), and rename `nextContextPack` in `renderStudySession` to `nextGrammarPack` (per `GLOSSARY.md` **Grammar Pack**: _Avoid_: Context pack).

## Comments

- **2026-12-05 (Code Review):** Flagged `'blocked'` adapter masking via `updateProfile`, missing `activeContextView()?.busy` guard in `bind()`, duplicated busy/sync guard across session starters, unused `CONTEXT_PACK_META` import, and `nextContextPack` glossary naming drift.
