/**
 * Lossless learner-profile validation. A valid profile is returned as an exact deep copy:
 * no defaults are filled in, no fields are dropped, and subject IDs that this version of the
 * curriculum does not know (future levels, levels that failed to load) are kept as they are.
 * Only structurally broken data is rejected. Saving happens elsewhere, and only after a
 * learning event or an explicit user action, so loading never rewrites a stored profile.
 */
export const MAX_NAME_LENGTH = 50;
export const BATCH_SIZES = Object.freeze([3, 5, 10]);
export const REVIEW_BATCH_SIZES = Object.freeze([10, 20, 50, 0]);
export const DAILY_LESSON_TARGETS = Object.freeze([5, 10, 15, 20, 0]); // 0 = unlimited

export class ProfileError extends Error {
  constructor(message) { super(message); this.name = 'ProfileError'; this.code = 'INVALID_PROFILE'; }
}

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const deepCopy = (value) => JSON.parse(JSON.stringify(value));

export function validateProfile(value) {
  if (!isPlainObject(value) || typeof value.name !== 'string' || !value.name.trim() || value.name.length > MAX_NAME_LENGTH || !isPlainObject(value.progress)) {
    throw new ProfileError('This is not a valid Komorebi backup.');
  }
  if (value.id !== undefined && typeof value.id !== 'string') throw new ProfileError('This is not a valid Komorebi backup.');
  for (const [id, entry] of Object.entries(value.progress)) {
    if (!id || !isPlainObject(entry) || !Number.isInteger(entry.stage) || entry.stage < 1 || entry.stage > 9 ||
      (entry.stage < 9 && (!Number.isFinite(entry.availableAt) || entry.availableAt < 0))) {
      throw new ProfileError('This backup contains invalid review dates or stages.');
    }
  }
  if (value.unlockedLevel !== undefined && (!Number.isInteger(value.unlockedLevel) || value.unlockedLevel < 1)) {
    throw new ProfileError('This backup contains an invalid level.');
  }
  if (value.contextPractice !== undefined) {
    if (!isPlainObject(value.contextPractice)) {
      throw new ProfileError('This backup contains invalid practice-in-context data.');
    }
    for (const [packId, entry] of Object.entries(value.contextPractice)) {
      if (!packId || !isPlainObject(entry) || !Number.isFinite(entry.completedAt) || entry.completedAt < 0 ||
        !Array.isArray(entry.patterns) || !entry.patterns.every((p) => typeof p === 'string' && p) ||
        !isPlainObject(entry.lastScore) || !Number.isInteger(entry.lastScore.correct) || !Number.isInteger(entry.lastScore.total) ||
        entry.lastScore.total <= 0 || entry.lastScore.correct < 0 || entry.lastScore.correct > entry.lastScore.total) {
        throw new ProfileError('This backup contains invalid practice-in-context data.');
      }
      if (entry.missedQuestions !== undefined && (!Array.isArray(entry.missedQuestions) || !entry.missedQuestions.every((q) => typeof q === 'string' && q))) {
        throw new ProfileError('This backup contains invalid practice-in-context data.');
      }
      if (entry.followUp !== undefined) {
        if (!isPlainObject(entry.followUp) ||
          !Number.isInteger(entry.followUp.attempted) || entry.followUp.attempted < 0 ||
          !Number.isInteger(entry.followUp.correct) || entry.followUp.correct < 0 || entry.followUp.correct > entry.followUp.attempted ||
          (entry.followUp.workedExamplesShown !== undefined && (!Number.isInteger(entry.followUp.workedExamplesShown) || entry.followUp.workedExamplesShown < 0)) ||
          (entry.followUp.items !== undefined && !isPlainObject(entry.followUp.items))) {
          throw new ProfileError('This backup contains invalid practice-in-context data.');
        }
      }
    }
  }
  return deepCopy(value);
}

export const batchSizeOf = (profile) => BATCH_SIZES.includes(profile?.settings?.batchSize) ? profile.settings.batchSize : 5;
export const reviewBatchSizeOf = (profile) => REVIEW_BATCH_SIZES.includes(profile?.settings?.reviewBatchSize) ? profile.settings.reviewBatchSize : 0;
export const dailyLessonTargetOf = (profile) => DAILY_LESSON_TARGETS.includes(profile?.settings?.dailyLessonTarget) ? profile.settings.dailyLessonTarget : 15;

/** Progress IDs that the loaded curriculum does not contain (kept, never deleted). */
export function unknownProgressIds(profile, knownIds) {
  return Object.keys(profile?.progress || {}).filter((id) => !knownIds.has(id));
}

/** Pretty-printed full-course backups are ~2.7 MB; 8 MB leaves headroom for extra fields. */
export const BACKUP_MAX_BYTES = 8_000_000;
export const BACKUP_APP = 'komorebi';
export const BACKUP_VERSION = 1;

/** Serialize a learner profile the same way Settings → Export does (pretty-printed). */
export function serializeBackup(profile, { exportedAt = new Date().toISOString() } = {}) {
  return `${JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, exportedAt, profile }, null, 2)}\n`;
}

