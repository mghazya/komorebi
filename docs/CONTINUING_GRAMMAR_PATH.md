# Continuing grammar alongside kanji growth

User requirement, 17 November 2026: finishing Beginner Pack 10 must not mean finishing the course. Continue building from the available Renshuu taxonomy/material inventory, and keep grammar learning and review active alongside kanji growth.

## Current implementation versus intended course

- Published content currently ends at Pack 10: 30 patterns, 35 of 147 tracked N5 meaning entries. This is an authored-content boundary, not a graduation milestone.
- The local Pack 1 pilot adds scheduled review and a finite variant bank. It does not implement curriculum continuation or progression recommendations yet.
- The Renshuu export is a planning resource, not a ready-to-publish, pedagogically ordered question bank. Earlier inventory found 760 grammar rows / 714 unique IDs, including duplicate/split senses. Keep provenance and author original public content.

## Required product direction

1. Two continuing activities: **Review familiar grammar** and **Learn the next grammar**. Finishing a pack leaves it available for free practice and schedules its supported patterns for review. It is not removed or labelled mastered.
2. Introduce Packs 11 onward in prerequisite order, then plan later N5/N4/etc coverage against the audited taxonomy. Do not imply every JLPT tag or exported sense is already verified or published.
3. Use kanji/vocabulary growth to improve recommendations and sentence selection, not to force a one-pack-per-WaniKani-level mapping. WaniKani levels and grammar levels are not equivalent.
4. Read the learner's existing subject progress without writing it. Prefer sentences whose vocabulary/kanji the learner has learned; give kana/word help for new words. Treat unseen, learning and Guru+ as readiness signals, not proof of reading comprehension. Define/test the exact readiness heuristic before implementing it.
5. Grammar prerequisites remain the main teaching sequence. Kanji is a soft recommendation signal: kana-friendly grammar should remain available to learners whose kanji progress is slower. Offer a clear manual choice of available lessons.
6. As new kanji/vocabulary become familiar, bring them into NEW contexts for previously learned grammar. Retest grammar transfer rather than simply repeat memorised translations. Keep original question IDs stable; introduce new IDs for meaningfully new variants.
7. Never equate a finished pack or a high aggregate score with mastery. Grammar has independent review dates; grammar answers must not advance or demote core kanji/radical/vocabulary SRS or unlock WaniKani levels.
8. The dashboard should surface both core reviews and grammar reviews, plus one manageable next-lesson recommendation. Avoid adding an unlimited queue or automatically enrolling the learner in every newly published pattern.
9. Finite banks must rotate honestly. Do not claim unlimited fresh questions or live generation. Expand and review banks; test understanding through varied settings, structures and eventually additional suitable exercise types.
10. At the end of currently published content, say: **“You’ve practised all currently available packs. Keep reviewing; more lessons are being added.”** Show a real next pack only when published. Never show fake future lessons or claim the entire course is complete.

## Next implementation sequence for Antigravity

- Finish the existing Pack 1 pilot staging checks/user trial and release it when authorised.
- Design the dashboard's combined learning path and the read-only kanji/vocabulary readiness mapping; document curriculum prerequisites and handling of missing subject links.
- Expand scheduled grammar reviews/variant banks in batches while also resuming new-pack authoring. Packs 11–13 are no longer to be treated as indefinitely blocked until every old pack has a full review bank. Start their proposal/content review after the pilot's design is validated, keeping runtime and content PRs separate.
- First end-to-end continuation milestone: learner completes Pack 10 → receives a real available next grammar recommendation (once Pack 11 is published) → older grammar still appears when due → new vocabulary can be used in suitable variants → core SRS remains unchanged.
- Do not publish unreviewed material or implement all 714 IDs in one uncontrolled batch. Track planned/authored/validated/reviewed/live separately.

## Acceptance scenarios for the continuation work

- Pack 10 completion does not remove old packs or mark the whole course mastered.
- Published next lesson is recommended based on grammar prerequisites; an unpublished next lesson is not offered.
- Growing kanji/vocabulary familiarity changes eligible recommended contexts without mutating core progress.
- Low-kanji learners still have kana-supported next lessons and useful grammar reviews.
- Previous grammar becomes due independently of current kanji level.
- Manual free practice does not change either SRS schedule.
- Repeating a recognised sentence is labelled honestly; exposure history survives sync and reload.
- Existing completion history, guest/cloud identities, backups, and account-switch safeguards remain preserved.

This document records the new product requirement and roadmap. The continuation features above are not yet implemented or deployed.

---

## Planned Curriculum & Review-Bank Expansion Sequence (Post-Pilot)

After the Pack 1 pilot is verified on staging and released, continuing work proceeds on **two parallel tracks** (keeping runtime/UI PRs separate from content PRs, and keeping grammar schedules 100% independent of kanji/vocabulary/radical SRS):

