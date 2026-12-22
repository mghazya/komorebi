import { AUTH_STORAGE_KEY, validateNewPassword, validatePasswordChange } from './cloud.mjs';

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
const SAVE_BLOCKED_NOTICE = 'Resolve cloud sync first so your progress can be saved safely.';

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
function createGuestStore(adapters = {}) {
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
  const cleanupNotifications = typeof adapters.cleanupNotifications === 'function' ? adapters.cleanupNotifications : null;
  const canBackgroundRefresh = typeof adapters.canBackgroundRefresh === 'function' ? adapters.canBackgroundRefresh : () => true;
  const redirectTo = typeof adapters.redirectTo === 'function' ? adapters.redirectTo : null;
  const hooks = adapters.hooks || {};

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

  const cloudState = {
    profile: null,
    revision: 0,
    error: '',
    errorCode: '',
    pending: null,
    ownerId: null,
    email: null,
    placeholder: false,
  };
  let epoch = 0;
  let busy = false;
  let busyMessage = null;
  let pendingConnect = null;
  let listenersAttached = false;

  const isCloudConfigured = () => Boolean(typeof cloud?.isConfigured === 'function' ? cloud.isConfigured() : cloud?.isConfigured);
  const currentSession = () => cloud?.getSession?.() || null;
  const currentUserId = () => currentSession()?.user?.id || null;
  const draftKeyFor = (userId) => `${DRAFT_KEY}:${userId}`;

  function resetCloud(ownerId = null, email = null) {
    epoch += 1;
    Object.assign(cloudState, {
      profile: null,
      revision: 0,
      error: '',
      errorCode: '',
      pending: null,
      ownerId,
      email,
      placeholder: false,
    });
  }

  function setBusy(value, message = 'Saving your progress…') {
    busy = Boolean(value);
    busyMessage = busy ? message : null;
    emitChange();
  }

  function readDraft(userId) {
    let draft;
    try {
      draft = JSON.parse(storage?.getItem?.(draftKeyFor(userId)) || 'null');
    } catch {
      return null;
    }
    if (!draft || draft.userId !== userId || !Number.isInteger(draft.revision) || draft.revision < 0) return null;
    if (!draft.profile?.id || draft.profile.id !== userId) return null;
    try {
      const profile = validateProfile(draft.profile);
      profile.id = userId;
      return { userId, profile, revision: draft.revision };
    } catch {
      return null;
    }
  }

  function saveDraft(draft) {
    if (!draft) return true;
    try {
      storage?.setItem?.(draftKeyFor(draft.userId), JSON.stringify(draft));
      return true;
    } catch {
      return false;
    }
  }

  function clearDraft(userId) {
    try {
      storage?.removeItem?.(draftKeyFor(userId));
    } catch { /* ignore */ }
    if (cloudState.pending?.userId === userId) cloudState.pending = null;
  }

  function placeholderFor(user) {
    const profile = newProfile(user.email?.split('@')[0] || 'Learner', user.id);
    profile.id = user.id;
    return profile;
  }

  async function settle() {
    busy = false;
    busyMessage = null;
    emitChange();
    if (!pendingConnect) return;
    const { ownerReason } = pendingConnect;
    pendingConnect = null;
    await connect();
    if (ownerReason) emitOwnerChange(ownerReason, null);
  }

  async function connect() {
    if (busy) {
      if (!pendingConnect) pendingConnect = { ownerReason: null };
      return;
    }
    const auth = currentSession();
    if (!auth) {
      pendingConnect = null;
      resetCloud(null, null);
      emitChange();
      return;
    }
    const userId = auth.user.id;
    const email = auth.user.email || null;
    if (cloudState.ownerId !== userId) resetCloud(userId, email);
    else cloudState.email = email;
    const capturedEpoch = ++epoch;
    setBusy(true, 'Loading your study space…');
    try {
      const record = await cloud.loadProfile();
      if (capturedEpoch !== epoch || currentUserId() !== userId) return;
      const profile = record ? validateProfile(record.profile) : placeholderFor(auth.user);
      profile.id = userId;
      Object.assign(cloudState, {
        profile,
        revision: record?.revision || 0,
        error: '',
        errorCode: '',
        placeholder: false,
        ownerId: userId,
        email,
      });
      const draft = readDraft(userId);
      if (draft) {
        Object.assign(cloudState, {
          pending: draft,
          profile: draft.profile,
          error: 'Some progress from a previous visit still needs to be synced.',
          errorCode: 'PENDING',
        });
      }
    } catch (error) {
      if (capturedEpoch !== epoch || currentUserId() !== userId) return;
      cloudState.error = error?.message || 'Cloud progress could not be loaded.';
      cloudState.errorCode = error?.code || 'ERROR';
      if (!cloudState.profile) {
        cloudState.profile = placeholderFor(auth.user);
        cloudState.placeholder = true;
      }
    } finally {
      await settle();
    }
  }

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
    const activeGuest = guestStore.activeProfile();
    const guestProfiles = guestStore.profiles();
    const storageOK = guestStore.storageOK();
    const configured = isCloudConfigured();
    const session = currentSession();
    const inCloud = Boolean(cloudState.profile);
    const mode = inCloud ? 'cloud' : 'guest';
    const activeProfile = inCloud ? cloudState.profile : activeGuest;
    const guestSubjectCount = Object.keys(activeGuest.progress || {}).length;
    const cloudSubjectCount = inCloud ? Object.keys(cloudState.profile.progress || {}).length : 0;
    const hasCloudError = inCloud && Boolean(cloudState.error);
    const cloudSaveBlocked = inCloud && (hasCloudError || cloudState.placeholder);
    const canSave = !busy && !cloudSaveBlocked;
    const saveBlockedNotice = cloudSaveBlocked ? SAVE_BLOCKED_NOTICE : null;
    const canImportBackup = inCloud
      ? (!busy && !hasCloudError && !cloudState.placeholder && cloudSubjectCount === 0)
      : !busy;
    const canTransferGuest = inCloud
      && !busy
      && !hasCloudError
      && !cloudState.placeholder
      && cloudSubjectCount === 0
      && guestSubjectCount > 0;

    return Object.freeze({
      mode,
      ownerId: inCloud ? (cloudState.ownerId || activeProfile.id) : activeGuest.id,
      profile: activeProfile,
      busy,
      busyMessage: busy ? busyMessage : null,
      guest: Object.freeze({
        activeId: activeGuest.id,
        profiles: guestProfiles,
        storageOK,
        activeSubjectCount: guestSubjectCount,
      }),
      cloud: Object.freeze({
        configured,
        signedIn: Boolean(session),
        userId: inCloud ? cloudState.ownerId : (session?.user?.id || null),
        email: inCloud ? (session?.user?.email || cloudState.email) : (session?.user?.email || null),
        revision: cloudState.revision,
        hasPending: Boolean(cloudState.pending),
        placeholder: cloudState.placeholder,
        error: cloudState.error,
        errorCode: cloudState.errorCode,
      }),
      capabilities: Object.freeze({
        canSave,
        saveBlockedNotice,
        canSignOut: inCloud && !busy && !cloudState.pending,
        canTransferGuest,
        canImportBackup,
        importTarget: mode,
      }),
    });
  }

  async function onStorage(e) {
    if (e?.key === AUTH_STORAGE_KEY) {
      const userId = currentUserId() || null;
      if (userId !== cloudState.ownerId) {
        resetCloud(userId, currentSession()?.user?.email || null);
        if (userId) {
          if (busy) {
            pendingConnect = { ownerReason: 'external-auth' };
            emitChange();
          } else {
            await connect();
            emitOwnerChange('external-auth', null);
          }
        } else {
          pendingConnect = null;
          emitChange();
          emitOwnerChange('external-auth', null);
        }
      }
      return;
    }
    if (e?.key === GUEST_STORAGE_KEY && !currentSession() && !cloudState.profile) {
      guestStore.reload();
      const notice = 'Latest guest progress loaded from another tab.';
      emitOwnerChange('external-guest', notice);
      emitChange();
    }
  }

  function onFocus() {
    if (currentSession() && !busy && !cloudState.error && canBackgroundRefresh()) {
      return connect();
    }
    return undefined;
  }

  async function start() {
    if (!listenersAttached && events?.addEventListener) {
      events.addEventListener('storage', onStorage);
      events.addEventListener('focus', onFocus);
      listenersAttached = true;
    }
    guestStore.load();
    let recovery = false;
    if (isCloudConfigured() && typeof cloud?.initializeFromUrl === 'function') {
      try {
        const incoming = await cloud.initializeFromUrl();
        recovery = Boolean(incoming?.recovery);
      } catch (error) {
        const message = error?.message || 'This email link is invalid or expired.';
        const code = error?.code || 'AUTH_ERROR';
        cloudState.error = message;
        cloudState.errorCode = code;
        emitChange();
        return {
          ok: false,
          recovery: false,
          notice: message,
          error: message,
          code,
        };
      }
    }
    if (currentSession()) {
      await connect();
    }
    return {
      ok: true,
      recovery,
      notice: null,
      error: null,
      code: null,
    };
  }

  function dispose() {
    if (listenersAttached && events?.removeEventListener) {
      events.removeEventListener('storage', onStorage);
      events.removeEventListener('focus', onFocus);
      listenersAttached = false;
    }
  }

  function saveOutcome(ok, { blocked = false, stale = false, notice = null } = {}) {
    return { ok: Boolean(ok), blocked: Boolean(blocked), stale: Boolean(stale), notice: notice ?? null };
  }

  function busyGuard() {
    if (!busy) return null;
    return { ok: false, blocked: true, notice: 'Please wait for the current sync to finish.' };
  }

  function saveBusyGuard() {
    const blocked = busyGuard();
    return blocked ? saveOutcome(false, { blocked: true, notice: blocked.notice }) : null;
  }

  function applyGuestMutation(mutate, ownerReason = null, successNotice = null) {
    pendingGuestOutcome = null;
    const ok = mutate();
    const outcome = pendingGuestOutcome;
    pendingGuestOutcome = null;
    if (!ok) {
      if (outcome?.conflict) {
        emitOwnerChange('guest-conflict', outcome.notice);
        emitChange();
        return { ok: false, conflict: true, notice: outcome.notice };
      }
      return { ok: false, conflict: false, notice: null };
    }
    const notice = outcome?.storageWarning ? outcome.notice : successNotice;
    if (ownerReason) emitOwnerChange(ownerReason, notice);
    emitChange();
    return { ok: true, conflict: false, notice };
  }

  function runGuestMutation(mutate, ownerReason = null, successNotice = null) {
    const blocked = busyGuard();
    if (blocked) return blocked;
    if (cloudState.profile) {
      return {
        ok: false,
        blocked: true,
        notice: 'Guest profile actions are unavailable while signed in to a cloud account.',
      };
    }
    const result = applyGuestMutation(mutate, ownerReason, successNotice);
    return { ok: result.ok, blocked: false, notice: result.notice };
  }

  async function pushPending(draftWarning = null) {
    const blocked = saveBusyGuard();
    if (blocked) return blocked;
    if (!cloudState.pending) {
      return saveOutcome(false);
    }
    const draft = deepCopy(cloudState.pending);
    if (currentUserId() !== draft.userId || cloudState.ownerId !== draft.userId || draft.profile?.id !== draft.userId) {
      cloudState.error = 'Sign in again as the account that owns this progress.';
      cloudState.errorCode = 'AUTH_REQUIRED';
      emitChange();
      return saveOutcome(false, { notice: cloudState.error });
    }
    const capturedEpoch = epoch;
    const ownerId = draft.userId;
    setBusy(true, 'Saving your progress…');
    try {
      const result = await cloud.saveProfile(draft.profile, draft.revision);
      if (capturedEpoch !== epoch || currentUserId() !== ownerId) {
        return saveOutcome(false, { stale: true });
      }
      const savedProfile = validateProfile(result.profile);
      savedProfile.id = ownerId;
      Object.assign(cloudState, {
        profile: savedProfile,
        revision: result.revision,
        error: '',
        errorCode: '',
        placeholder: false,
      });
      clearDraft(ownerId);
      return saveOutcome(true, { notice: draftWarning });
    } catch (error) {
      if (capturedEpoch !== epoch || (currentUserId() && currentUserId() !== ownerId)) {
        return saveOutcome(false, { stale: true });
      }
      Object.assign(cloudState, {
        profile: draft.profile,
        error: error?.message || 'Saving failed.',
        errorCode: error?.code || 'ERROR',
      });
      return saveOutcome(false, { notice: error?.message || 'Saving failed.' });
    } finally {
      await settle();
    }
  }

  async function save(nextOrUpdater) {
    const blocked = saveBusyGuard();
    if (blocked) return blocked;
    if (!cloudState.profile) {
      const current = guestStore.activeProfile();
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(deepCopy(current)) : nextOrUpdater;
      const result = applyGuestMutation(() => guestStore.saveProfile(next));
      return result.conflict
        ? saveOutcome(false, { stale: true })
        : saveOutcome(result.ok, { notice: result.notice });
    }
    if (cloudState.error || cloudState.placeholder) {
      return saveOutcome(false, { blocked: true, notice: SAVE_BLOCKED_NOTICE });
    }
    const auth = currentSession();
    if (!auth || auth.user.id !== cloudState.ownerId || cloudState.profile.id !== auth.user.id) {
      cloudState.error = 'Sign in again to save your cloud progress.';
      cloudState.errorCode = 'AUTH_REQUIRED';
      emitChange();
      return saveOutcome(false, { notice: cloudState.error });
    }
    const next = typeof nextOrUpdater === 'function'
      ? nextOrUpdater(deepCopy(cloudState.profile))
      : deepCopy(nextOrUpdater);
    next.id = auth.user.id;
    cloudState.pending = { userId: auth.user.id, profile: next, revision: cloudState.revision };
    const draftSaved = saveDraft(cloudState.pending);
    const draftWarning = draftSaved
      ? null
      : 'Unsynced progress could not be backed up on this device. Export it before closing.';
    return pushPending(draftWarning);
  }

  async function retry() {
    const blocked = busyGuard();
    if (blocked) return { ...blocked, needsAuth: false };
    if (cloudState.errorCode === 'AUTH_REQUIRED' || !currentSession()) {
      return {
        ok: false,
        blocked: false,
        needsAuth: true,
        notice: cloudState.error || 'Sign in again to continue.',
      };
    }
    if (cloudState.pending && cloudState.pending.userId === currentUserId()) {
      const outcome = await pushPending();
      return { ...outcome, needsAuth: false };
    }
    await connect();
    return { ok: !cloudState.error, blocked: false, needsAuth: false, notice: cloudState.error || null };
  }

  async function reload() {
    const blocked = busyGuard();
    if (blocked) return blocked;
    const wasInCloud = view().mode === 'cloud';
    const id = currentUserId() || cloudState.ownerId;
    if (id) clearDraft(id);
    await connect();
    if (wasInCloud || view().mode === 'cloud') emitOwnerChange('cloud-reload', null);
    return { ok: !cloudState.error, blocked: false, notice: cloudState.error || null };
  }

  function selectGuest(profileId) {
    return runGuestMutation(() => guestStore.selectProfile(profileId), 'guest-select');
  }

  function createGuest(name) {
    return runGuestMutation(() => guestStore.addProfile(name), 'guest-add');
  }

  function cloudEmptyGuard(nonEmptyMessage) {
    const blocked = busyGuard();
    if (blocked) return blocked;
    if (!cloudState.profile) {
      return { ok: false, blocked: true, notice: 'Sign in to a cloud account first.' };
    }
    if (cloudState.error || cloudState.placeholder) {
      return { ok: false, blocked: true, notice: SAVE_BLOCKED_NOTICE };
    }
    if (Object.keys(cloudState.profile.progress || {}).length > 0) {
      return { ok: false, blocked: true, notice: nonEmptyMessage };
    }
    return null;
  }

  async function saveCloudBackup(validated) {
    const blocked = cloudEmptyGuard('Import is only available for an empty cloud account. Export the existing progress first.');
    if (blocked) return blocked;
    const outcome = await save(validated);
    if (!outcome.ok) return outcome;
    return {
      ok: true,
      blocked: false,
      notice: outcome.notice || 'Backup saved to your cloud account.',
    };
  }

  async function importBackup(file) {
    const blockedBusy = busyGuard();
    if (blockedBusy) return blockedBusy;
    const startedInCloud = Boolean(cloudState.profile);
    if (startedInCloud) {
      const blocked = cloudEmptyGuard('Import is only available for an empty cloud account. Export the existing progress first.');
      if (blocked) return blocked;
    }
    const capturedEpoch = epoch;
    const capturedOwner = cloudState.ownerId;
    if (startedInCloud) setBusy(true, 'Importing progress backup…');
    let validated;
    try {
      validated = await readBackupFile(file);
    } catch (error) {
      if (startedInCloud) await settle();
      return {
        ok: false,
        blocked: false,
        notice: error instanceof ProfileError
          ? error.message
          : (error?.message || 'That backup could not be imported. Your progress is unchanged.'),
      };
    }
    if (startedInCloud) {
      await settle();
      if (capturedEpoch !== epoch || currentUserId() !== capturedOwner) {
        return { ok: false, blocked: false, notice: null };
      }
    }
    if (cloudState.profile) {
      return saveCloudBackup(validated);
    }
    return runGuestMutation(
      () => guestStore.importProfile(validated),
      'guest-import',
      'Backup imported as a new learner profile.',
    );
  }

  const resolveRedirect = (options) => (options && options.redirectTo !== undefined ? options.redirectTo : redirectTo?.());

  function authErrorOutcome(error, fallbackMessage, defaultCode = 'AUTH_ERROR', extra = {}) {
    const message = error?.message || fallbackMessage;
    const code = error?.code || defaultCode;
    return { ok: false, blocked: false, ...extra, notice: message, error: message, code };
  }

  async function runAuthTask(
    busyLabel,
    { blockedExtra = {}, fallbackError = 'Request failed.', mapError } = {},
    task,
  ) {
    const blocked = busyGuard();
    if (blocked) return { ...blocked, ...blockedExtra, error: null, code: null };
    setBusy(true, busyLabel);
    try {
      return await task();
    } catch (error) {
      return mapError ? mapError(error) : authErrorOutcome(error, fallbackError, 'AUTH_ERROR', blockedExtra);
    } finally {
      if (busy || pendingConnect) await settle();
    }
  }

  function authenticateCloud(reason, busyLabel, runAuth) {
    return runAuthTask(
      busyLabel,
      {
        blockedExtra: { requiresEmailConfirmation: false },
        fallbackError: 'Sign-in failed.',
      },
      async () => {
        const result = await runAuth();
        if (result?.requiresEmailConfirmation) {
          return {
            ok: true,
            blocked: false,
            requiresEmailConfirmation: true,
            notice: 'Check your email for a confirmation link, then return to sign in. If email delivery is not configured, ask the app owner to create your family account.',
            error: null,
            code: null,
          };
        }
        await settle();
        await connect();
        const notice = !cloudState.error ? 'You’re signed in. Your progress is connected.' : null;
        emitOwnerChange(reason, notice);
        return {
          ok: true,
          blocked: false,
          requiresEmailConfirmation: false,
          notice,
          error: null,
          code: null,
        };
      },
    );
  }

  function signIn(email, password) {
    return authenticateCloud('sign-in', 'Signing in…', () => cloud.signIn(email, password));
  }

  function signUp(email, password, options = {}) {
    return authenticateCloud('sign-up', 'Creating your account…', () => cloud.signUp(email, password, resolveRedirect(options)));
  }

  function signOut() {
    if (!busy && cloudState.pending) {
      return Promise.resolve({
        ok: false,
        blocked: true,
        notice: 'Sync or export your pending progress before signing out.',
        error: null,
        code: null,
      });
    }
    return runAuthTask('Signing out…', { fallbackError: 'Sign-out failed.' }, async () => {
      let cleanupWarning = '';
      if (cleanupNotifications) {
        try {
          const cleanup = await cleanupNotifications();
          if (cleanup && cleanup.ok === false && cleanup.message) {
            cleanupWarning = cleanup.message;
          }
        } catch (error) {
          cleanupWarning = error?.message || 'Push notifications could not be cleaned up on this device.';
        }
      }
      await cloud.signOut();
      resetCloud(null, null);
      const notice = 'Signed out. Your cloud progress is safe.' + (cleanupWarning ? ` ${cleanupWarning}` : '');
      emitOwnerChange('sign-out', notice);
      return { ok: true, blocked: false, notice, error: null, code: null };
    });
  }

  function requestPasswordReset(email, options = {}) {
    return runAuthTask('Sending password reset…', { fallbackError: 'Could not send reset link.' }, async () => {
      await cloud.requestPasswordReset(email, resolveRedirect(options));
      return {
        ok: true,
        blocked: false,
        notice: 'If this account exists, a reset link will be sent. Check your inbox and spam folder.',
        error: null,
        code: null,
      };
    });
  }

  function setPassword({ password, confirmation, currentPassword } = {}) {
    const isRecovery = currentPassword === undefined;
    if (!busy) {
      const invalid = isRecovery
        ? validateNewPassword(password, confirmation)
        : validatePasswordChange(currentPassword, password, confirmation);
      if (invalid) {
        return Promise.resolve({
          ok: false,
          blocked: false,
          invalidField: null,
          authRequired: false,
          error: invalid,
          code: 'INVALID_PASSWORD',
          notice: invalid,
        });
      }
    }
    return runAuthTask(
      'Updating password…',
      {
        blockedExtra: { invalidField: null, authRequired: false },
        mapError: (error) => {
          const code = error?.code || 'ERROR';
          if (code === 'CURRENT_PASSWORD_INVALID') {
            return authErrorOutcome(
              { message: 'Current password is incorrect.', code },
              'Current password is incorrect.',
              code,
              { invalidField: 'current', authRequired: false },
            );
          }
          if (code === 'AUTH_REQUIRED') {
            const message = 'Your session has expired. Please sign in again.';
            if (cloudState.profile) {
              cloudState.error = message;
              cloudState.errorCode = 'AUTH_REQUIRED';
            }
            return authErrorOutcome({ message, code }, message, code, { invalidField: null, authRequired: true });
          }
          return authErrorOutcome(error, 'Could not update password.', 'ERROR', { invalidField: null, authRequired: false });
        },
      },
      async () => {
        if (isRecovery) await cloud.updatePassword(password);
        else await cloud.changePassword(currentPassword, password);
        return {
          ok: true,
          blocked: false,
          invalidField: null,
          authRequired: false,
          notice: 'Your password has been updated.',
          error: null,
          code: null,
        };
      },
    );
  }

  async function transferGuestToCloud() {
    const blocked = cloudEmptyGuard('Transfer is only available for an empty cloud account.');
    if (blocked) return blocked;
    const guestProfile = guestStore.activeProfile();
    if (Object.keys(guestProfile.progress || {}).length === 0) {
      return { ok: false, blocked: true, notice: 'Your active guest profile has no progress to transfer.' };
    }
    const outcome = await save(deepCopy(guestProfile));
    if (!outcome.ok) return outcome;
    return {
      ok: true,
      blocked: false,
      notice: outcome.notice || 'Your guest progress is now saved to your account.',
    };
  }

  return Object.freeze({
    start,
    dispose,
    view,
    save,
    retry,
    reload,
    selectGuest,
    createGuest,
    importBackup,
    transferGuestToCloud,
    signIn,
    signUp,
    signOut,
    requestPasswordReset,
    setPassword,
  });
}
