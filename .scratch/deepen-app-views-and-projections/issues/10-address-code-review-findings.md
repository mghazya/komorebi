# 10: Address code review findings for pure views and domain projections

**What to build:** Close the remaining spec gaps and code-review quality findings from the pure-view and projection extraction: expose the **Lesson** reserve count from the Learning Engine, normalize residual `"item"` UI copy to **Subject**, clean up unrelated working-tree formatting drift, and remove duplication, data clumps, nested mode ternaries, terse parameter names, and redundant helper pass-throughs in the pure view and **Subject** view modules.

**Blocked by:** #09: Move Guide, Settings, status banners, and outer workspace shell into pure view module

**Status:** done

- [x] `dailyLessonPacing` in the Learning Engine returns the **Lesson** reserve count (`reserve` / `reserveCount`) alongside `dailyTarget`, `doneToday`, `targetMet`, `remainingToday`, `displayLessons`, and `batchSize`, and `renderDashboard` consumes that projected field for `"in reserve"` copy instead of reading `stats.lessons` directly, covered by Learning Engine tests.
- [x] Residual `"item"` / `"items"` copy in touched pure-view strings is normalized to **Subject** / **Subjects** (including the **Study Session** **Wrap-up** button title and the Settings sync description).
- [x] Unrelated whitespace-only formatting edits in the cloud client module are reverted so the change stays scoped to the spec (confirm before touching intentional `GLOSSARY.md` or older `.scratch/` working-tree cleanup).
- [x] The three repeated `<button class="progress-card ...">` blocks (`radical`, `kanji`, `vocabulary`) in `renderDashboard` are deduplicated using a small descriptor array/helper with identical rendered markup.
- [x] `linkedSubjectsHtml` in `renderContextSession` escapes `subj.type` with `esc(...)` and eliminates duplicated building-block chip markup (reusing `renderBuildingBlocks` or a shared chip helper).
- [x] `renderWorkspaceShell` and `renderAccountBanner` accept a single account/profile-state object instead of repeating the `{ mode, cloud, guest, capabilities }` tuple across callers.
- [x] Nested `mode` ternary cascades in `renderStudySession` are replaced with a mode-label/copy lookup map (matching the existing breadcrumb lookup map pattern).
- [x] Terse exported parameter and local names in the pure view module are clarified (`ev` → `milestone`, `sv` → `studyView`, `c` → `completion`, and `userLevel` → `learnerLevel` across `renderDashboard` and `renderStudyLibrary`).
- [x] Redundant `{ esc, safeHref }` pass-through overrides are removed from **Subject** view call sites that already rely on the **Subject** view module’s canonical defaults.
- [x] Release-asset verification (`verifyReleaseAssets`) and the full `node --test` suite pass cleanly.
