# 18: A paused Review checkpoint is saved for the learner who owns it

**What to build:** A pre-existing bug, found during the code review on 2026-12-23. It is not caused by this work, but it sits in the same flow.

When the owner changes during an in-progress **Review** (signing in or out of a **Cloud Account**, switching **Guest Profile**, or another tab), the Workspace Shell tears the session down with a forced leave. Leaving writes the paused Review checkpoint using the *current* Learner Profile id, which by then is already the **new** owner. The new learner can then be offered to resume someone else's Review, and the original learner loses their checkpoint.

After this ticket, the checkpoint is always saved for the learner who started the Review. See the spec: `.scratch/deepen-workspace/spec.md` (Study Session and the owner-change flow).

**Blocked by:** 02 and 06 (their Revision 1, because they touch Study Session)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] Study Session records the Learner Profile id when a session starts, including when a paused Review is resumed. The Review checkpoint is written under that recorded id, never under the owner current at leave time.
- [x] Offering a resumable Review still only shows a checkpoint to the Learner Profile that owns it.
- [x] A Study Session test covers this scenario:
  1. Start a Review as Learner Profile A and answer at least one Subject.
  2. Switch the owner to B the way the owner-change hook does (forced leave after the profile changes).

  Expected:
  - the checkpoint is stored for A;
  - B is offered no resumable Review;
  - switching back to A offers the resume.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Implemented in commit `a491339` (`Save Review checkpoints under the session owner's Learner Profile id`): Study Session records `profileId` when starting or resuming a session, writes Review checkpoints and evicts completed checkpoints under `session.profileId`, and adds a regression test covering owner switch before forced leave on both initial and resumed Reviews. `npm test` (214/214 passing) and `npm run verify` (`ok: true`) pass.
