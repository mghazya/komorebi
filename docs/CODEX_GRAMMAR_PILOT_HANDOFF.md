# Pack 1 grammar-review pilot — implementation handoff

Prepared 17 November 2026, Asia/Jakarta. **Implemented locally; NOT deployed.**

## Start here

- Working checkout: `/Users/nene/Documents/Codex/2026-10-06/c/work/komorebi-grammar-pilot`
- Branch: `codex/grammar-review-pilot`
- Base: `1b788af7b8721669263465c00edf8b56d86ceeda`
- Preview: http://localhost:8082/grammar.html (temporary local server).
- Restart if needed: from this checkout run `python3 -m http.server 8082 --bind 127.0.0.1`.
- The original Antigravity checkout, its uncommitted COLLABORATION.md, and proposal were left untouched.
- The original proposal is preserved here as `docs/GRAMMAR_REVIEW_PILOT_PROPOSAL_SOURCE_20261116.md`. This implementation deliberately changes persistence architecture as explained below.

## Implemented

1. A dedicated responsive grammar-review page linked from the main dashboard. Only Pack 1's three patterns can enroll or schedule. Existing Packs 1–10 and their ordinary context-practice behavior are unchanged.
2. Explicit enrollment: two questions per pattern, one comprehension and one cloze. All correct → 3-day first interval; any primary miss → 1 day. Review intervals: 1, 3, 7, 14, 30, 90 days; 90 repeats. Correct due review advances one step. Incorrect review drops as in the proposal. Being overdue alone does not lower a step. These are pilot defaults, not scientifically optimised timing claims.
3. Due-only sessions; schedule-neutral free practice, including overdue or unenrolled patterns. No automatic enrollment from the old pack completion score.
4. A 36-sentence bank: the 12 existing Pack 1 primary/follow-up sentences plus 24 original additions. Six primary and six follow-up variants per pattern. Each primary pool has three comprehension and three cloze questions; answer keys are balanced within each six-item primary/follow-up pool. The selected two-question session is not required to have balanced positions.
5. Unseen-first, then least-recently-shown rotation, with separate primary and follow-up IDs. Label says “New in your pilot history,” not globally unseen: previous ordinary pack history cannot establish exact sentence exposure.
6. Contextual tap-to-read kana/romaji/meaning and inert cloze blanks. Review pattern explanations are hidden before the answer; enrollment explanations are available. Vocabulary help never lowers the score.
7. Wrong primary → different paired follow-up → worked explanation and continuation on a second miss. First answers remain locked.
8. Resumable owner- and session-scoped local drafts; pause, reload, and explicit session ending preserve exposure and first-answer evidence. Ending a session does not change its schedule. A primary miss already saved for a due cycle still affects the next completed attempt for that cycle, so restarting cannot erase it. Draft writes use Web Locks plus revisions; a stale tab is rejected instead of overwriting answers.
9. Separate grammar backup export/import. Import is additive and owner-checked; it never overwrites or imports core SRS. It cannot be used to move one person's progress into another account. Ordinary Komorebi backup STILL does not include this separate pilot store; the UI explicitly says to keep both backups.
10. Cloud adapter, durable local outbox, CAS retries, and SQL migration. Guest mode works immediately. Signed-in mode needs the migration before its first cloud load; it fails visibly rather than silently using guest storage.

## Important architecture decisions

### Separate store, not profileSchemaVersion 2

A new JavaScript guard cannot stop an older browser tab that never loads it. The pilot therefore never writes `profile.grammarProgress`, `profileSchemaVersion`, `learner_progress`, the existing core save RPC, core SRS stages, level unlocks, or history.

- Guest document key: `komorebi.grammar.v1:guest:<activeProfileId>`; if no main-app guest state exists yet, the isolated guest ID is `grammar-pilot`.
- Account document cache/outbox: `komorebi.grammar.v1:account:<auth-user-id>` and `:outbox` suffix.
- Drafts: `komorebi.grammar-draft.v1:<owner>:<session-id>`.
- Supabase table: `public.grammar_review_state`, one row per authenticated user.
- Read-own RLS only. Authenticated clients have SELECT but no direct INSERT/UPDATE/DELETE privileges.
- Writes use `append_grammar_events(incoming, expected_revision)`. The RPC derives the owner from `auth.uid()`, locks the row, and rejects stale revisions with PT409. It does not accept a caller-supplied user ID.

Old core clients cannot erase grammar data because they never write this table/key. This avoids changing existing core sync conflict behavior. Core profile imports/resets also do NOT erase grammar data; this separation must stay explicit until a unified account-settings design is added.

### Durable event identity, no 50-ID expiry

The grammar document contains immutable exposure, answer, and completed-attempt events. Full event IDs remain in the ledger; a delayed retry after 50+ intervening attempts is still a no-op. Reusing an ID with different content is rejected. JSON object key order does not affect identity checks.

