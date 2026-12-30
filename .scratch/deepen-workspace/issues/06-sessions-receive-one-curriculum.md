# 06: Study Session and Practice in Context receive one Curriculum

**What to build:** Both session modules receive the **Curriculum** through one accessor instead of three loose getters, and ask it for Subjects, lookups and the learner's level. Study Session no longer recomputes the learner level from raw items and level options. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (sections "Study Session and Practice in Context" and "Curriculum").

**Blocked by:** 02 (Study Session trusts the save outcome), 03 (Practice in Context trusts the save outcome), 05 (One Curriculum object). Tickets 02 and 03 edit the same modules, so this ticket waits to avoid merge conflicts.

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] Study Session's constructor takes `getCurriculum` (a function returning the current Curriculum) instead of the item-list, item-lookup and level-options getters. A single accessor is used because the entry module replaces the empty Curriculum once at startup.
- [x] Study Session uses `subjects`, `get(id)` and `learnerLevel(profile)` from the Curriculum. No direct call that recomputes the learner level from items and level options remains in Study Session.
- [x] Practice in Context's constructor takes `getCurriculum` instead of the item-lookup getter, and uses it to resolve linked **Subjects** of a **Pattern**.
- [x] Learning Engine aggregate functions keep receiving `curriculum.subjects`. Do not wrap them in the Curriculum.
- [x] The entry module passes `getCurriculum` to both sessions, and the old getter options are gone.
- [x] The session test harnesses build fixture Curricula with `createCurriculum` instead of raw getter arrays. Every existing behaviour test passes unchanged in intent.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Implemented in `367a2e0` (follow-up review fix in `4fc03ad`). Both Study Session and Practice in Context now receive `getCurriculum`, test harnesses use `createCurriculum`, and all 166 tests plus `npm run verify` pass.
- Revision 1 implemented in `c768b67`. Renamed Study Session locals holding Curriculum Subjects (`sourceItems` -> `sourceSubjects`, `item` -> `subject`, `itemId` -> `subjectId`, `sItem` -> `lessonSubject`) and the `start()` option `items` -> `subjects` across `study-session.mjs`, `workspace-shell.mjs`, and the test suites. All 210 tests plus `npm run verify` pass.

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **Use glossary naming in the code this work rewrote.** Subjects are not called "items" (glossary: **Subject**, _Avoid: Item_).
  - Rename the Study Session locals that hold Curriculum Subjects (for example `sourceItems`, and `item` when it comes from `curriculum.get`) to Subject terms.
  - Rename Study Session's start option `items` to `subjects`, and update the Workspace Shell's Free Practice start and the tests.
  - Do NOT rename Learning Engine parameters, stored Learner Profile fields, or code this work did not touch.

_Source: Standards review, glossary naming._