/** Validate a parsed backup document and return a lossless profile copy. */
export function parseBackupDocument(data) {
  if (!data || data.app !== BACKUP_APP || data.version !== BACKUP_VERSION) {
    throw new ProfileError('Please choose a Komorebi progress backup.');
  }
  return validateProfile(data.profile);
}

/**
 * Read a File-like backup ({ size, text() }) through the real size check + parse path.
 * Oversized or invalid input throws; the caller leaves existing progress untouched.
 */
export async function readBackupFile(file) {
  if (!file) throw new ProfileError('Please choose a Komorebi progress backup.');
  if (!Number.isFinite(file.size) || file.size < 0) throw new ProfileError('Please choose a Komorebi progress backup.');
  if (file.size > BACKUP_MAX_BYTES) {
    throw new ProfileError(`Please choose a Komorebi backup smaller than ${BACKUP_MAX_BYTES / 1_000_000} MB.`);
  }
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { throw new ProfileError('That backup could not be imported. Your progress is unchanged.'); }
  return parseBackupDocument(data);
}

export const GUEST_STORAGE_KEY = 'komorebi.study.v1';
export const DRAFT_KEY = 'komorebi.cloud-draft.v1';

function defaultRandomId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Create a Guest Profile store backed by an injected storage adapter.
 * Owns komorebi.study.v1 persistence, lossless loading, degraded-storage fallback,
 * and cross-tab optimistic concurrency checks without touching DOM globals.
 */
export function createGuestStore(adapters = {}) {
  const storage = adapters.storage !== undefined ? adapters.storage : defaultStorage();
  const randomId = adapters.randomId || defaultRandomId;
  const createProfile = adapters.createProfile || ((name) => ({
    id: randomId(),
    name,
    unlockedLevel: 1,
    progress: {},
    settings: { batchSize: 5, reviewBatchSize: 0, dailyLessonTarget: 15 },
  }));
  const hooks = adapters.hooks || {};

  let state = null;
  let savedRaw = null;
  let isStorageOK = true;

  function readState() {
    isStorageOK = true;
    try {
      if (!storage || typeof storage.getItem !== 'function') {
        throw new Error('Storage unavailable');
      }
      savedRaw = storage.getItem(GUEST_STORAGE_KEY);
      if (savedRaw) {
        const data = JSON.parse(savedRaw);
        if (!isPlainObject(data) || data.version !== 1 || !Array.isArray(data.profiles) || !data.profiles.length) {
          throw new Error('Invalid saved data');
        }
        data.profiles = data.profiles.map(validateProfile);
        if (!data.profiles.some((p) => p.id === data.activeProfileId)) {
          data.activeProfileId = data.profiles[0].id;
        }
        return data;
      }
    } catch {
      isStorageOK = false;
    }
    const fallback = createProfile('Learner 1');
    return { version: 1, activeProfileId: fallback.id, profiles: [fallback] };
  }

  function ensureLoaded() {
    if (!state) state = readState();
    return state;
  }

  function load() {
    state = readState();
    return state;
  }

  function reload() {
    state = readState();
    hooks.onChange?.(state);
    return state;
  }

  function persistDegraded(next, message) {
    isStorageOK = false;
    state = next;
    hooks.onStorageWarning?.(message);
    hooks.onChange?.(state);
    return true;
  }

  function persist(next) {
    if (!isStorageOK) {
      return persistDegraded(next, 'Saving is unavailable. Export a backup before you close this tab.');
    }
    try {
      const current = storage.getItem(GUEST_STORAGE_KEY);
      if (current !== savedRaw) {
        state = readState();
        hooks.onConflict?.();
        hooks.onChange?.(state);
        return false;
      }
      const raw = JSON.stringify(next);
      storage.setItem(GUEST_STORAGE_KEY, raw);
      savedRaw = raw;
      state = next;
      hooks.onChange?.(state);
      return true;
    } catch {
      return persistDegraded(next, 'Your browser could not save. Export a backup before closing.');
    }
  }

  function saveProfile(profile) {
    const current = ensureLoaded();
    return persist({
      ...current,
      profiles: current.profiles.map((p) => (p.id === profile.id ? profile : p)),
    });
  }

  function selectProfile(profileId) {
    const current = ensureLoaded();
    if (!current.profiles.some((p) => p.id === profileId)) return false;
    return persist({ ...current, activeProfileId: profileId });
  }

  function addProfile(name) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) return false;
    const current = ensureLoaded();
    const profile = createProfile(trimmed);
    return persist({
      ...current,
      activeProfileId: profile.id,
      profiles: [...current.profiles, profile],
    });
  }

  function importProfile(validatedProfile) {
    const current = ensureLoaded();
    const imported = deepCopy(validatedProfile);
    imported.id = randomId();
    imported.name = `${imported.name.slice(0, 38)} (imported)`;
    return persist({
      ...current,
      activeProfileId: imported.id,
      profiles: [...current.profiles, imported],
    });
  }

  return {
    load,
    reload,
    activeProfile() {
      const current = ensureLoaded();
      return current.profiles.find((p) => p.id === current.activeProfileId) || current.profiles[0];
    },
    profiles() {
      return ensureLoaded().profiles;
    },
    storageOK() {
      return isStorageOK;
    },
    saveProfile,
    selectProfile,
    addProfile,
    importProfile,
  };
}

