# 01: Profile Store reports every save with one outcome, including `stale`

**What to build:** A learner whose save is interrupted by an owner change (signing in or out, switching **Guest Profile**, another tab) never sees a misleading or duplicated message. The Profile Store reports every save as exactly `{ok, blocked, stale, notice}`. `stale: true` means "the owner changed, discard this result". As a visible result, a settings change that collides with another tab's **Guest Profile** change shows the conflict notice once instead of twice. See the spec: `.scratch/deepen-workspace/spec.md` (section "Profile Store: one save outcome").

**Blocked by:** None (can start immediately)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] Every return path of the Profile Store's `save` returns an object with exactly the keys `ok`, `blocked`, `stale` (booleans) and `notice` (string or null). The paths are: the busy guard, Guest Profile success, conflict and failure, cloud error or placeholder (blocked), signed-in user mismatch, and cloud push success, failure and draft-owner mismatch.
- [x] A cloud save whose owner changes before it finishes (the store's epoch moved, or the signed-in user differs) returns `{ok:false, blocked:false, stale:true, notice:null}` instead of a generic failure.
- [x] A Guest Profile save that conflicts with another tab returns `{ok:false, blocked:false, stale:true, notice:null}`. The conflict notice is still delivered exactly once, through the owner-change hook, as today.
- [x] The Profile Store view gains `capabilities.saveBlockedNotice`. It holds today's text "Resolve cloud sync first so your progress can be saved safely." when saving is blocked by an unresolved cloud sync (error or placeholder), and `null` otherwise.
- [x] The store's internal callers of `save` (cloud backup save, guest-to-cloud transfer) behave as before with the new shape.
- [x] The entry module's settings save handler treats `stale` as silent: no toast, no extra render. A guest conflict during a settings save now produces exactly one toast.
- [x] Profile Store tests cover:
  - the single shape on every path above;
  - stale when the owner changes mid cloud save;
  - stale on a guest conflict, with exactly one owner-change notice;
  - `saveBlockedNotice` with and without an unresolved cloud sync.
- [x] `npm test` and `npm run verify` pass.

**Notes for the implementer:**
- Study Session and Practice in Context still normalise save results in this ticket. Their normalisation already accepts objects, so leave them unchanged and green. Tickets 02 and 03 clean them up.
- On an owner change, the sessions are torn down by the owner-change hook before the save returns, so they already take their stale path.

## Comments

- Implemented in commit `0421ecb` (`Return unified save outcome with stale flag from Profile Store`). All 160 tests (`npm test`) and `npm run verify` pass.
- Code review follow-up in commit `14fd9b6` (`Simplify guest mutation and busy guard helpers in Profile Store`). All 160 tests and `npm run verify` pass.
