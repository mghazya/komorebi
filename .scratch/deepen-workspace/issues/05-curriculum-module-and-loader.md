# 05: One Curriculum object, built by a pure constructor and returned by the loader

**What to build:** The app's **Curriculum** becomes one immutable object. It is built by a pure constructor and returned by the loader with radical images already loaded and sanitised. The entry module no longer holds a Subject list, an id map, level metadata, an image cache or the helpers derived from them; it asks the Curriculum.

This ticket also retires the source-reading check that "startup loads no **Grammar Pack**", replacing it with a behavioural test. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (section "Curriculum").

**Blocked by:** None (can start immediately)

**Status:** resolved

**Before you start:** Read the spec and the glossary (the term **Curriculum** is defined there). Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] The Curriculum module exports a pure `createCurriculum(data)` that returns a frozen object with:
  - `subjects`, `get(id)`;
  - `availableLevels`, `loadedLevels`, `failedLevels`, `counts`, `knownIds`, `warnings`, `datasetVersion`;
  - `levelOptions` (the `{levels, loadedLevels}` shape the Learning Engine expects);
  - `learnerLevel(profile)`, `statusOf(subject, profile, now)`, `nextLevelAfter(level)`;
  - `resolveImage(path)`, which returns a data URL or `null`.
- [x] `learnerLevel` and `statusOf` delegate to the existing Learning Engine functions (`statusOf` uses the learner's level as the max level), so results are identical to today.
- [x] `loadCurriculum({fetch, digest, concurrency})` keeps today's manifest, level and integrity behaviour. It then fetches and sanitises every radical SVG (an unsafe or failed image becomes `null`) and returns a Curriculum built by `createCurriculum`.
- [x] The entry module starts with an empty Curriculum, so nothing needs null checks before load, and replaces it once after loading. Its Subject list, id map, image cache, image-loading function and derived helpers are replaced by Curriculum calls: item lookup, level options, current level, status and next level.
- [x] In this ticket, the sessions still receive their existing getters, now backed by the current Curriculum. Ticket 06 changes that.
- [x] New Curriculum tests, using a fake `fetch` and `digest`, cover:
  - a level failing its integrity check is listed in `failedLevels` while the other levels load;
  - a duplicate Subject id is skipped;
  - an unsafe SVG resolves to `null`;
  - `get`, `nextLevelAfter`, `learnerLevel` and `statusOf` agree with the Learning Engine on a fixture.
- [x] The Grammar Pack validator script no longer reads the entry module's source text, and its startup-slice check is deleted.
- [x] The Practice in Context test that slices the entry module's startup code is deleted. It is replaced by a behavioural test: constructing Practice in Context and reading its catalog performs no Grammar Pack fetch, checked with a recording fake loader or fetch.
- [x] If a test only copied the entry module into a temp fixture for the validator, remove that copy too.
- [x] The other source-reading assertions, over the body of `render`, stay until ticket 16.
- [x] `npm test` and `npm run verify` pass. The new module ships automatically because the entry module imports it statically (ADR-0001).

## Comments

- Implemented in commit `14448eb` (code review cleanup in `88bc0ec`). All 164 tests and `npm run verify` pass.
- Revision 1 implemented in commit `e7b9061` (code review cleanup in `7eca5df`). All 210 tests and `npm run verify` pass.

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **Rename `datasetVersion` to `version` on the Curriculum object.** The glossary lists *dataset* as a term to avoid for **Curriculum**.
  - The manifest's JSON key stays `datasetVersion`; only the domain object's field changes.
  - Update callers and tests.
- [x] **Remove `levelOptions` from the Curriculum's returned interface.** No production code reads it. Keep it as an internal value used by `learnerLevel`, and update the tests that read it.
- [x] **Make `knownIds` read-only.** Today it is a plain `Set` inside the frozen object, so callers can add to it.
  - Expose a read-only view instead: a frozen object with `has(id)`, `size` and iteration.
  - Keep `has` so the existing caller that computes the unknown-progress count keeps working.
  - Add a test: trying to add or delete through `knownIds` does not change the Curriculum.

_Sources: Standards review (the glossary term *dataset*; Speculative Generality on `levelOptions`); Spec review #12._
