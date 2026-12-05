# 02: Canonical Progress Backup import and guest import isolation

**What to build:** Add **Progress Backup** import preparation (`importProfile`) to `createGuestStore` so imported **Learner Profiles** receive a fresh unique ID, a safely clamped ` (imported)` display name within `MAX_NAME_LENGTH`, and conflict-checked persistence; update the Browser UI module's `importProgress` flow to call `readBackupFile` directly—eliminating its duplicated 8 MB, JSON, `app`, and `version` checks while preserving its Cloud Account emptiness guard and existing guest `persist` behavior until the Ticket 03 cutover; and add direct automated coverage for `importProfile` and `readBackupFile` error paths.

**Blocked by:** 01: Guest Profile store seam, lossless loading, and conflict/degraded-storage protection

**Status:** ready-for-agent

- [ ] `createGuestStore` exposes `importProfile(validatedProfile)` which creates a lossless deep copy (never mutating the caller's input), assigns a fresh unique ID via the injected `randomId` **adapter**, formats the display name as `name.slice(0, 38) + ' (imported)'` (staying within `MAX_NAME_LENGTH = 50`), appends the **Guest Profile** to `profiles`, sets it as `activeProfileId`, and persists through the same cross-tab conflict and `storageOK` path (returning `true`/`false`).
- [ ] Browser UI `importProgress(file)` delegates file-size checking, JSON parsing, `app`/`version` header validation, and `validateProfile` to `readBackupFile(file)` from the Profile module, deleting the inline `8000000`, `JSON.parse`, and `data.app` / `data.version` checks while preserving its toast error reporting and Cloud Account emptiness guard.
- [ ] Profile test suite verifies `importProfile` (new ID assignment via deterministic `randomId`, long-name clamping within `MAX_NAME_LENGTH`, lossless **Subject** and `contextPractice` preservation, activation, and cross-tab conflict handling) alongside `readBackupFile` rejection paths (missing file, invalid size, `> BACKUP_MAX_BYTES`, invalid JSON, wrong `app` or `version`, invalid profile schema) leaving guest storage unchanged.
- [ ] All existing tests pass green with no regressions in Cloud Account or guest backup import flows.