### Track A — Review-Bank Expansion for Existing Packs 2–10
Expand each existing pattern from 2 primary + 2 follow-up variants to **6 primary (3 comprehension + 3 cloze) + 6 paired follow-up variants** (with full kana/romaji/meaning word help and a `"Show reading"` toggle):
- **Batch A**: Packs 2–4 (9 patterns, +24 sentences per pack = +72 reviewed sentences)
- **Batch B**: Packs 5–7 (9 patterns, +72 reviewed sentences)
- **Batch C**: Packs 8–10 (9 patterns, +72 reviewed sentences, preserving explicit `A:` / `B:` dialogue turns)

### Track B — Continuing Grammar Lessons (Packs 11–14, Prerequisite Order)
Each new pack uses familiar Level 1–2 kanji/vocabulary (`山`, `川`, `人`, `大人`, `入り口`, `入る`, `上げる`, `下げる`, `大きい`, `一`–`十`) in natural contexts, provides **full kana readings + tap-to-read word help** for any new/higher-level words, and only recommends lessons whose grammar prerequisites are met:

1. **Beginner Pack 11 (`pack:beginner-11`) — Past Negative States, Linked Descriptions & Degree**
   - *Prerequisites*: `でした` (Pack 3), `〜くないです` / `〜ではありません` (Packs 7 & 9), `い`-adjectives (Pack 7).
   - *Patterns*:
     - `grammar:deshita-negative`: `[Noun / な-Adjective] ではありませんでした` (`renshuu:743#2`) — completes the polite copula table.
     - `grammar:adjective-linking-kute-de`: `[い-Adj] くて / [な-Adj・Noun] で` (`renshuu:739#1`, `renshuu:112#6`) — linking multiple descriptions.
     - `grammar:amari-nai`: `あまり 〜ないです / 〜ません` (`renshuu:463#1`) — expressing "not very / not much."
2. **Beginner Pack 12 (`pack:beginner-12`) — Action Desires & Polite Invitations**
   - *Prerequisites*: `〜ます / 〜ません` stems (Pack 4), `がほしいです` (Pack 9), `A:` / `B:` dialogues (Packs 8 & 10).
   - *Patterns*:
     - `grammar:tai-desu`: `[Verb ます-stem] たいです / たくないです` (`renshuu:5#1`) — action desire contrasted with object desire `ほしい`.
     - `grammar:mashou`: `[Verb ます-stem] ましょう` (`renshuu:337#1`, distinguished from offer `ましょうか` `337#2`).
     - `grammar:masen-ka-invitation`: `[Verb ます-stem] ませんか` (`renshuu:338#1`) — polite invitations in `A:` / `B:` exchanges.
3. **Beginner Pack 13 (`pack:beginner-13`) — Verb て-Form Foundation, Polite Requests & Ongoing Actions**
   - *Prerequisites*: Polite verbs (Pack 4), noun requests `を下さい` (Pack 2), origin `から` (Pack 5).
   - *Patterns*:
     - `grammar:te-form-foundation`: Explicit `て-form` formation & sequence `Aて、B` (`renshuu:101#2`) using familiar Level 1 verbs (`入って`, `上げて`, `下げて`, `行って`) so `て-form` is taught before it is used.
     - `grammar:te-kudasai`: `[Verb て-form] 下さい (ください)` (`renshuu:332#1`) — polite action requests.
     - `grammar:te-imasu-progressive`: `[Verb て-form] います` (**ongoing action in progress only**, `renshuu:16#2`).
4. **Beginner Pack 14 (`pack:beginner-14`) — Resulting States, Reasons & Permission** *(follows Pack 13)*
   - *Prerequisites*: `て-form` & `〜ています` progressive (Pack 13), `から` origin (Pack 5).
   - *Patterns*:
     - `grammar:te-imasu-state`: `[Verb て-form] います` (**resulting state only**, `renshuu:16#1`) — explicitly separated from and contrasted with ongoing actions (`16#2`).
     - `grammar:kara-reason`: `[Clause A] から、[Clause B]` (`renshuu:99#1`) — giving reasons, contrasted with origin `から` (`99#2`).
     - `grammar:te-mo-ii`: `[Verb て-form] もいいですか` (`renshuu:18#1`) — asking/granting permission.

### Dashboard Readiness Heuristic (Planned Design Target)
- **Read-Only Subject Signal**: Read `profile.progress` (`radical:*`, `kanji:*`, `vocabulary:*`) without mutating it.
- **Variant Scoring**: Prefer sentences whose linked `subjectIds` are at Guru+ (`stage >= 5`) or currently learning (`stage >= 1`), while always keeping kana-supported variants available so learners with slower kanji progression still have full access to next grammar lessons and reviews.
