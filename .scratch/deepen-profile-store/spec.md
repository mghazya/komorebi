Status: ready-for-agent

# Deepen the Profile and Guest Store Module

## Problem Statement

Learners managing **Guest Profiles** and **Progress Backups** depend on duplicated validation and storage logic split between the Profile module and the Browser UI module:

1. **Bypassed backup import policy**: The Profile module already defines canonical **Progress Backup** parsing, size limits, and format checks (`readBackupFile`), yet the Browser UI module re-implements the 8 MB limit, JSON parsing, app identifier check, and version check inline, creating drift risk when backup rules change.
2. **Shallow pass-through and fragmented guest persistence**: The Browser UI module retains a one-line `validateProfile` pass-through alongside raw browser storage keys, optimistic cross-tab conflict detection, degraded-storage tracking, and **Guest Profile** switching/addition/import logic mixed directly with DOM modal rendering and toast side effects.
3. **Untested local storage and tab-conflict paths**: While backup serialization and parsing have unit coverage, **Guest Profile** loading, corrupted-storage preservation, storage-unavailable degradation, cross-tab conflict recovery, external tab reloads, and **Progress Backup** import flows have zero direct automated test coverage.

## Solution

Deepen the Profile module so it owns both **Progress Backup** I/O and the **Guest Profile** store behind one HTML-free, zero-import **seam**:

1. Learners get a single canonical path for **Progress Backup** validation and import, preserving lossless **Subject** and **Practice in Context** progress and guarding against oversized or malformed files.
2. **Guest Profile** storage—including lossless loading, corrupted-storage protection, storage-unavailable fallback, cross-tab conflict detection, profile switching/creation, and guest backup import—lives behind one testable controller **interface** using an injected storage **adapter**.
3. The Browser UI module removes its shallow pass-through, duplicated backup validation, and raw local storage state, delegating **Guest Profile** persistence and **Progress Backup** reading to the Profile module while retaining only UI modals, file download triggers, and toast notifications.

## User Stories

1. As a first-time learner opening the app without saved browser data, I want a default **Guest Profile** (`Learner 1`) initialized in memory without eagerly writing to browser storage until I study or change settings, so that passive visits do not rewrite storage.
2. As a returning learner with valid **Guest Profiles** in browser storage, I want my active **Guest Profile** and all sibling **Guest Profiles** loaded losslessly—keeping unknown future-level **Subject** progress, **Practice in Context** records, and extra fields intact—so that app updates never drop my history.
3. As a learner whose browser storage points to a missing `activeProfileId`, I want the active **Guest Profile** to fall back cleanly to the first stored **Guest Profile**, so that the app never crashes on a stale selection.
4. As a learner whose browser storage contains corrupted JSON or invalid **Learner Profile** data, I want the app to preserve the existing stored bytes without overwriting them, surface a clear saving-unavailable warning, and let me study in memory and export a **Progress Backup**, so that damaged storage never causes silent data loss.
5. As a learner studying in private browsing or when browser storage quota fails during a save, I want my in-memory progress preserved and a warning shown prompting me to export a **Progress Backup** before closing, so that I do not lose completed **Lessons** or **Reviews**.
6. As a learner with multiple **Guest Profiles** on one browser, I want to add a new **Guest Profile** by name and switch between **Guest Profiles** from the profile picker, so that each family member keeps separate **Subject** and **Practice in Context** progress.
7. As a learner attempting to add a **Guest Profile** with a blank or whitespace-only name, I want the empty submission ignored without modifying stored profiles, so that invalid profiles are never created.
8. As a learner studying across two browser tabs while signed out, I want any write that detects storage changed in another tab to abort overwriting the newer tab's progress, reload the latest stored **Guest Profiles**, reset any active **Study Session** or **Practice in Context** run, and prompt me to retry, so that tabs never silently clobber each other.
9. As a learner whose guest storage is updated by another tab while this tab is open, I want this tab to reload the updated **Guest Profiles**, clear stale active sessions, and notify me, so that my view stays consistent with the latest saved progress.
10. As a learner exporting a **Progress Backup**, I want a pretty-printed JSON backup containing app metadata, schema version, timestamp, and a lossless copy of my active **Learner Profile** (whether **Guest Profile** or Cloud Account), so that I have a portable copy of my progress.
11. As a learner importing a **Progress Backup** while signed out, I want the file checked against the 8 MB limit, backup header, and **Learner Profile** schema through one canonical reader, assigned a fresh unique ID, labeled with ` (imported)` clamped within the maximum profile name length, appended to my **Guest Profiles**, and activated immediately, so that imported progress is safely isolated from my existing **Guest Profiles**.
12. As a learner importing an oversized, non-JSON, wrong-app, wrong-version, or structurally invalid **Progress Backup**, I want a clear error notice with my existing **Guest Profiles** and stored data left completely untouched, so that bad files never corrupt my study space.
13. As a learner importing a **Progress Backup** while signed in to an empty Cloud Account, I want the validated backup saved to my account, whereas if my Cloud Account already has **Subject** progress, I want the import blocked with a prompt to export first, so that existing cloud progress is never accidentally overwritten.
14. As a maintainer, I want all **Progress Backup** rules and **Guest Profile** storage invariants concentrated behind one zero-import Profile module **interface**, so that tests verify real persistence and conflict behavior through an in-memory storage **adapter** without touching DOM globals.

