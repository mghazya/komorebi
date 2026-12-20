# Komorebi — Collaboration & Release Log

## Practice in Context: Beginner Packs 1–10, Explicit Dialogue Formatting & Tap-to-Read Word Help

### Release Status
- **Overall Status**: **LIVE** (Verified on production GitHub Pages)
- **Live Production URL**: [https://mghazya.github.io/komorebi/](https://mghazya.github.io/komorebi/) · Pilot: [https://mghazya.github.io/komorebi/grammar.html](https://mghazya.github.io/komorebi/grammar.html)
- **Live Asset Version Tag**: `?v=20261220-grammar-pilot`
- **Release Date**: 2026-12-20

---

### Releases & Merge Commits

1. **Pull Request #12: Beginner Packs 5–7 Release**
   - **PR**: [#12](https://github.com/mghazya/komorebi/pull/12)
   - **Branch**: `feat/practice-in-context-packs-5-7`
   - **Merge Commit**: [`c4ef262eddfe24a511eaef18629928c1b23abe90`](https://github.com/mghazya/komorebi/commit/c4ef262eddfe24a511eaef18629928c1b23abe90)
   - **Deployment Run**: GitHub Actions run `42341841442` (completed / success)
   - **Content Included**:
     - Beginner Pack 5: Actions (`で`), Accompaniment (`と`), Movement Origin (`から`)
     - Beginner Pack 6: Specific Time (`に`), Time/Space Span (`から…まで`), Polite Past (`〜ました / 〜ませんでした`)
     - Beginner Pack 7: Adjective Modifiers & Predicates (`い-adjectives`), Negative Forms (`〜くないです`), Clause Contrast (`…ですが、…`)
     - Family-reviewed Pack 7 revisions:
       - Room sentence: `この部屋は小さいですが、明るいです。` with contrast distractors `This room is small, but dark.` and `This room is large, but bright.`
       - Hotel sentence (follow-up): `このホテルは古いですが、きれいです。` with contrast distractors `This hotel is old, but dirty.` and `This hotel is new, but clean.`

2. **Pull Request #13: Tap-to-Read Word Help Across Packs 1–7**
   - **PR**: [#13](https://github.com/mghazya/komorebi/pull/13)
   - **Branch**: `feat/tap-to-read-word-help`
   - **Merge Commit**: [`9a542f737071bec4227139612cfe9c928b06cb7c`](https://github.com/mghazya/komorebi/commit/9a542f737071bec4227139612cfe9c928b06cb7c)
   - **Deployment Run**: GitHub Actions run `42342267856` (completed / success)
   - **Features & Fixes Included**:
     - Interactive word buttons across all primary and fresh follow-up sentences in Packs 1–7.
     - Context-specific kana, romaji, and short English glosses (reviewed word boundaries, compound kanji like `入り口`, contextual particles like `は` /wa/ and `を` /o/).
     - Stable inline word-help tray above choices, preventing choice displacement or layout jumping.
     - Answer selection preservation: opening or closing word help does not clear or reset selected choices.
     - Hidden cloze blanks: `（　）` rendered as non-interactive spans with zero answer leaking.
     - Responsive mobile layout verified at 360px viewport width and 200% font zoom (WCAG 1.4.4).
     - Full test suite passing (35 tests) and automated mechanical validation passing.

3. **Pull Request #14: Structural Validator Invariants & Populated SRS Regression Guard**
   - **PR**: [#14](https://github.com/mghazya/komorebi/pull/14)
   - **Branch**: `fix/validator-structural-invariants`
   - **Merge Commit**: [`84f6de3`](https://github.com/mghazya/komorebi/commit/84f6de3)
   - **Features & Fixes Included**:
     - Clarified `structurallyValidatedPacks` vs `skippedFromRegeneration` in `scripts/validate-context-packs.mjs` so approval status never bypasses structural checks.
     - Added regression tests for missing follow-ups, non-affirming choice feedback, unvaried answer keys, and populated 9-stage SRS progress invariance.

4. **Pull Request #15: Beginner Packs 8–10 & Explicit `A:` / `B:` Dialogue Formatting**
   - **PR**: [#15](https://github.com/mghazya/komorebi/pull/15)
   - **Branch**: `feat/practice-in-context-packs-8-10`
   - **Merge Commit**: [`2cb74f279ca29a804eb84589f256b520e77d9ccf`](https://github.com/mghazya/komorebi/commit/2cb74f279ca29a804eb84589f256b520e77d9ccf)
   - **Deployment Run**: [GitHub Actions run `42572515816`](https://github.com/mghazya/komorebi/actions/runs/42572515816) (completed / success)
   - **Content & Features Included**:
     - Beginner Pack 8: Everyday Questions — `何 (なん) ですか`, `どこですか`, `だれですか`
     - Beginner Pack 9: Wants, Likes & Subject Markers — `ほしいです / ほしくないです`, `好きです / 嫌いです`, Target `が` vs. Action `を`
     - Beginner Pack 10: Means of Travel (`で`), Non-Exhaustive Listing (`や`), Conversational Particles (`よ` informing vs. `ね` seeking agreement)
     - Explicit speaker-turn structure (`dialogue: [{ speaker: "A", ... }, { speaker: "B", ... }]`) across all conversational exercises and follow-ups in Packs 8 and 10, validated mechanically in `context.mjs` and `scripts/validate-context-packs.mjs` without render-time punctuation guessing.
     - Responsive two-column speaker layout (`A:` and `B:` on separate lines, visually distinct from boxed `A` / `B` / `C` choice badges, with `.context-word-cluster` keeping trailing punctuation attached on narrow screens).
     - Full test suite passing (38 tests) and all 10 packs mechanically validated.

---

### Production Verification Evidence (Live Site)

All checks executed against `https://mghazya.github.io/komorebi/` using automated headless Chrome with an isolated, disposable guest profile:

1. **Asset Version Loading**:
   - `index.html` loads `<script src="./app.mjs?v=20261107-context-word-help">` and `<link href="./style.css?v=20261107-context-word-help">`.
   - 0 console errors recorded.
2. **Dashboard Pack Accessibility**:
   - All 7 Beginner Packs open cleanly from the dashboard (`pack:beginner-1` through `pack:beginner-7`).
3. **Tap-to-Read Interaction**:
   - Tapping `ふじ山` displays kana `ふじさん`, romaji `fujisan`, meaning `Mt. Fuji`.
   - Tapping particle `は` displays kana `わ`, romaji `wa`, meaning `topic marker`.
   - Close button `✕` restores the idle tray prompt without modifying the question state.
4. **Cloze Blank Secrecy**:
   - Verified on `ふじ山は（　）山です。`: `（　）` is a non-clickable text span, contains no word-help button, and does not leak the missing word (`高い`).
5. **Wrong-Answer Branching & Answer State Preservation**:
   - Deliberately choosing an incorrect answer renders explanatory feedback and unlocks "Try follow-up question".
   - Tapping word help while an answer is selected preserves the selected state (`aria-pressed="true"`, `.is-incorrect`).
   - Clicking follow-up opens a fresh sentence (`川の近くに（　）木があります。`), verifying distinct sentence requirement.
6. **SRS Schedule Invariance**:
   - Profile progress snapshot comparison before and after practice confirmed 0 changes to radical, kanji, or vocabulary SRS stages or review dates.
7. **Pack 7 Family-Reviewed Contrast Content**:
   - Live question confirmed: `この部屋は小さいですが、明るいです。` with three contrast choices testing both clauses.

---

### Verification Gap Closures (Populated SRS Invariance & Structural Validator Invariants)

1. **Populated SRS Invariance Verification (Live Production Check)**
   - **Environment**: Automated headless Chrome session against live production ([`https://mghazya.github.io/komorebi/`](https://mghazya.github.io/komorebi/)) using an isolated disposable user data directory (`--user-data-dir`). No real accounts modified.
   - **Populated Progress Profile**: Pre-seeded with 9 distinct items across all 9 SRS stages and varied review dates:
     - **Radicals**: `radical:barb` (stage 1 / Apprentice I, overdue by 3h), `radical:big` (stage 5 / Guru I, due in 48h), `radical:construction` (stage 9 / Burned, burned 90d ago)
     - **Kanji**: `kanji:上` (stage 2 / Apprentice II, due in 8h), `kanji:下` (stage 4 / Apprentice IV, due now), `kanji:大` (stage 7 / Master, due in 14d)
     - **Vocabulary**: `vocabulary:上` (stage 3 / Apprentice III, due in 24h), `vocabulary:大人` (stage 6 / Guru II, due in 7d), `vocabulary:一人` (stage 8 / Enlightened, due in 30d)
   - **Context Practice Run**:
     - Conducted word lookups on `ふじ山` and `は`.
     - Deliberately submitted an incorrect answer on Q1 (Choice A distractor) to trigger feedback and unlock follow-up.
     - Verified that tapping word help while an answer is selected preserves the selected choice state.
     - Opened the fresh follow-up question (`あの女の人は大人です。`), performed word lookup, and answered correctly.
     - Completed all remaining questions (Q2–Q6) to the "Practice complete" summary screen and returned to dashboard.
   - **Result**: `profile.contextPractice['pack:beginner-1']` was successfully recorded, while `profile.progress` was verified via deep equality against the initial populated snapshot: 100% byte-for-byte identical across all 9 items, stages, and review dates.
   - **Verification Script**: Added as automated runnable tool `scripts/verify-srs-isolation-populated.mjs`.

2. **Structural Validation of Live/Approved Packs (Validator Invariant Fix & Regression Tests)**
   - **Audit Finding**: `scripts/validate-context-packs.mjs` evaluates all packs in `CONTEXT_PACKS` unconditionally through `validateContextPack(rawPack)`. However, the return property `skippedApprovedPacks` created ambiguity by conflating "skipping content re-authoring/regeneration during batch runs" with "skipping validation".
   - **Clarification & Fix**:
     - Explicitly separated structural validation from authoring resumption: `structurallyValidatedPacks` now enumerates all packs validated, and `skippedFromRegeneration` replaces the ambiguous wording (with `skippedApprovedPacks` retained for backward compatibility).
     - Documented in code comments that mechanical checks are mandatory and universal across all packs regardless of approval status (`planned`, `draft`, `validated`, `reviewed`, `live`).
   - **Regression Suite**: Added regression tests in `tests/context-practice.test.mjs` verifying:
     - All 7 packs are unconditionally present in `structurallyValidatedPacks`.
     - Live pack with missing follow-up fails validation (`context-pack-1.json`).
     - Live pack with non-affirming choice feedback fails validation (`context-pack-5.json`).
     - Live pack with unvaried answer key distribution fails validation (`context-pack-7.json`).
     - Populated SRS progress invariance is verified in-memory across stages 1–9.
   - **PR**: Submitted in separate PR branch `fix/validator-structural-invariants`.

---

### Grammar Coverage Summary

- **Total JLPT N5 Grammar IDs**: 69
- **Total JLPT N5 Distinct Meanings Tracked**: 147
- **Distinct Patterns Taught Across Packs 1–10**: 30 patterns (60 primary + 60 fresh follow-up questions)
- **Renshuu N5 Meanings Taught & Live**: 35 meanings (100% live in production across Packs 1–10)
- **Flagged Items & Uncertainty Notes**: 11 items preserved in `data/context-coverage-checklist.json`

---

### Remaining Limitations & Next Steps

1. **Uncovered N5 Grammar Meanings**:
   - 112 of 147 tracked N5 meanings remain in `planned` status.
   - Proposed next batch (Packs 11–13) prepared in prerequisite order for review before authoring.
2. **Flagged Items Awaiting Future Design**:
   - Overlapping direction particles (`へ` vs `に`): requires dedicated contrast notes before introducing `へ`.
   - Register-sensitive items (`わ`, abusive `が` 462#3): requires native language review or omission from beginner family content.
   - Polite past negative (`ではありませんでした` 743#2): ready to pair with negative noun/な-adjective state review in Pack 11.

## 2026-11-17 — Codex Pack 1 grammar-review implementation & Antigravity integration (local only)

Implemented in Codex branch `codex/grammar-review-pilot` (`e60bb50`) and integrated into `feat/grammar-review-pilot` from `1b788af` (prior uncommitted proposal saved separately on `docs/grammar-review-pilot-proposal` at `1e5be46`). See `docs/CODEX_GRAMMAR_PILOT_HANDOFF.md` for the separate append-only event-store architecture and `docs/CONTINUING_GRAMMAR_PATH.md` for the continuing Packs 11–14 + review-bank expansion plan.

- **Antigravity integration refinements**:
  - Added full-sentence `"Show reading"` / `"Hide reading"` toggle (`q.reading` and `workedExample.reading`) to `grammar-app.mjs` and `grammar.css`.
  - Removed redundant double cloud `store.append` round-trip on final question completion in `grammar-app.mjs`.
  - Expanded `docs/CONTINUING_GRAMMAR_PATH.md` with prerequisite-ordered Packs 11–14 (explicitly teaching `て-form` before `〜て下さい` / `〜ています` and separating ongoing action `16#2` from resulting state `16#1`) alongside batched 6-variant bank expansion for Packs 2–10.
- **Verified locally & against hosted Supabase (2026-12-20)**:
  - `node --test tests/*.test.mjs`: **52/52 pass**.
  - `node scripts/validate-context-packs.mjs`: all 10 existing packs pass.
  - `scripts/verify-grammar-pilot.mjs` against `http://127.0.0.1:8083`: all **16/16** Chromium checks pass.
  - `scripts/verify-grammar-sql.mjs` (PGlite PostgreSQL): all **10/10** SQL/RLS checks pass.
  - `scripts/verify-grammar-cloud-live.mjs` (`runTag: "stg-mxvezlqh"`, saved in `docs/verification/grammar-cloud-live.json`): all **10/10** hosted Supabase checks pass using isolated disposable test accounts (anonymous RPC denial, direct table overwrite denial, `append_grammar_events` sync, duplicate replay server no-op, offline outbox reload survival, two-device concurrent/offline merge, live `PT409` CAS conflict, RLS cross-account isolation, account-switch guard, and 100% untouched core `learner_progress`).
  - Applied unified release asset tag `?v=20261220-grammar-pilot` across all changed/new browser modules (`index.html`, `app.mjs`, `grammar.html`, `grammar-app.mjs`, `grammar-store.mjs`).
- **Production Release & Live Verification (2026-12-20)**:
  - **PR**: [#19](https://github.com/mghazya/komorebi/pull/19) (`feat/grammar-review-pilot` → `main`)
  - **Merge Commit**: [`7df35aab870ffb68b6034899c17a12afbae5540c`](https://github.com/mghazya/komorebi/commit/7df35aab870ffb68b6034899c17a12afbae5540c)
  - **GitHub Pages Deployment Run**: [Run `50588542364`](https://github.com/mghazya/komorebi/actions/runs/50588542364) (`completed` / `success`)
  - **Test Suite on `main`**: **171/171 pass** (`npm test`) and `npm run verify` passes.
  - **Live Production Disposable-Profile Smoke Test**: Verified `https://mghazya.github.io/komorebi/` and `https://mghazya.github.io/komorebi/grammar.html` serve `?v=20261220-grammar-pilot` with `0` console errors; dashboard link navigates to `./grammar.html`; Pack 1's 3 patterns enroll cleanly; `"Show reading"` toggle, tap-to-read word help, fresh follow-up on wrong answer, and inert `<span>` cloze blanks work live; pre-seeded 9-stage core SRS `profile.progress` remained 100% byte-for-byte unchanged.
- **Next Planned Tasks (Post-Pilot)**:
  - Gather learner feedback from the live Pack 1 grammar-review pilot.
  - Implement Track A (expand Packs 2–10 review banks in 3 batches) alongside Track B (Packs 11–14 in prerequisite order + dashboard readiness recommendation) per `docs/CONTINUING_GRAMMAR_PATH.md`.
