# 08: Review Reminder becomes one stateful module with a pure panel

**What to build:** **Review Reminders** are owned end to end by one module. It holds the panel's view state, its in-flight request token and the public-key gating. The Settings panel is rendered by the pure view module from that view.

Learners see the same panel: a message, an enable or disable button, progress while working, and an error with retry. Status now refreshes when Settings opens and when the account changes, instead of on every Settings render. See the spec: `.scratch/deepen-workspace/spec.md` (section "Review Reminder").

**Blocked by:** 07 (One render rule)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] The Review Reminder module exposes:
  - `view()`, returning `{message, canEnable, enabled, pending, error}`;
  - `refresh()`, `toggle()` and `cleanupForSignOut()`;
  - an `onChange` option.

  Today's internals stay: permission request, unsubscribing another account's subscription before subscribing, the same-user checks after every await, and cleanup that never throws.
- [x] The module owns its in-flight token, so a refresh or toggle superseded by a newer one never overwrites the view.
- [x] Public-key gating lives inside the module. Without a key, the view says reminders are unavailable (today's text), `canEnable` is false, and `cleanupForSignOut` is a no-op resolving `{ok:true}`.
- [x] The entry module passes `cleanupForSignOut` to the Profile Store directly, with no key check of its own.
- [x] The pure view module gains a Review Reminder panel renderer:
  - the message;
  - a toggle button (`data-action="toggle-reminders"`) labelled by `enabled` and disabled while `pending`;
  - in the error state, a retry button (`data-action="refresh-reminders"`).
- [x] The Settings screen renders the panel from `view()`. The entry module's existing action handling calls `toggle()` and `refresh()`. Ticket 14 moves these into `dispatch`.
- [x] The entry module's panel-mounting function and its panel counter are deleted.
- [x] `refresh()` runs when the view changes to Settings and on owner change (the Profile Store's owner-change hook). It no longer runs on every render.
- [x] New Review Reminder tests, with a fake window, navigator and cloud, cover:
  - another account's subscription is unsubscribed before re-subscribing;
  - an account change mid-enable ends in an error view;
  - `cleanupForSignOut` never throws;
  - with no key, cleanup is a no-op and `canEnable` is false;
  - a superseded refresh is ignored;
  - pending and error views.
- [x] Pure view module tests cover each panel state.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Implemented in commit `a30e552` (stateful Review Reminder module, pure Settings panel renderer, entry/shell wiring, and unit tests) and refined in commit `9c02668` after two-axis code review (resetting panel view to checking state during `refresh()`, deduplicating Settings-entry refresh in `workspace-shell.mjs`, and tightening state helpers). Verified with `npm test` (174/174 passing) and `npm run verify`.
- Revision 1 implemented in commit `3958486` (moved owner-change Review Reminder refresh into `workspace-shell.mjs` `handleOwnerChange()` gated on `view === 'settings'`, removed direct refresh from `app.mjs`, removed duplicated checking copy from `app-view.mjs`, and added shell + fake-navigator tests) and refined in commit `73a8449` after two-axis code review (inlined unused `resetAllSessions` export into `handleOwnerChange`). Verified with `npm test` (212/212 passing) and `npm run verify`.

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **Move the owner-change refresh into the Workspace Shell.** The spec says "The shell asks Review Reminder to refresh when the view changes to Settings and on owner change". Today the entry module's owner-change hook calls the Review Reminder directly.
  - The shell refreshes on owner change only when the current view is Settings. Otherwise the next Settings entry refreshes, which already works.
  - The entry module's owner-change hook no longer calls the Review Reminder.
- [x] **Behaviour to verify:** signing in or reloading on the dashboard no longer registers the service worker. It is registered only when Settings is shown or reminders are enabled, as before this work.
- [x] Workspace Shell tests, with a fake Review Reminder, cover:
  - an owner change while on Settings refreshes;
  - an owner change on another view does not;
  - entering Settings afterwards refreshes.
- [x] Add a test with a fake navigator: an owner change while not on Settings makes no service-worker call.
- [x] **The text "Checking notification support…" exists in one place only.** The Review Reminder's initial view supplies it, and the panel renderer only renders `view.message`. Remove the hard-coded copy from the pure view module.
- [x] Keep the retry button on a connection failure; this ticket asked for it. No code change is needed; ticket 17's revision records it as an intended learner-visible change.

_Sources: Spec review #3 and #8; Standards review (Duplicated Code on the string; layering; the incidental service-worker registration on owner change)._