All completed attempts count as history. Scheduling is derived in accepted event order: only an enrollment at version 0 or a due review targeting the current schedule version and due timestamp may change the schedule. When two devices finish the same cycle, the first valid accepted completion advances it, and the other completion remains in history without advancing again. Arrival-order winner is deliberate, not a claim both outcomes always produce the same schedule. Incorrect primary-answer evidence accepted before that completion is retained for its cycle.

The client retries bounded CAS conflicts, unioning queued events by identity; it never takes whichever profile has the latest clock time. Failed saves remain in the owner's durable outbox. Displayed dates while pending are labelled provisional because another device may have won the due cycle.

There is no silent truncation. The pilot caps at 50,000 events / approximately 8 MB and stops with an error rather than losing deduplication history. Plan a checkpoint/compaction protocol before wide rollout. Compact JSON grammar backups have a 9 MB import ceiling; main-app backups retain their existing limits.

Review dates are based on recorded completion time, including offline completion. SQL rejects event timestamps more than five minutes ahead of the server. Device clock correction or very long offline periods are limitations to communicate; overdue dates remain due, not artificially postponed by sync time.

### Draft and backup boundaries

Exposure/first-answer events are synced when possible during the session; local session UI state is not cross-device resumable. A second device may start its own attempt, but cannot resume the first device's exact unfinished screen. Drafts are not included in the completed-history backup. They remain in local browser storage. Closing the tab is safe after a successful draft save; clearing browser storage is not.

Cloud pending outbox + cached data support an already-open/cached session during a network outage. This is not a new offline PWA installation: initial page/assets still need to load. `sw.js` is push-only and has no fetch cache, so it was intentionally not changed.

## Code map

- `grammar.mjs`: pure ledger validation/reduction, interval rules, selection, session transitions.
- `grammar-store.mjs`: isolated guest/cloud persistence, outbox, backup merge, owner-scoped drafts.
- `grammar-app.mjs`, `grammar.html`, `grammar.css`: pilot UI.
- `data/grammar-pilot-bank.json`: separate pilot bank; original curriculum and pack files untouched.
- `scripts/build-grammar-pilot-bank.mjs`: deterministic content builder with explicit authored sentences/choices/word annotations.
- `cloud.mjs`: only added `loadGrammar` and `appendGrammar`; existing core methods unchanged.
- `app.mjs`: adds the pilot entry link. `index.html`: fresh app asset tag `20261116-grammar-pilot`. Unchanged modules retain their existing tags.
- `supabase/migrations/20261116_grammar_pilot.sql`: additive table/RLS/RPC migration.
- `tests/grammar-pilot.test.mjs`: 14 additional engine/store/client/content regression tests.
- `scripts/verify-grammar-pilot.mjs`: disposable local Chromium flow and layout checks.
- `scripts/verify-grammar-sql.mjs`: actual local PostgreSQL/WASM execution and security checks, not a mocked SQL parser.

## Verification performed

- `node --test tests/*.test.mjs`: **52/52 pass** (38 baseline + 14 new).
- `node scripts/validate-context-packs.mjs`: all 10 existing packs pass.
- Pilot bank validates via the existing `validateContextPack`; dedicated tests check all 36 unique sentences, annotations, cloze secrecy, pool sizes and key balance.
- Disposable Chromium browser run: 16 checks, covering word help; first miss; reload/resume; different follow-up; incorrect-follow-up continuation; original miss in summary; populated core state unchanged; free practice neutrality; due-only two-question review; 360px and desktop widths; 200% root-text sizing; pause/end; zero runtime exceptions.
- Screenshots in `docs/screenshots/grammar-pilot-mobile.png` and `grammar-pilot-question.png` were inspected. Root-text enlargement is NOT proof of real Android browser zoom or real-device testing.
- Local SQL execution in PGlite 0.5.16: migration installs/reruns; enrollment; duplicate replay; stale CAS rejection; altered-ID rejection; invalid attempts; direct overwrite denial; RLS owner isolation; anonymous denial; core learner row unchanged.
- Cloud client/store tests use fake servers; no live Supabase users, profiles, or server schema were modified. The SQL test emulates `auth.uid()`/roles locally. It is not a full hosted Supabase integration test or a live multi-connection load test.
- Event reducer tests include >50 intervening retries, competing same-cycle devices, offline outbox/reload/retry, changed accounts, key-order variation, draft collisions and storage quota failure.

Reproduce from this checkout:

```sh
node --test tests/*.test.mjs
node scripts/validate-context-packs.mjs
node scripts/build-grammar-pilot-bank.mjs
# Browser: start the localhost:8082 server in another terminal first.
node scripts/verify-grammar-pilot.mjs
# Test-only dependency outside the application; browser app has no new runtime packages.
npm install --prefix /tmp/komorebi-grammar-sql-test --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.5.16
node scripts/verify-grammar-sql.mjs
```

