# 05: Create pure view module with icons, pure glyph helper, and Practice in Context renderer

**What to build:** Introduce the new pure, DOM-free view **module** alongside the **Subject** view **module**, register it in the centralized asset import map and entry CSP hash, house the SVG icon catalog, pure **Subject** glyph helper, and **Practice in Context** session renderer inside it, and retire the `node:vm` source-slicing helper for **Practice in Context** markup.

**Blocked by:** #02: Export canonical escaping, URL sanitization, and glyph-class helpers from Subject View

**Status:** done

- [x] A new DOM-free view **module** is created with zero `document`/`window` reads and zero controller imports, reusing canonical `esc` from the **Subject** view **module**.
- [x] The new view **module** exports the SVG icon helper (`icon`) and a pure **Subject** glyph helper accepting an injected image-lookup **adapter** (safe image path check + lookup returning a sanitized SVG data URL or `null`, falling back gracefully without mutating module state).
- [x] `renderContextSession` lives in the new pure view **module** with identical HTML semantics (saving phase, done summary with follow-up recap, single-sentence and multi-speaker dialogue rendering, **Word Help** tray, reading toggle, worked example, and **Subject** building-block chips).
- [x] The browser entry **module** imports `icon`, the glyph helper, and `renderContextSession` from the new view **module** (keeping relative imports free of `?v=` tags), and the release-asset stamp and verify checks update and pass on the entry HTML import map and CSP hash per the centralized asset versioning ADR.
- [x] The `node:vm` source-slicing helper for **Practice in Context** markup is deleted, **Practice in Context** rendering tests import the new view **module** directly, and the full test suite passes.
