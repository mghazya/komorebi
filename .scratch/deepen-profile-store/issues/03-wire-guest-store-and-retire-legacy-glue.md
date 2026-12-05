# 03: Cut Browser UI over to Guest Store, retire legacy storage glue, and bump asset tag

**What to build:** Complete the migration by atomically switching all Browser UI **Guest Profile** reads, writes, switching, creation, backup import, and cross-tab reload handling onto `guestStore`, retiring the Browser UI's legacy storage globals and `validateProfile` pass-through, bumping the Profile module cache-busting tag consistently across all importers, and verifying the full test suite passes green.

**Blocked by:** 02: Canonical Progress Backup import and guest import isolation

**Status:** ready-for-agent

- [ ] Browser UI instantiates `guestStore = createGuestStore({ storage: ..., createProfile: (name) => newProfile(name), hooks: { onConflict, onStorageWarning } })`, using an explicit `booted` / `ready` flag (set right after `guestStore.load()` completes) for `sync`, `studySession`, and `contextPractice` `onChange` guards in place of `if (state)`.
- [ ] Delete `KEY`, `state`, `savedRaw`, `storageOK`, `guestProfile`, `readState`, `persist`, and the one-line `validateProfile` pass-through from the Browser UI module; point `sync` directly at `validateProfile` from the Profile module, and read `guestStore.activeProfile()`, `guestStore.profiles()`, and `guestStore.storageOK()` across `profile()`, `render()`, `openProfiles()`, `accountBanner()`, and `uploadGuest()`.
- [ ] Wire `saveProfileRaw` guest writes to `guestStore.saveProfile`, `openProfiles` profile selection and creation to `guestStore.selectProfile` and `guestStore.addProfile`, `importProgress` guest path to `guestStore.importProfile`, and the `window` `'storage'` listener (`e.key === GUEST_STORAGE_KEY && !cloud.getSession()`) to `guestStore.reload()` plus `resetAllSessions()`, modal close, `render()`, and toast.
- [ ] Ensure `onConflict` calls `resetAllSessions()`, `render()`, and shows the cross-tab retry toast, and `onStorageWarning` displays the storage warning toast without blocking in-memory study or **Progress Backup** export.
- [ ] Bump the Profile module import tag to `?v=20261205-profile-store` across both the Browser UI module and the **Study Session** module, and align the corresponding assertion in the **Practice in Context** release-readiness test.
- [ ] Run the full `node --test` suite and verify all tests pass with zero failures.