function defaultEvents() {
  return typeof globalThis.addEventListener === 'function' ? globalThis : null;
}

const DEFAULT_CLOUD_ADAPTER = Object.freeze({
  isConfigured: () => false,
  getSession: () => null,
});

/**
 * Create the unified Profile Store behind one HTML-free seam.
 * Manages Guest Profile persistence (and, in subsequent steps, Cloud Account sync and auth).
 */
export function createProfileStore(adapters = {}) {
  const storage = adapters.storage !== undefined ? adapters.storage : defaultStorage();
  const randomId = adapters.randomId || defaultRandomId;
  const newProfile = adapters.newProfile || ((name = 'Learner 1', id = randomId()) => ({
    id,
    name,
    unlockedLevel: 1,
    progress: {},
    settings: { batchSize: 5, reviewBatchSize: 0, dailyLessonTarget: 15 },
  }));
  const cloud = adapters.cloud || DEFAULT_CLOUD_ADAPTER;
  const events = adapters.events !== undefined ? adapters.events : defaultEvents();
  const hooks = adapters.hooks || {};
  void events; // Wired in auth/cross-tab lifecycle

  let pendingGuestOutcome = null;
  const guestStore = createGuestStore({
    storage,
    randomId,
    createProfile: (name) => newProfile(name),
    hooks: {
      onConflict: () => {
        pendingGuestOutcome = {
          conflict: true,
          notice: 'Progress changed in another tab. Your latest saved progress has been loaded. Please retry.',
        };
      },
      onStorageWarning: (message) => {
        pendingGuestOutcome = {
          storageWarning: true,
          notice: message,
        };
      },
    },
  });

  function emitChange() {
    hooks.onChange?.(view());
  }

  function emitOwnerChange(reason, notice = null) {
    const current = view();
    hooks.onOwnerChange?.({
      reason,
      mode: current.mode,
      ownerId: current.ownerId,
      notice,
    });
  }

  function view() {
    const active = guestStore.activeProfile();
    const profiles = guestStore.profiles();
    const storageOK = guestStore.storageOK();
    const configured = Boolean(cloud?.isConfigured?.());
    return Object.freeze({
      mode: 'guest',
      ownerId: active.id,
      profile: active,
      busy: false,
      busyMessage: null,
      guest: Object.freeze({
        activeId: active.id,
        profiles,
        storageOK,
        activeSubjectCount: Object.keys(active.progress || {}).length,
      }),
      cloud: Object.freeze({
        configured,
        signedIn: false,
        userId: null,
        email: null,
        revision: 0,
        hasPending: false,
        placeholder: false,
        error: '',
        errorCode: '',
      }),
      capabilities: Object.freeze({
        canSave: true,
        canSignOut: false,
        canTransferGuest: false,
        canImportBackup: true,
        importTarget: 'guest',
      }),
    });
  }

  async function start() {
    guestStore.load();
    return {
      ok: true,
      recovery: false,
      notice: null,
      error: null,
      code: null,
    };
  }

  function dispose() {
    // Listeners will be detached here when registered in start()
  }

  function runGuestMutation(mutate, ownerReason = null, successNotice = null) {
    pendingGuestOutcome = null;
    const ok = mutate();
    const outcome = pendingGuestOutcome;
    pendingGuestOutcome = null;
    if (!ok) {
      if (outcome?.conflict) {
        emitOwnerChange('guest-conflict', outcome.notice);
        emitChange();
        return { ok: false, blocked: false, notice: outcome.notice };
      }
      return { ok: false, blocked: false, notice: null };
    }
    const notice = outcome?.storageWarning ? outcome.notice : successNotice;
    if (ownerReason) emitOwnerChange(ownerReason, notice);
    emitChange();
    return { ok: true, blocked: false, notice };
  }

  async function save(nextOrUpdater) {
    const current = guestStore.activeProfile();
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(deepCopy(current)) : nextOrUpdater;
    return runGuestMutation(() => guestStore.saveProfile(next));
  }

  function selectGuest(profileId) {
    return runGuestMutation(() => guestStore.selectProfile(profileId), 'guest-select');
  }

  function createGuest(name) {
    return runGuestMutation(() => guestStore.addProfile(name), 'guest-add');
  }

  async function importBackup(file) {
    let validated;
    try {
      validated = await readBackupFile(file);
    } catch (error) {
      return {
        ok: false,
        blocked: false,
        notice: error instanceof ProfileError
          ? error.message
          : (error?.message || 'That backup could not be imported. Your progress is unchanged.'),
      };
    }
    return runGuestMutation(
      () => guestStore.importProfile(validated),
      'guest-import',
      'Backup imported as a new learner profile.',
    );
  }

  return Object.freeze({
    start,
    dispose,
    view,
    save,
    selectGuest,
    createGuest,
    importBackup,
  });
}