Browser script supports CHROME_PATH and PREVIEW_URL environment variables and refuses non-localhost targets. SQL script supports PGLITE_MODULE. PGlite usage reference: https://pglite.dev/docs/api

## What remains before a release

1. User trial of the local guest pilot, including readability and whether two-question pattern reviews feel useful.
2. Human linguistic/content review of the 24 new sentences, distractors and word annotations. Mechanical checks are not a guarantee of Japanese accuracy or optimal pedagogy. The current bank reuses some original lesson sentences, honestly labelled as pilot-history freshness.
3. Apply the additive SQL migration to a test Supabase environment and test with disposable accounts: real auth/RLS/PostgREST, two devices, offline reconnect, account switch, and role grants. Local SQL and fake-network checks already pass, but do not claim live-account sync tested.
4. With release authorisation, apply migration to the production Supabase project BEFORE deploying the pilot link. Deploy branch through a PR, verify fresh asset loading, and smoke-test production using disposable accounts. Do not deploy from old `outputs/komorebi/dist`.
5. Optionally integrate the pilot UI more tightly into the existing dashboard after feedback. This implementation has an explicit separate page and backup to minimise risk to mature core progress.
6. Do not author Packs 11–13 or enable other patterns yet. Expand after pilot acceptance and a reviewed sentence bank for each next batch.
7. Reminders are unchanged: this pilot does not add grammar-due push notifications. Existing notifications still require the previously documented delivery verification if pursued.
8. Do not automatically migrate guest grammar history into a cloud account or copy progress between learners. No such migration is included.

The feature is ready for local guest trial and backend staging work, not labelled production-ready. No live deployment, GitHub push, production migration, or account change occurred in this task.

## Moving this work back to Antigravity

Use this checkout directly, or fetch its `codex/grammar-review-pilot` branch into your existing repository after preserving your uncommitted docs. Inspect the diff against current main before merging. A Git bundle and patch are supplied alongside the Codex output handoff. Do not overwrite your uncommitted proposal/COLLABORATION.md with a recursive copy.

Suggested prompt:

> Continue from docs/CODEX_GRAMMAR_PILOT_HANDOFF.md in the Codex grammar-pilot checkout. The implementation and local checks are complete as described; do not rebuild it from the old proposal. Review the separate event-store architecture, trial the UI, and finish the staging/live-cloud verification and release steps listed under “What remains before a release.” Preserve core SRS and real accounts. Keep Packs 2–10 unscheduled and Packs 11–13 on hold. Report actual results and limitations; do not deploy until the user approves the pilot release.

## User direction update — continuing course, 17 November 2026

Read `docs/CONTINUING_GRAMMAR_PATH.md`. Pack 10 must not be treated as course completion. Grammar lessons and reviews should continue alongside kanji/vocabulary growth, using read-only familiarity signals and independent grammar prerequisites/schedules. After the pilot design is validated, resume new-pack content work alongside review-bank expansion; do not indefinitely hold Packs 11–13 until every earlier bank is expanded. This supersedes the blanket curriculum hold above, but does not authorise publishing unreviewed content or claim the progression feature exists yet.

## Antigravity verification & release readiness update — 20 December 2026

- Integrated onto `feat/grammar-review-pilot`, added full-sentence `"Show reading"` / `"Hide reading"` toggle and single-round-trip finish in `grammar-app.mjs`, and applied fresh asset version tag `20261220-grammar-pilot` across all changed/new browser modules (`index.html`, `app.mjs`, `grammar.html`, `grammar-app.mjs`, `grammar-store.mjs`).
- Live hosted Supabase verification completed via `scripts/verify-grammar-cloud-live.mjs` (`runTag: "stg-mxvezlqh"`, recorded in `docs/verification/grammar-cloud-live.json`) using isolated disposable test accounts (`pilot.disp*@example.com`, with real learner emails blocked): all **10/10** live checks passed (anonymous RPC denial, direct table INSERT grant denial, RPC append sync, duplicate replay no-op, offline outbox reload survival, two-device concurrent/offline merge, live `PT409` CAS conflict, RLS owner isolation, account-switch stale-write rejection, and core `learner_progress` invariance).
- Release branch is prepared and awaiting user approval before pushing/merging to `main` and deploying to GitHub Pages.
- **Released Live (20 December 2026)**: Merged via [PR #19](https://github.com/mghazya/komorebi/pull/19) (`7df35aab870ffb68b6034899c17a12afbae5540c`), deployed via [GitHub Actions run `50588542364`](https://github.com/mghazya/komorebi/actions/runs/50588542364) (`171/171` tests passing), and verified live at `https://mghazya.github.io/komorebi/grammar.html` (`?v=20261220-grammar-pilot`) using an isolated disposable profile (`0` console errors, core SRS progress untouched).
