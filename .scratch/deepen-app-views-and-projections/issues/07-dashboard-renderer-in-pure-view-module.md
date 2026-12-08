# 07: Move Dashboard renderer into pure view module

**What to build:** Move **Dashboard** rendering—including level progress, **Grammar Pack** catalog cards, **Placement** card, SRS stage tiers, 24-hour **Review** forecast, consistency milestone card, and **Subject** tiles—into the pure view **module**, accepting pre-clamped level selection and Learning Engine projections with zero state mutations, and replace the raw-source `subject-grid` regex test with direct **Dashboard** render tests.

**Blocked by:** #04: Consolidate Review forecast, study-habit milestones, Lesson pacing, and SRS tiers in Learning Engine; #05: Create pure view module with icons, pure glyph helper, and Practice in Context renderer

**Status:** done

- [x] The pure view **module** renders the complete **Dashboard** (level progress cards, level-selector controls, **Grammar Pack** catalog cards, **Placement** panel, SRS stage tiers, 24-hour **Review** forecast, consistency milestone card, and **Subject** tiles) purely from explicit inputs (`selectedLevel`, `userLevel`, `availableLevels`, `failedLevels`, `filter`, Learning Engine projections, `resumableReview`, `contextCatalog`, `now`), mutating zero external state.
- [x] Touched **Dashboard** copy and new pure-view helper bindings consistently say **Subject** instead of "item" per the domain glossary (without breaking existing CSS class names or user-facing expectations covered by tests).
- [x] The browser entry **module** clamps `dashboardLevel` before calling the **Dashboard** renderer and deletes its local `dashboard`, `daysStudiedCard`, `tile`, `upcoming`, and `timeUntil` helpers (if unused elsewhere).
- [x] The raw-source `subject-grid is-vocabulary` regex assertion on the browser entry **module** is replaced by a direct render test against the pure view **module**.
- [x] Direct `node:test` cases verify **Dashboard** rendering across resumable **Review** vs regular **Review** states, daily **Lesson** target met vs unmet, unlocked/final/incomplete level banners, 24-hour forecast, consistency milestones, and vocabulary tile class toggling, and the full test suite passes.
