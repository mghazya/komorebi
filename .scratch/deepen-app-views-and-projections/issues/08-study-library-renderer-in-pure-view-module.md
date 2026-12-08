# 08: Move Study Library renderer into pure view module

**What to build:** Move **Study Library** rendering into the pure view **module** accepting pre-clamped page indices and resolved **Subject** status metadata without mutating navigation state, wire the browser entry **module** to clamp page numbers prior to rendering, and verify filtering, pagination, locked-level notices, and failed-level states directly in tests.

**Blocked by:** #05: Create pure view module with icons, pure glyph helper, and Practice in Context renderer

**Status:** done

- [x] The pure view **module** exports a pure **Study Library** renderer taking explicit inputs (`page`, `pageSize`, `totalSubjects`, `loadedLevelsCount`, `availableLevels`, `failedLevels`, `selectedLevel`, `learnerLevel`, `filter`, `search`, visible **Subjects** with resolved statuses) and mutates zero external navigation variables.
- [x] The browser entry **module** computes the filtered **Subject** list, clamps `libraryPage` to valid bounds before rendering, and delegates HTML construction to the pure view **module**.
- [x] Direct `node:test` cases cover **Study Library** rendering across type tabs, search value escaping, browse-only locked-level notice, failed-level empty state vs no-match empty state, and previous/next pagination button disabled states, and the full test suite passes.
