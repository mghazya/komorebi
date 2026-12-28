Status: ready-for-agent

# Deepen the Workspace: one command interface, one projection, one save outcome

## Problem Statement

The modules extracted over the last months (Study Session, Practice in Context, Profile Store, the pure view module, the Workspace Shell, Release Assets) are each deep on the inside. But what they return is shaped so that the Browser UI entry module still has to coordinate everything by hand. That entry module is the most-changed file in the repo, and its behaviour can only be checked in a browser or by regex over its own source text.

1. **Commands and domain rules live in untested DOM handlers.** A ~75-line chain of `if (action === …)` branches reads three differently shaped outcomes (Study Session, Practice in Context, Profile Store) and decides what happens next. Domain rules are made there, behind no module's interface:
   - the "already at Guru" guard and confirmation for marking a **Subject** known, and the rule that emptying the batch returns to the dashboard;
   - **Placement** level graduation;
   - the three-second auto-dismiss of a level-up milestone;
   - dashboard level stepping;
   - settings writes that bypass the Learner Profile's own allowed batch sizes and daily targets.
2. **Re-render timing leaks across every seam.** Study Session notifies a change only while saving; Practice in Context notifies on every transition. So the entry module calls render by hand after synchronous steps, renders a second time after saves that already rendered through the change hook, and removes the level-up tooltip from the DOM directly.
3. **Screen assembly happens inside render.** Render picks the screen, builds every prop bag inline, and *mutates* Workspace Shell state while rendering (clamping the dashboard level, the library level and the library page). The dashboard's level bounds are decided in three different places. The only tests are source-reading assertions, and one of them passes vacuously if its anchor string disappears.
4. **Saving is interpreted in three places.** Study Session and Practice in Context each carry a verbatim copy of the same save-result normalisation and "blocked" notice. They accept legacy shapes that the production Profile Store never returns. When the owner changes in the middle of a save, the Profile Store reports it exactly like a generic failure, so each session re-checks the owner itself. Study Session also keeps an `epoch` that never changes in production.
5. **Busy is merged by hand.** The entry module combines the Profile Store's busy flag, both sessions' busy flags and two busy messages, keeps a busy cover in sync from three different hooks, and re-derives the Profile Store's own `canSave` capability to decide whether a **Study Session** may start.
6. **A guest conflict toasts twice.** When a settings save collides with another tab's **Guest Profile** change, the learner sees the same notice from the owner-change hook and again from the settings handler.
7. **The Curriculum is loose variables and getters.** The entry module holds the Subject list, the id map, the level metadata and the radical images, plus helpers derived from them. Each session factory receives the Curriculum as separate getters, and learner level is recomputed everywhere with the same arguments. Radical image loading is split between the entry module and the Curriculum loader, and the loader has no tests.
8. **Half of Review Reminders is untested DOM code.** The Settings panel is mounted by the entry module with its own stale counter and inline HTML. The "is the feature enabled" check exists twice, once in the entry module and once in the notifications module.

## Solution

Move every decision the entry module makes today behind an interface that tests can cross without a DOM:

- **Profile Store** returns one save outcome, `{ok, blocked, stale, notice}`, and owns owner-staleness. The two normalisation copies disappear.
- **Workspace Shell** becomes the workspace's one command interface. It aggregates busy, offers `dispatch(command, payload)`, performs browser effects through injected ports, and assembles a plain-data snapshot of the workspace.
- **One render rule.** Every stateful module notifies a change on every transition, and the entry module coalesces renders. Commands never render by hand.
- **Workspace Projection** is a new pure module that turns a snapshot into `{screen, props, …}`. It clamps levels and pages on read and never mutates state.
- **Curriculum** becomes one object returned by the loader. It answers level-aware questions (learner level, Subject status, next level, image lookup), and sessions receive it instead of three getters.
- **Review Reminder** becomes one stateful module whose panel is rendered by the pure view module and toggled through `dispatch`.
- **The Browser UI entry module** shrinks to: composition root, browser port adapters, DOM event delegation to `dispatch`, render coalescing, the 60-second dashboard refresh, startup, and the account, Guest Profile and Subject modal flows (deferred).

Learners see the same app, with three small changes:

