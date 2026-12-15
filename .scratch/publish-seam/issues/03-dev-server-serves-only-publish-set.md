# 03: Dev server serves only the publish set

**What to build:** A maintainer running the local dev server sees exactly what production would serve. Any request for a file outside the publish set (e.g. a spec under the specs-and-issues folder, a test file, a script, the authoring checklist) returns 404 locally. Published files are still served live from the repo root with no rebuild step. The dev server becomes the second adapter at the publish seam: it asks the Release Assets module's `isPublished` and makes no decisions of its own. See the spec: `.scratch/publish-seam/spec.md` (Implementation Decisions → "Dev server is a thin adapter").

**Blocked by:** 02 (Release Assets publishes the derived publish set)

**Status:** resolved

- [x] The dev server returns 404 for any request path where `isPublished` is false.
- [x] Published paths are served exactly as before: same MIME types, `no-cache`, `/` → entry HTML, path-traversal guard kept.
- [x] Edits to a published module show up on the next reload with no restart or publish step.
- [x] The dev server stays at its current location (regrouping scripts is out of scope).
- [x] Manual check via `npm run serve`: the app loads fully (Dashboard, a Lesson or Review, Practice in Context with a Grammar Pack, radical images) with no 404s in the network panel, and a request for a spec file returns 404.
- [x] No direct test is added for the dev server; its decision is covered by the `isPublished` tests from ticket 02.
- [x] `npm test` passes.

## Comments

- Resolved on integration branch `feat/publish-seam` (commit `fe6108f`, merged at `809b458`; simplified in `6aff89b`). Verified live HTTP 200 on published paths (entry HTML, modules, CSS, SW, manifest, icons, runtime data, radical SVGs), 404 on repo-only/authoring paths, 403 on path traversal, and live reload without server restart.
