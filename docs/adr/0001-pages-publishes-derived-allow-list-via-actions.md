# Pages publishes a derived allow-list via Actions

Komorebi is a no-build static app previously deployed by GitHub Pages in legacy mode directly from the root of `main`, which served every repo-only file in production and published pushes with no test or asset-verification gate. We now deploy through a gated GitHub Actions Pages workflow that publishes a derived allow-list instead of the repo root.

The publish set is derived by the Release Assets module from the same browser module graph walk that builds the `<script type="importmap">`, unioned with a short fixed list of non-module deploy files (`index.html`, `style.css`, `sw.js`, `manifest.webmanifest`, `favicon.svg`, `icons/`, and runtime `data/`). Because the importmap and publish set share one graph walk, adding a browser module ships it automatically with no list to maintain, and repo-only folders (tests, scripts, docs, specs, authoring data, and the dev server) are excluded by construction.

## Considered Options

- **Legacy Pages from `docs/`**: the only subfolder legacy GitHub Pages accepts. Rejected because `docs/` holds project documentation; repurposing it as the publish root collides with its meaning and still offers no deploy gate.
- **Dedicated `app/` folder as the Pages root**: publishing a single runtime subfolder as-is. Rejected for now because browser modules still live at the repo root; moving them into an app folder is a separate restructuring, and the publish mechanism can be revisited then.
- **Hard-coded file list in the workflow**: listing shipped files explicitly in the Actions workflow. Rejected because a static list drifts whenever a browser module is added or renamed, duplicating knowledge the module graph already has.

## Consequences

- **Service worker stays at the publish root**: `sw.js` must remain at the root of the published site because its registration scope is the site root and GitHub Pages cannot send a `Service-Worker-Allowed` header.
- **Dev server mirrors production**: `server.mjs` delegates path filtering to the same Release Assets module (`isPublished`), so missing or excluded files return 404 locally just as they do in production while preserving live edits with no build step.
- **Gated deploys**: pull requests run `npm test` and `npm run verify` without deploying; pushes to `main` and manual dispatches publish to a temporary output directory, verify that output on its own, and deploy only when checks pass.
- **Rollback**: switching the repository's GitHub Pages build type back to `legacy` (branch `main`, root `/`) reverts to the previous deployment mode in one step.