- the double toast on a guest conflict is gone;
- the double render is gone;
- a settings change submitted while a sync is running is silently ignored (the busy cover is already showing) instead of producing a "please wait" toast.

## User Stories

1. As a learner, I want every **Lesson**, **Review**, **Placement**, **Free Practice** and **Practice in Context** flow to behave exactly as before, so that the refactor never costs me progress.
2. As a learner, I want marking a **Subject** as known to keep asking for confirmation and to refuse a Subject already at Guru, so that I cannot skip material by accident.
3. As a learner, I want to land on the dashboard when marking a Subject known empties my **Lesson** batch, so that I am not left on an empty screen.
4. As a learner, I want a toast when a save unlocks a new level, so that I notice my progress.
5. As a learner, I want the level-up milestone to dismiss itself after three seconds or when I close it, so that it never blocks my **Review**.
6. As a learner, I want toggling **Wrap-up** to keep my half-typed answer and cursor position, so that I don't retype it.
7. As a learner, I want my draft answer and cursor preserved across every re-render, so that background changes never eat my typing.
8. As a learner, I want focus to land on the right control (answer field, continue button, next question) after each step, so that I can study from the keyboard.
9. As a learner, I want the page to scroll to the top when a Lesson step or **Practice in Context** question advances, so that I start reading at the beginning.
10. As a learner, I want Escape to close **Word Help** and F to toggle Subject info, so that the shortcuts keep working.
11. As a learner, I want the dashboard level selector to never go above my current level or below the first level, so that I cannot browse into a broken state.
12. As a learner, I want the Study Library's level and page to stay valid when my level or filter changes, so that I never see an empty or out-of-range page.
13. As a learner, I want a single busy cover with one message while anything is saving or loading, so that I know to wait.
14. As a learner, I want every button and settings form to be ignored while the busy cover is showing, so that I cannot start a conflicting change.
15. As a learner, I want to be told once, not twice, when another tab changed my **Guest Profile** during a save, so that the notice is clear.
16. As a learner, I want a save interrupted by an owner change (signing in, switching Guest Profile, another tab) to be dropped silently without rolling back the new owner's screen, so that I never see stale progress or a misleading error.
17. As a learner, I want starting a **Study Session** to be refused with a clear message while my **Cloud Account** sync is unresolved, so that progress is never saved somewhere unsafe.
18. As a learner, I want batch size, daily lesson target and review batch size to accept only the values the settings offer, so that a bad value never reaches my **Learner Profile**.
19. As a learner, I want renaming my profile and editing days studied to keep confirming success with a toast, so that I know it saved.
20. As a learner, I want exporting a **Progress Backup** to keep downloading a file and confirming with a toast, so that I can keep my data safe.
21. As a learner, I want the Reload action shown after a failed level load to leave my session cleanly and reload the page, so that I recover from a data error.
22. As a learner who uses **Review Reminders**, I want the Settings panel to show whether reminders are on, whether they can be enabled, and why not when they can't, so that I understand the state.
23. As a learner, I want enabling or disabling **Review Reminders** to show progress and a retry option on failure, so that a flaky connection doesn't leave me guessing.
24. As a learner, I want reminder status refreshed when I open Settings and when my account changes, so that the panel never describes another account's subscription.
25. As a learner, I want signing out to clean up my reminder subscription without ever blocking the sign-out, so that I can always leave.
26. As a learner, I want a reminder subscription left over from another account to be replaced when I enable reminders, so that alerts reach the right account.
27. As a learner, I want broken or unsafe radical images to fall back gracefully, so that a bad asset never breaks a screen.
28. As a learner, I want the app to keep working when one Curriculum level fails its integrity check, so that one bad file doesn't lock me out.
29. As a learner, I want a completed **Review** to keep offering the next **Grammar Pack**, so that I can move on to **Practice in Context**.
30. As a learner, I want **Grammar Packs** to load only when I open one, so that startup stays fast.
31. As a maintainer, I want one `dispatch(command, payload)` interface for every workspace command, so that I can add or change a command in one place.
32. As a maintainer, I want command names to be the existing action names used in the markup, so that no mapping table can drift.
33. As a maintainer, I want an unknown command to report itself as unhandled, so that a typo is visible instead of a silent no-op.
34. As a maintainer, I want a test that fails when rendered markup contains an action no command handles, so that orphan buttons are caught.
35. As a maintainer, I want browser effects (toast, confirm, focus, scroll, modal, download, reload, clock) behind injected ports, so that commands are testable with recording fakes.
36. As a maintainer, I want every stateful module to notify a change on every transition and the entry module to coalesce renders, so that I never decide by hand when to render.
37. As a maintainer, I want screen assembly in a pure projection over plain data, so that I can test what each screen shows without a DOM or module handles.
38. As a maintainer, I want render to never mutate Workspace Shell state, so that rendering is repeatable and order-independent.
39. As a maintainer, I want one save outcome shape with an explicit `stale` flag, so that callers never confuse an owner change with a failure.
40. As a maintainer, I want owner-staleness decided only by the Profile Store, so that each session keeps only its own lifecycle tokens.
41. As a maintainer, I want the duplicated save-result normalisation and blocked notice deleted, so that there is one source of truth.
42. As a maintainer, I want the unused Study Session `epoch` removed and its reset folded into forced leave, so that no dead guard misleads future readers.
43. As a maintainer, I want busy aggregated in the Workspace Shell, so that the Profile Store never needs to know about sessions.
44. As a maintainer, I want "can a session start" answered by the Profile Store's existing save capability and notice, so that the rule is not re-derived.
45. As a maintainer, I want one Curriculum object passed to sessions instead of three getters, so that session interfaces shrink and learner level is computed one way.
46. As a maintainer, I want a pure Curriculum constructor separate from the loader, so that session tests can build a Curriculum from fixtures without fetching.
47. As a maintainer, I want radical image loading inside the Curriculum loader, so that the entry module holds no image cache.
48. As a maintainer, I want the Curriculum loader tested with a fake fetch and digest, so that integrity checks, duplicate handling and SVG sanitising are proven.
49. As a maintainer, I want **Review Reminders** to own their in-flight token, public-key gating and view state, so that the entry module holds none of it.
50. As a maintainer, I want the source-reading tests over the entry module and the validator's startup-slice check replaced by behavioural tests, so that refactoring the entry module can't silently break or vacuously pass them.
51. As a maintainer, I want the entry module reduced to composition, port adapters, event delegation, render coalescing, the dashboard refresh, startup and the deferred modal flows, so that it is obvious what is still untested.
52. As an agent picking up a ticket from this spec, I want each deepened module to have one interface that tests cross, so that I can verify my change without a browser.
53. As a future architecture reviewer, I want **Curriculum** defined in the glossary, so that I name the concept consistently.

