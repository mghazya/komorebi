# 09: Move Guide, Settings, status banners, and outer workspace shell into pure view module

**What to build:** Move the guide view, settings view, **Cloud Account**/**Guest Profile**/curriculum-failure banners, and the outer workspace shell (sidebar, topbar, storage warning, footer) into the pure view **module** so the browser entry **module** mounts a single rendered workspace string and retains only DOM initialization, event binding, modals, busy overlays, focus/cursor preservation, and browser side effects.

**Blocked by:** #06: Move Study Session and milestone tooltip renderers into pure view module; #07: Move Dashboard renderer into pure view module; #08: Move Study Library renderer into pure view module

**Status:** ready-for-agent

- [x] The pure view **module** renders the guide view, settings view (accepting pre-resolved preference/count numbers such as `batchSize`, `dailyLessonTarget`, `reviewBatchSize`, `daysStudied`, and `unknownCount` rather than importing profile modules), account/data status banners, and the outer workspace shell (`sidebar`, `topbar`, storage warning, main container, `footer`).
- [x] The browser entry **module** replaces inline workspace HTML construction in `render()` with a single call to the pure view **module** and removes leftover pure template helpers (such as `pad2` and `accountBanner`/`dataBanner`/`guide`/`settings`), retaining only DOM mounting, focus/cursor preservation, modals, `syncBusyCover`, event binding, timers, and browser side effects.
- [x] Direct `node:test` cases cover the outer workspace shell (active navigation state, due **Review** badge count, breadcrumb across modes/pages, local/cloud sidebar indicator, storage-unavailable warning), account banners (cloud error + retry/export/reload links, guest transfer prompt, guest preview), failed-level data banner, and settings/guide rendering.
- [x] Release-asset verification (`verifyReleaseAssets`) and the full `node --test` suite pass cleanly.