## Implementation Decisions

1. **Guest Store controller inside the Profile module**:
   - Keep all existing **Learner Profile** validation, settings accessors (`batchSizeOf`, `reviewBatchSizeOf`, `dailyLessonTargetOf`), curriculum diffing (`unknownProgressIds`), and **Progress Backup** exports (`ProfileError`, `BACKUP_MAX_BYTES`, `BACKUP_APP`, `BACKUP_VERSION`, `MAX_NAME_LENGTH`, `serializeBackup`, `parseBackupDocument`, `readBackupFile`, `validateProfile`).
   - Add a `createGuestStore(adapters)` factory inside the Profile module that owns the `komorebi.study.v1` storage key, `savedRaw` optimistic concurrency snapshot, `storageOK` health flag, in-memory state (`version`, `activeProfileId`, `profiles`), and external `storage`-event reload handling.
   - Expose a small cohesive controller **interface**: `load()`, `reload()`, `activeProfile()`, `profiles()`, `storageOK()`, `saveProfile(profile)`, `selectProfile(profileId)`, `addProfile(name)`, and `importProfile(validatedProfile)`.
2. **Seam and adapters**:
   - Keep the Profile module completely zero-import (no imports from the Learning Engine, Cloud Sync, or Browser UI modules) so it has no circular dependencies or import-tag coupling.
   - Inject external dependencies into `createGuestStore(adapters)`:
     - `storage`: a storage **adapter** (`getItem`, `setItem`), defaulting safely to browser `localStorage` when available.
     - `createProfile`: a factory **adapter** `(name) => profile` (supplied from the Learning Engine by the Browser UI module, with an internal minimal fallback for standalone use).
     - `randomId`: an ID generator **adapter** defaulting to `globalThis.crypto?.randomUUID` with a safe fallback, used when assigning fresh IDs to imported **Guest Profiles**.
     - `hooks`: optional callbacks `{ onConflict, onStorageWarning, onChange }` so the Profile module never imports DOM selectors, `toast`, or session teardown helpers.
3. **Cross-tab optimistic concurrency and degraded-storage semantics**:
   - `load()` reads and validates stored JSON; on invalid/corrupted data or storage read errors, it sets `storageOK` to `false` without writing to storage and initializes an in-memory `Learner 1` **Guest Profile**.
   - Mutating writes (`saveProfile`, `selectProfile`, `addProfile`, `importProfile`) return a boolean (`true` when the caller may proceed, `false` when a cross-tab conflict aborted the write), matching the `true`/`false` contract expected by `saveProfileRaw` and the **Study Session** / **Practice in Context** controllers.
   - When `storageOK` is `false`, writes update in-memory state, invoke `onStorageWarning`, and return `true` without touching browser storage so the learner can continue studying and export a **Progress Backup**.
   - Before writing, if `storage.getItem` no longer equals `savedRaw`, the store reloads the latest valid state from storage (updating `savedRaw` and `storageOK`), invokes `onConflict`, and returns `false`.
   - If `storage.setItem` throws, the store sets `storageOK` to `false`, keeps the in-memory update, invokes `onStorageWarning`, and returns `true`.
   - `reload()` re-reads storage (used on external `storage` events for the guest storage key) and updates `savedRaw`, `storageOK`, and in-memory state.