## Implementation Decisions

### Profile Store: one save outcome

- `save(nextOrUpdater)` always returns exactly `{ok, blocked, stale, notice}`. There are no other shapes, and no `true` or `'blocked'`.
- `stale: true` means the owner changed between the start and the end of the save (the store's epoch moved or the signed-in user differs).
- A **Guest Profile** conflict with another tab also returns `{ok: false, stale: true, notice: null}`. Its notice is announced once, through the owner-change hook, which already tears sessions down.
- The Profile Store is the only authority on owner-staleness.
- Its `capabilities.canSave` (which already covers busy, cloud error and cloud placeholder) is the rule for whether a **Study Session** may start. The store also exposes the matching blocked notice ("Resolve cloud sync first…") so callers don't hard-code it.
- The store's busy flag stays its own. It does not learn about sessions.

### Study Session and Practice in Context

- Both delete their copy of save-result normalisation and the blocked notice. Their default save adapters return the object shape.
- Both drop the post-save owner comparison. Each keeps only the tokens for its own lifecycle:
  - Study Session: a session token (session replaced or ended) and an active-save token (only the latest save releases busy);
  - Practice in Context: its async token.
- Study Session's `epoch` is deleted. Reset is folded into forced leave.
- A `stale` outcome is discarded silently: no rollback, no notice, no extra render. This applies equally to settings writes.
- Study Session notifies its change hook on every state transition (lesson steps, info toggle, Wrap-up toggle, milestone dismissal, answers), not only during saves. Practice in Context already does this.
- Practice in Context's separate busy hook is folded into its change hook. Its view keeps exposing `busy` and `busyMessage`.
- Both receive one **Curriculum** instead of item, item-lookup and level-option getters.
- Outcomes otherwise keep their current fields: `levelUnlocked`, `milestone`, `retry`, `sessionEmptied` and the rest.

### One render rule

- Every stateful module (Profile Store, Study Session, Practice in Context, Workspace Shell, Review Reminder) notifies one change hook on every transition.
- The entry module coalesces renders to at most one per microtask.
- Command handling never calls render.
- Render always preserves the draft answer and cursor, so the shell's preserve-answer helper is deleted.

### Workspace Shell: the command interface

- **Busy aggregation.** It aggregates busy from the Profile Store, Study Session and Practice in Context into one `busy()` value, `{message} | null`, using the existing message precedence and default. The `isBusy` and `canStartSession` constructor options are removed.
- **`dispatch(command, payload)`:**
  - Command names are the existing markup action names (for example `mark-known`, `next-context-question`, `toggle-wrapup`, `prev-dashboard-level`).
  - The payload is the action element's data attributes or the form value.
  - An unknown command returns `{handled: false}`.
  - While `busy()` is non-null every command is silently rejected, including settings forms.
- **Commands that move behind `dispatch`:**
  - every markup action handled by the entry module today;
  - the settings forms: batch size, daily lesson target and review batch size, validated against the Learner Profile's allowed values; rename; days studied;
  - the keyboard shortcuts: Escape closes **Word Help**, F toggles info;
  - mark-known: the Guru guard, the confirmation, and routing to the dashboard when the batch empties;
  - **Placement** graduation, with its confirmation;
  - the level-up milestone: a three-second auto-dismiss on the clock port, and dismissal as a state change instead of DOM removal;
  - dashboard level step and select;
  - **Progress Backup** export, serialised inside dispatch;
  - reload after a failed level: leave the session, then reload;
  - the **Review Reminder** toggle;
  - cloud retry, cloud reload (with its pending-changes confirmation), and guest-to-cloud upload;
  - starting a Study Session or Practice in Context.
- **Injected ports:** `toast`, `confirm`, `focus`, `scrollTop`, `openModal` (by modal name; modal content stays in the entry module), `download(filename, text)`, `reloadPage()`, and `clock` (now, timers). Focus and scroll requests run after the pending coalesced render.
- **Raw state, clamped later.** The shell stores the requested dashboard level, library level and library page. It does not clamp them at render time; the projection clamps on read, and step commands compute from the clamped value.
- **Review Reminder refresh.** The shell asks Review Reminder to refresh when the view changes to Settings and on owner change.
- **Snapshot.** `snapshot({now, draftAnswer})` assembles plain data for the projection. The shell already holds the view state, both sessions, the Profile Store, the Curriculum and Review Reminder.
- **Constructor.** It receives Study Session, Practice in Context, Profile Store, Curriculum, Review Reminder, the ports, and the existing window adapter.
- **Internal structure.** The implementation may be split across internal files behind the shell's interface. Callers and tests see only the shell.

### Workspace Projection (new, pure)

- `projectWorkspace(snapshot)` returns `{screen, props, bodyClasses, busy}`.
- **Snapshot fields** (plain data only, no module handles):
  - Curriculum data
  - Profile Store view
  - Workspace Shell state
  - Study Session view
  - Practice in Context view
  - Practice in Context catalog
  - Review Reminder view
  - aggregated busy
  - draft answer
  - `now`
- **What it decides:**
  - which screen is shown;
  - clamping the dashboard level, library level and library page;
  - prev/next availability;
  - library filtering, search and paging;
  - dashboard props (stats, level progress, daily pacing, SRS tiers, review forecast, study habit milestones, resumable Review, Grammar Pack catalog);
  - settings props, including the unknown-progress count;
  - the completed-Review `nextGrammarPack` offer;
  - workspace chrome props (due Reviews, level, account banner, failed levels);
  - Review Reminder panel props;
  - the busy cover.
- **Purity.** No mutation, no DOM. It calls Learning Engine functions with the Curriculum's Subjects.
- **The pure view module** stays props-to-HTML and keeps its rule against DOM globals and controller imports. It gains:
  - a busy-cover renderer;
  - a Review Reminder panel renderer;
  - a page renderer that picks the screen renderer from the projection.
- **Render reduces to:** `renderPage(projectWorkspace(shell.snapshot({now, draftAnswer})))` written into the app root. The entry module reads the draft answer from the DOM.

### Curriculum

- **Curriculum** is the glossary term (already added).
- A pure constructor, `createCurriculum({…loaded data, images})`, returns an immutable Curriculum exposing:
  - `subjects`, `get(id)`;
  - level metadata: available, loaded and failed levels, counts, known ids, warnings;
  - `learnerLevel(profile)`, `statusOf(subject, profile, now)`, `nextLevelAfter(level)`;
  - `resolveImage(path)`.
- The loader (`loadCurriculum({fetch, digest})`) fetches the manifest and levels, verifies integrity, skips duplicate ids, preloads and sanitises radical SVGs, and returns a Curriculum. The entry module's image cache and image loading are deleted.
- **Boundary of the interface.** It stops at level-aware queries. Aggregates (stats, due Reviews, level progress, review forecast, SRS tiers, pacing, milestones, placement samples, practice pools) remain Learning Engine functions that take `curriculum.subjects`.
- The Curriculum is loaded once and never changes after startup.

### Review Reminder

- It becomes stateful:
  - `view()` returns `{message, canEnable, enabled, pending, error}`;
  - `refresh()` reloads status;
  - `toggle()` enables or disables;
  - `cleanupForSignOut()`.
- It notifies its change hook per the render rule, and owns its in-flight token. That token replaces the entry module's panel counter and connected-element check.
- Public-key gating lives inside the module. Without a key, `cleanupForSignOut` is a no-op and `canEnable` is false. The entry module passes `cleanupForSignOut` to the Profile Store directly.
- The owner check stays against the **Cloud Account** auth session, because a push subscription belongs to the cloud auth user, not to a **Learner Profile**.
- Browser push stays behind the existing injected window and navigator adapters.
- The panel is rendered by the pure view module from projection props, and the toggle goes through `dispatch`.

### Browser UI entry module afterwards

- Holds:
  - the composition root, keeping today's lazy closures (no new subscription mechanism just to break construction cycles);
  - the browser port adapters;
  - DOM event delegation to `dispatch`;
  - render coalescing;
  - the 60-second dashboard refresh;
  - startup;
  - the account, Guest Profile and Subject modal flows, deferred to a later candidate.
- New browser modules ship automatically because they are statically and relatively imported from the entry module's graph (ADR-0001). Release Assets needs no change.

## Testing Decisions

- **What a good test is.** It crosses a module's interface and asserts externally visible results: returned outcomes, views, snapshots, projection output, rendered HTML, recorded port calls. It never reads source text, and never asserts on internal tokens or call order between internals. Fakes stand only at true external edges: storage, cloud, fetch and digest, browser push, browser ports, clock.
- **Seams, highest first.** Existing seams are preferred, and only the Workspace Projection is new.
  1. **Workspace Shell (`dispatch`, `snapshot`, `busy`, ports): the primary seam.** Wire the real Study Session, Practice in Context and Profile Store (memory storage and memory cloud), a fixture Curriculum, a fake Review Reminder, and recording fake ports. Cover:
     - mark-known on the last Lesson Subject routes to the dashboard and toasts;
     - the Guru guard refuses;
     - a declined confirmation changes nothing;
     - Placement graduation;
     - the Wrap-up toggle;
     - the milestone auto-dismisses after three seconds on the fake clock, and manual dismissal works;
     - dashboard level stepping stays within bounds;
     - settings values outside the allowed options are rejected, and allowed ones save and toast;
     - every command is silently rejected while busy;
     - an unknown command returns unhandled;
     - export calls download with a serialised Progress Backup;
     - reload leaves the session, then reloads;
     - focus and scroll run after render;
     - an owner change mid-save is stale, silent and not rolled back;
     - a guest conflict produces exactly one toast;
     - entering Settings and changing owner refresh Review Reminders;
     - a Study Session can't start while cloud sync is unresolved, and the store's notice is shown.
  2. **Workspace Projection.** Use plain snapshot objects. Cover:
     - the selected dashboard level never exceeds learner level and the input is never mutated;
     - the library page and level clamp;
     - filtering and search;
     - the settings unknown-progress count;
     - a completed Review offers `nextGrammarPack`;
     - the busy cover is present if and only if busy;
     - Review Reminder panel props for each state;
     - screen selection for active Study Session, active Practice in Context and each view.
  3. **Profile Store `save` (existing seam).** Cover:
     - only the one outcome shape is ever returned;
     - stale on an owner change mid cloud save;
     - a guest conflict returns stale with a single owner-change notice;
     - blocked while busy or while cloud sync is unresolved;
     - the capability and notice for starting a session.
  4. **Curriculum loader and constructor.** Use a fake fetch and digest. Cover:
     - a level failing its integrity check is reported as failed while the others load;
     - a duplicate id is skipped;
     - an unsafe SVG resolves to null;
     - `learnerLevel`, `statusOf` and `nextLevelAfter` agree with the Learning Engine on fixtures.
  5. **Review Reminder.** Use fake window, navigator and cloud. Cover:
     - a subscription from another account is unsubscribed before re-subscribing;
     - an account change mid-enable ends in an error state;
     - sign-out cleanup never throws;
     - with no public key, cleanup is a no-op and `canEnable` is false;
     - a superseded refresh is ignored;
     - pending and error views.
  6. **Pure view module (existing seam).** Cover the busy-cover and Review Reminder panel renderers. Add a cross-check: every action name appearing in markup rendered from the existing fixture builders is handled by `dispatch`.
- **Session module tests.** Fakes return the object outcome shape. Owner-staleness cases move to the Profile Store tests. Add assertions that the change hook fires on each state transition.
- **"Grammar Packs load only when opened."** A behavioural test that building Practice in Context and reading its catalog performs no Grammar Pack fetch.
- **Deleted tests and checks:**
  - the source-reading assertions over the entry module;
  - the Grammar Pack validator's startup-slice check;
  - the shell's preserve-answer helper tests;
  - Study Session reset tests (replaced by forced-leave coverage).
- **Prior art:**
  - Workspace Shell tests: fake browser and fake session helpers;
  - Profile Store tests: memory storage, memory cloud and memory events helpers;
  - Study Session tests: the harness with fake save and adjustable clock, plus the uniform-outcome assertion;
  - pure view module tests: the dashboard and library input builders;
  - Practice in Context tests: wiring a real Profile Store over a mock cloud.
- The whole suite stays green via the package manifest's test script, and release-asset verification still passes.

## Out of Scope

- Candidate 6 of the review: the **Cloud Account** dialog flow as a reducer, and a manifest-driven Grammar Pack catalog.
- The Guest Profile modal and the Subject modal content (they stay in the entry module; only `openModal` is a port).
- Breaking construction cycles with a new subscription mechanism.
- Wrapping Learning Engine aggregates inside the Curriculum.
- Lazy, per-level Curriculum loading.
- Tests for the cloud client module (a known gap, separate from this work).
- The server-side Review Reminder sender.
- Release Assets, the Pages workflow, and the publish set (ADR-0001 is respected, not changed).
- Any learner-visible behaviour change beyond the three listed in the Solution.

## Further Notes

- **Origin.** Candidates 01–05 of the 2026-12-21 architecture review, refined through a grilling session on 2026-12-22 (decisions Q1–Q30).
- **Facts found during grilling:**
  - the production Profile Store already returns only object outcomes; legacy shapes come from default adapters and test fakes;
  - Study Session's `epoch` is only bumped by a reset that production never calls;
  - one source-reading test passes vacuously when its anchor is missing;
  - the settings double toast on a guest conflict was confirmed in code.
- **Suggested slicing order for tickets** (not created yet):
  1. Profile Store save outcome and busy aggregation;
  2. Curriculum;
  3. the render rule (change on every transition, coalesced render);
  4. `dispatch` with ports in the Workspace Shell;
  5. Workspace Projection;
  6. Review Reminder.

  Projection depends on 1, 2 and 3. Review Reminder depends on 3 and 5.
- **Behaviour changes to call out in review:**
  - every command except `search` is silently ignored while busy, including Progress Backup import and mark-known (which used to toast "Please wait…" or "A save is already in progress.");
  - Review Reminder shows a retry button after a connection failure;
  - Review Reminder status refreshes on entering Settings, and on owner change only while Settings is shown.
- **Branching.** Branch off the current integration branch (`feat/publish-seam`), or `main` if it has merged by then.
