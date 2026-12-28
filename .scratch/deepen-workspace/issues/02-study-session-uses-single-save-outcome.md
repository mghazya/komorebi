# 02: Study Session trusts the Profile Store's save outcome

**What to build:** Study Session stops interpreting save results itself. It reads the Profile Store's single outcome `{ok, blocked, stale, notice}` directly, treats `stale` as "discard silently", and keeps only the tokens that guard its own lifecycle. The unused `epoch` guard is deleted. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (section "Study Session and Practice in Context").

**Blocked by:** 01 (Profile Store reports every save with one outcome)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] Study Session no longer contains its own save-result normalisation function or its own "blocked" notice constant. It reads `ok`, `blocked`, `stale` and `notice` from the save adapter's result.
- [x] Its default save adapter returns `{ok:true, blocked:false, stale:false, notice:null}`.
- [x] The post-save comparison of profile owner ids is removed. Staleness is decided by:
  - a `stale:true` outcome, or
  - the session token having changed during the await (session replaced or ended).
- [x] The active-save token stays, so only the latest save releases `busy`.
- [x] A stale save returns the uniform outcome with `stale:true`. It does not roll back, shows no notice, and sends no extra change notification.
- [x] A non-stale failure still restores the pre-save snapshot and reports `saveFailed`. The notice comes from the outcome, falling back to the existing failure text. A blocked outcome uses the outcome's notice.
- [x] `epoch` is removed. `reset()` is removed, and every caller and test uses `leave({force:true})`. That must leave the same clean state reset produced: no session, `busy` false, and any in-flight save ignored when it resolves.
- [x] Every test fake that returns `true`, `false` or `'blocked'` returns an object outcome instead.
- [x] Owner-change-mid-save tests are rewritten. They now use either a fake save that resolves `{stale:true}` or a forced leave during the save.
- [x] The existing uniform-outcome-keys assertion still passes.
- [x] `npm test` and `npm run verify` pass.

**Notes for the implementer:**
- Production never calls Study Session's `reset()`. The owner-change hook tears sessions down with a forced leave.
- Before deleting `reset()`, compare what it clears with what forced leave clears. If reset clears state that forced leave intentionally keeps (for example the resumable **Review**), do not guess: record the difference under `## Comments` and keep forced leave's current behaviour.

## Comments

- Implemented in commit `793029b` (`Read single save outcome in Study Session and remove reset/epoch`) with code-review cleanup in `ebf1b60` (`Deduplicate busy release in Study Session and SAVE_OK in review-flow tests`).
- **`reset()` vs `leave({ force: true })` comparison:** `reset()` incremented `epoch` (removed), unconditionally incremented `activeSaveToken`, set `busy = false`, incremented `sessionToken`, and set `session = null` without calling `writeReviewCheckpoint()`. `leave({ force: true })` leaves the same clean in-memory state (`session = null`, `busy = false`, `sessionToken` incremented, and `activeSaveToken` incremented whenever `busy` was true so any in-flight save is ignored when it resolves) while calling `writeReviewCheckpoint()` so an in-progress **Review** remains resumable in `reviewStore`. Kept `leave({ force: true })`'s existing checkpointing behaviour.
- Revision 1 implemented in commit `7c3201d` (`Trust Profile Store save outcome directly in Study Session`): removed defensive save-outcome normalisation, introduced frozen `DEFAULT_SAVE_OK` and `THROWN_SAVE_OUTCOME`, and documented the `saveProfile` adapter contract in the module header comment.

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **Remove the save-outcome normalisation that crept back in.** Study Session's save path derives `ok`, `blocked`, `stale` and `notice` defensively again. That block is a copy of the one in Practice in Context, and spec decision Q1 says the Profile Store is the only source of the shape, so delete it.
  - Read `ok`, `blocked`, `stale` and `notice` directly from the save adapter's result.
  - Keep one frozen module-level success outcome for the default adapter.
  - Keep one place that turns a thrown save into `{ok:false, blocked:false, stale:false, notice:null}`.
  - Remove the other repeated `{ ok, blocked: false, stale: false, notice: null }` literals.
- [x] State the adapter contract in the module's header comment, next to the other constructor options: the save adapter always resolves to the four-key outcome.
- [x] Existing tests keep passing unchanged in intent.

_Source: Standards review, Duplicated Code (the save-outcome normalisation is copied in Study Session and Practice in Context)._