4. **Canonical Progress Backup import & guest preparation**:
   - The Browser UI module calls `readBackupFile(file)` directly inside `importProgress`, eliminating the duplicated 8 MB size limit, JSON parse, `app`, and `version` checks.
   - Keep the Cloud Account emptiness guard and cloud save branch inside the Browser UI module for now (leaving unified guest-vs-cloud routing for the later profile-repository refactor).
   - For guest imports, `guestStore.importProfile(validatedProfile)` assigns a fresh unique ID via `randomId`, clamps the name to at most 38 characters plus ` (imported)` (staying within `MAX_NAME_LENGTH`), appends the **Guest Profile**, sets it active, and persists through the same cross-tab conflict guard.
5. **Browser UI simplification and cache-busting tag**:
   - Delete `validateProfile`, `readState`, `persist`, `guestProfile`, `KEY`, `savedRaw`, and `storageOK` globals from the Browser UI module; read `guestStore.activeProfile()`, `guestStore.profiles()`, and `guestStore.storageOK()` instead.
   - Route Cloud Sync validation directly to the Profile module's `validateProfile`, and route profile-picker switching/addition, `saveProfileRaw` guest writes, and external `storage` events through `guestStore`.
   - Bump the Profile module `?v=` cache-busting tag consistently across all modules that import it (Browser UI and **Study Session**) to `?v=20261205-profile-store` so browsers never execute stale cached Profile code.

## Testing Decisions

- **Single primary testing seam**: Test directly at the Profile module **interface** (`createGuestStore`, `readBackupFile`, `parseBackupDocument`, `serializeBackup`, `validateProfile`), injecting an in-memory `storage` **adapter** plus deterministic `createProfile` and `randomId` **adapters** and spy `hooks`. Do not slice code out of the Browser UI module inside `node:vm`.
- **Dedicated Profile test suite**: Add a new test suite for the Profile module covering:
  - Empty storage initialization without eager writes, valid multi-profile reload preserving unknown **Subject** IDs and `contextPractice`, and fallback when `activeProfileId` is missing.
  - Corrupted JSON / invalid profile / throwing `getItem` preserving raw storage bytes, flipping `storageOK()` to `false`, and permitting in-memory study + `onStorageWarning` without overwriting storage.
  - `setItem` failure (e.g., quota exceeded) preserving in-memory state, flipping `storageOK()` to `false`, and firing `onStorageWarning`.
  - Cross-tab conflict (`getItem` changed externally before write): aborts overwrite, reloads latest storage state, resets `savedRaw`, returns `false`, and fires `onConflict`.
  - External `reload()` syncing state and `savedRaw` cleanly after another tab writes.
  - `selectProfile`, `addProfile` (including blank-name rejection), `saveProfile`, and `importProfile` (new ID, ` (imported)` name clamping within `MAX_NAME_LENGTH`, activation, and persistence).
  - Full `readBackupFile` integration error paths (missing file, negative/missing size, `> BACKUP_MAX_BYTES`, malformed JSON, wrong `app` or `version`, invalid profile schema) leaving guest storage unchanged.
- **Release-readiness test alignment**: Update the existing asset-tag assertion in the **Practice in Context** test suite to expect `?v=20261205-profile-store` on the Profile module import, while keeping existing **Practice in Context** backup round-trip tests intact.
- **Prior art**: Follow the `node:test` + `node:assert/strict` factory-harness + in-memory storage **adapter** pattern used in the **Study Session** and Cloud Sync tests.

## Out of Scope

- Merging guest storage and Cloud Sync (`sync`, `cloud`, `saveProfileRaw`, `uploadGuest`, Cloud Account backup import branching) into a unified profile repository (tracked separately as Candidate 5).
- Consolidating kanji reading classification (`primaryType` and other-reading hints) across the Learning Engine, quiz helpers, and Browser UI (Candidate 4).
- Replacing manual `?v=` ES module import query strings project-wide (Candidate 6).
- Modifying **Progress Backup** JSON schema (`version: 1`) or `komorebi.study.v1` local storage schema.

## Further Notes

- Canonical domain terms (**Learner Profile**, **Guest Profile**, **Progress Backup**, **Subject**, **Study Session**, **Practice in Context**) are recorded in the project domain glossary and should be used consistently across module comments, symbols, and tests.
- Backward compatibility of `komorebi.study.v1` and **Progress Backup** v1 documents is a hard constraint so existing learners' **Guest Profiles** and exported files continue loading losslessly.
