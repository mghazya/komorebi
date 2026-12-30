# 16: Workspace Projection for every screen, the busy cover, and a three-line render

**What to build:** Every screen comes from the Workspace Projection, including the busy cover:
- the active **Study Session**;
- the active **Practice in Context**;
- the Guide;
- Settings, with the **Review Reminder** panel;
- the workspace chrome.

The pure view module renders the whole page from the projection, and render becomes: snapshot → project → render page. The last source-reading tests over the entry module are replaced by projection tests. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (section "Workspace Projection").

**Blocked by:** 08 (Review Reminder module), 15 (Projection for dashboard and library)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] `projectWorkspace(snapshot)` returns `{screen, props, bodyClasses, busy}` for every state:
  - an active Study Session, with the draft answer, `canMarkKnown`, and `nextGrammarPack` offered when a **Review** is complete;
  - an active Practice in Context;
  - the dashboard, the Study Library and the Guide;
  - Settings, including the unknown-progress count and the Review Reminder panel props;
  - workspace chrome props: due Reviews, level, profile name, account banner, failed levels;
  - the body classes for quiz, Review and Lesson;
  - `busy` as `{message}` or `null`.
- [x] The snapshot gains the Review Reminder view, the aggregated busy value and the draft answer.
- [x] The pure view module gains:
  - `renderPage(projection, {resolveImage, resolveSubject, resolveStatus})`, which picks the screen renderer, wraps it in the workspace chrome, and includes the busy cover when `busy` is set;
  - a busy-cover renderer.
- [x] The pure view module's existing rule (no DOM globals, no controller imports) still passes.
- [x] Render in the entry module is only:
  1. read the draft answer from the DOM;
  2. build the snapshot;
  3. project;
  4. render the page into the app root;
  5. apply the body classes;
  6. restore the cursor.
- [x] The entry module's separate busy-cover sync is deleted. Busy changes re-render through the change hooks.
- [x] The busy cover still looks and behaves as today: overlay, status role and message. Check the stylesheet now that the cover sits inside the app root.
- [x] The Practice in Context tests that read the entry module's source text are replaced by a projection test: a completed Review offers the next Grammar Pack taken from the catalog, and a different catalog offers a different pack. This includes the slice of the body of `render`, and the assertion that the entry module contains no hard-coded pack id.
- [x] No test reads the entry module's source text any more.
- [x] Workspace Projection tests cover:
  - screen selection for every state above;
  - the busy cover present if and only if busy;
  - the settings unknown-progress count;
  - Review Reminder panel props;
  - body classes.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Implemented in commit `25a0825` (`Project all workspace screens and busy cover, simplify render, and remove app.mjs source tests`) with code-review follow-up in commit `571d6b0` (`Address code-review feedback: guard busy message and use screen renderer map in renderPage`).
- Verified `.busy-cover` in `style.css` (`position: fixed; inset: 0; z-index: 80`) with no stacking/containing-block rules on `#app`.
- `npm test` (208/208 passing) and `npm run verify` (`ok: true`) pass.
- Revision 1 implemented in commit `b69b71b` (`Use curriculum.statusOf().passed for canMarkKnown in projection and Subject modal`): replaced `hasPassed` in `workspace-projection.mjs` and `app.mjs` with `curriculum.statusOf(subject, profile, now).passed` and removed both unused `hasPassed` imports. `npm test` (213/213 passing) and `npm run verify` (`ok: true`) pass.

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **Decide "has this Subject passed?" one way:** `curriculum.statusOf(subject, profile, now).passed`, which the Workspace Shell's Guru guard already uses.
  - Replace `hasPassed(profile.progress[id])` in the projection's `canMarkKnown` and in the entry module's Subject modal.
  - Remove the `hasPassed` imports that are no longer used.
- [x] Tests keep their intent; for example, `canMarkKnown` is false for a passed Subject.

_Source: Standards review, Duplicated Code (one rule, two implementations)._
