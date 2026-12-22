import test from 'node:test';
import assert from 'node:assert/strict';

import { AUTH_STORAGE_KEY } from '../cloud.mjs';
import {
  BACKUP_APP,
  BACKUP_MAX_BYTES,
  BACKUP_VERSION,
  DRAFT_KEY,
  GUEST_STORAGE_KEY,
  MAX_NAME_LENGTH,
  ProfileError,
  createProfileStore,
  readBackupFile,
} from '../profile.mjs';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  const writes = [];
  return {
    writes,
    raw(key = GUEST_STORAGE_KEY) {
      return map.has(key) ? map.get(key) : null;
    },
    setRaw(key, value) {
      map.set(key, value);
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      writes.push([key, value]);
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function createMemoryCloud({ configured = true, session = null, loadProfile, saveProfile } = {}) {
  let currentSession = session;
  return {
    isConfigured: configured,
    getSession: () => currentSession,
    setSession(next) {
      currentSession = next;
    },
    loadProfile: loadProfile || (async () => null),
    saveProfile: saveProfile || (async (profile, revision) => ({ profile, revision: revision + 1 })),
  };
}

function createMemoryEvents() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    async dispatch(type, event = {}) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of [...set]) await fn(event);
    },
  };
}

function makeCreateProfile() {
  let seq = 0;
  return (name) => ({
    id: `guest-${++seq}`,
    name,
    unlockedLevel: 1,
    progress: {},
    settings: { batchSize: 5, reviewBatchSize: 0, dailyLessonTarget: 15 },
  });
}

test('readBackupFile() rejects invalid files and schemas while leaving guest storage unchanged', async () => {
  const initialRaw = JSON.stringify({
    version: 1,
    activeProfileId: 'p1',
    profiles: [{ id: 'p1', name: 'Existing', unlockedLevel: 1, progress: {} }],
  });
  const storage = createMemoryStorage({ [GUEST_STORAGE_KEY]: initialRaw });
  const store = createProfileStore({ storage, newProfile: makeCreateProfile() });
  await store.start();

  const makeFile = (content, size) => ({
    size: size ?? Buffer.byteLength(content, 'utf8'),
    async text() {
      return content;
    },
  });

  const invalidCases = [
    null,
    undefined,
    { size: -1, text: async () => '{}' },
    { size: Number.NaN, text: async () => '{}' },
    { size: '100', text: async () => '{}' },
    makeFile('{}', BACKUP_MAX_BYTES + 1),
    makeFile('{not-json'),
    makeFile(JSON.stringify({ app: 'other-app', version: BACKUP_VERSION, profile: { name: 'A', progress: {} } })),
    makeFile(JSON.stringify({ app: BACKUP_APP, version: 2, profile: { name: 'A', progress: {} } })),
    makeFile(JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, profile: { name: '', progress: {} } })),
    makeFile(JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, profile: { name: 'A', progress: { r1: { stage: 99, availableAt: 0 } } } })),
  ];

  for (const candidate of invalidCases) {
    await assert.rejects(
      () => readBackupFile(candidate),
      (err) => err instanceof ProfileError,
    );
    const outcome = await store.importBackup(candidate);
    assert.equal(outcome.ok, false);
    assert.equal(outcome.blocked, false);
  }

  assert.equal(storage.writes.length, 0);
  assert.equal(storage.raw(), initialRaw);
  assert.equal(store.view().guest.profiles.length, 1);
  assert.equal(store.view().ownerId, 'p1');
  store.dispose();
});

test('createProfileStore start() loads guest storage losslessly, handles empty/corrupted storage, and projects frozen view()', async () => {
  assert.equal(DRAFT_KEY, 'komorebi.cloud-draft.v1');

  // 1. Empty storage initializes Learner 1 in memory without eager writes
  const emptyStorage = createMemoryStorage();
  const emptyStore = createProfileStore({
    storage: emptyStorage,
    newProfile: makeCreateProfile(),
  });
  const startOutcome = await emptyStore.start();
  assert.deepEqual(startOutcome, {
    ok: true,
    recovery: false,
    notice: null,
    error: null,
    code: null,
  });

  const view = emptyStore.view();
  assert.equal(Object.isFrozen(view), true);
  assert.equal(view.mode, 'guest');
  assert.equal(view.ownerId, view.profile.id);
  assert.equal(view.profile.name, 'Learner 1');
  assert.equal(view.busy, false);
  assert.equal(view.busyMessage, null);
  assert.deepEqual(view.guest, {
    activeId: view.profile.id,
    profiles: view.guest.profiles,
    storageOK: true,
    activeSubjectCount: 0,
  });
  assert.equal(view.guest.profiles.length, 1);
  assert.deepEqual(view.cloud, {
    configured: false,
    signedIn: false,
    userId: null,
    email: null,
    revision: 0,
    hasPending: false,
    placeholder: false,
    error: '',
    errorCode: '',
  });
  assert.deepEqual(view.capabilities, {
    canSave: true,
    saveBlockedNotice: null,
    canSignOut: false,
    canTransferGuest: false,
    canImportBackup: true,
    importTarget: 'guest',
  });
  assert.equal(emptyStorage.writes.length, 0);

  // 2. Lossless multi-profile load with missing activeProfileId fallback
  const stored = {
    version: 1,
    activeProfileId: 'missing-id',
    extraTopField: 'kept',
    profiles: [
      {
        id: 'p1',
        name: 'Aki',
        unlockedLevel: 3,
        extraProfileField: { badge: 'gold' },
        progress: {
          'rad-1': { stage: 2, availableAt: 1000 },
          'future-99': { stage: 6, availableAt: 9999 },
        },
        contextPractice: {
          'pack-1': {
            completedAt: 5000,
            patterns: ['wa-desu'],
            lastScore: { correct: 4, total: 5 },
          },
        },
      },
      { id: 'p2', name: 'Ren', unlockedLevel: 1, progress: {} },
    ],
  };
  const populatedStorage = createMemoryStorage({
    [GUEST_STORAGE_KEY]: JSON.stringify(stored),
  });
  const populatedStore = createProfileStore({
    storage: populatedStorage,
    newProfile: makeCreateProfile(),
  });
  await populatedStore.start();
  const popView = populatedStore.view();
  assert.equal(popView.ownerId, 'p1');
  assert.equal(popView.guest.activeId, 'p1');
  assert.equal(popView.guest.profiles.length, 2);
  assert.equal(popView.guest.storageOK, true);
  assert.equal(popView.guest.activeSubjectCount, 2);
  assert.deepEqual(popView.profile.progress['future-99'], { stage: 6, availableAt: 9999 });
  assert.deepEqual(popView.profile.contextPractice['pack-1'], stored.profiles[0].contextPractice['pack-1']);
  assert.deepEqual(popView.profile.extraProfileField, { badge: 'gold' });
  assert.equal(populatedStorage.writes.length, 0);

  // 3. Corrupted/invalid storage preserves raw bytes and sets storageOK: false
  const invalidPayloads = [
    '{corrupted',
    JSON.stringify({ version: 2, activeProfileId: 'p1', profiles: [{ id: 'p1', name: 'Aki', progress: {} }] }),
    JSON.stringify({ version: 1, activeProfileId: 'p1', profiles: 'not-an-array' }),
    JSON.stringify({ version: 1, activeProfileId: 'p1', profiles: [] }),
    JSON.stringify({ version: 1, activeProfileId: 'p1', profiles: [{ id: 'p1', name: 'Aki', progress: { x: { stage: 99, availableAt: 0 } } }] }),
  ];
  for (const rawCorrupted of invalidPayloads) {
    const corruptedStorage = createMemoryStorage({ [GUEST_STORAGE_KEY]: rawCorrupted });
    const corruptedStore = createProfileStore({
      storage: corruptedStorage,
      newProfile: makeCreateProfile(),
    });
    const corruptedStart = await corruptedStore.start();
    assert.deepEqual(corruptedStart, {
      ok: true,
      recovery: false,
      notice: null,
      error: null,
      code: null,
    });
    const corruptedView = corruptedStore.view();
    assert.equal(corruptedView.guest.storageOK, false);
    assert.equal(corruptedView.profile.name, 'Learner 1');
    assert.equal(corruptedStorage.raw(), rawCorrupted);
    assert.equal(corruptedStorage.writes.length, 0);
    corruptedStore.dispose();
  }

  const throwingStorage = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('Should not be called');
    },
  };
  const throwingStore = createProfileStore({
    storage: throwingStorage,
    newProfile: makeCreateProfile(),
  });
  await throwingStore.start();
  assert.equal(throwingStore.view().guest.storageOK, false);
  assert.equal(throwingStore.view().profile.name, 'Learner 1');
  throwingStore.dispose();
});

test('createProfileStore save() supports full-profile and updater forms, degraded storage, and cross-tab conflicts', async () => {
  // 1. Full-profile and updater saves persist and notify onChange
  const storage = createMemoryStorage();
  const changes = [];
  const ownerChanges = [];
  const store = createProfileStore({
    storage,
    newProfile: makeCreateProfile(),
    hooks: {
      onChange: (v) => changes.push(v),
      onOwnerChange: (evt) => ownerChanges.push(evt),
    },
  });
  await store.start();

  const fullOutcome = await store.save({
    ...store.view().profile,
    progress: { 'rad-1': { stage: 1, availableAt: 1000 } },
  });
  assert.deepEqual(fullOutcome, { ok: true, blocked: false, stale: false, notice: null });
  assert.equal(store.view().guest.activeSubjectCount, 1);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].guest.activeSubjectCount, 1);
  assert.equal(ownerChanges.length, 0);

  const updaterOutcome = await store.save((current) => ({
    ...current,
    progress: { ...current.progress, 'kan-1': { stage: 2, availableAt: 2000 } },
  }));
  assert.deepEqual(updaterOutcome, { ok: true, blocked: false, stale: false, notice: null });
  assert.equal(store.view().guest.activeSubjectCount, 2);
  assert.equal(changes.length, 2);
  assert.deepEqual(JSON.parse(storage.raw()).profiles[0].progress, {
    'rad-1': { stage: 1, availableAt: 1000 },
    'kan-1': { stage: 2, availableAt: 2000 },
  });

  // 2. Degraded storage (throwing setItem) returns { ok: true, blocked: false, notice }
  const quotaStorage = {
    getItem: () => null,
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  const quotaChanges = [];
  const quotaStore = createProfileStore({
    storage: quotaStorage,
    newProfile: makeCreateProfile(),
    hooks: { onChange: (v) => quotaChanges.push(v) },
  });
  await quotaStore.start();
  const degradedOutcome = await quotaStore.save((current) => ({
    ...current,
    progress: { 'rad-1': { stage: 1, availableAt: 500 } },
  }));
  assert.equal(degradedOutcome.ok, true);
  assert.equal(degradedOutcome.blocked, false);
  assert.equal(typeof degradedOutcome.notice, 'string');
  assert.ok(degradedOutcome.notice.length > 0);
  assert.equal(quotaStore.view().guest.storageOK, false);
  assert.equal(quotaStore.view().guest.activeSubjectCount, 1);
  assert.equal(quotaChanges.length, 1);

  // 2b. Pre-existing storageOK: false (corrupted load) degrades save/createGuest/selectGuest gracefully
  const corruptedRaw = '{bad json';
  const corruptedStorage = createMemoryStorage({ [GUEST_STORAGE_KEY]: corruptedRaw });
  const corruptedStore = createProfileStore({
    storage: corruptedStorage,
    newProfile: makeCreateProfile(),
  });
  await corruptedStore.start();
  assert.equal(corruptedStore.view().guest.storageOK, false);
  const firstId = corruptedStore.view().ownerId;

  const corruptedSave = await corruptedStore.save((current) => ({
    ...current,
    progress: { 'rad-1': { stage: 1, availableAt: 2000 } },
  }));
  assert.equal(corruptedSave.ok, true);
  assert.equal(typeof corruptedSave.notice, 'string');
  assert.equal(corruptedStore.view().guest.storageOK, false);
  assert.deepEqual(corruptedStore.view().profile.progress['rad-1'], { stage: 1, availableAt: 2000 });

  const corruptedCreate = corruptedStore.createGuest('Sora');
  assert.equal(corruptedCreate.ok, true);
  assert.equal(typeof corruptedCreate.notice, 'string');
  assert.equal(corruptedStore.view().profile.name, 'Sora');

  const corruptedSelect = corruptedStore.selectGuest(firstId);
  assert.equal(corruptedSelect.ok, true);
  assert.equal(typeof corruptedSelect.notice, 'string');
  assert.equal(corruptedStore.view().ownerId, firstId);
  assert.equal(corruptedStorage.writes.length, 0);
  assert.equal(corruptedStorage.raw(), corruptedRaw);
  corruptedStore.dispose();

  // 3. Cross-tab conflict reloads latest storage, fires onOwnerChange('guest-conflict'), returns ok: false, and allows retry
  const initial = {
    version: 1,
    activeProfileId: 'p1',
    profiles: [{ id: 'p1', name: 'Learner 1', unlockedLevel: 1, progress: {} }],
  };
  const conflictStorage = createMemoryStorage({ [GUEST_STORAGE_KEY]: JSON.stringify(initial) });
  const conflictEvents = [];
  const conflictChanges = [];
  const conflictStore = createProfileStore({
    storage: conflictStorage,
    newProfile: makeCreateProfile(),
    hooks: {
      onOwnerChange: (evt) => conflictEvents.push(evt),
      onChange: (v) => conflictChanges.push(v),
    },
  });
  await conflictStore.start();

  // External tab writes newer progress
  const tab2 = {
    version: 1,
    activeProfileId: 'p1',
    profiles: [{ id: 'p1', name: 'Learner 1', unlockedLevel: 2, progress: { 'rad-1': { stage: 5, availableAt: 9000 } } }],
  };
  conflictStorage.setRaw(GUEST_STORAGE_KEY, JSON.stringify(tab2));

  const conflictOutcome = await conflictStore.save((current) => ({
    ...current,
    progress: { ...current.progress, 'kan-1': { stage: 1, availableAt: 1000 } },
  }));
  assert.deepEqual(conflictOutcome, { ok: false, blocked: false, stale: true, notice: null });
  assert.equal(conflictStorage.writes.length, 0);
  assert.equal(conflictStore.view().profile.unlockedLevel, 2);
  assert.deepEqual(conflictStore.view().profile.progress['rad-1'], { stage: 5, availableAt: 9000 });
  assert.equal(conflictEvents.length, 1);
  assert.equal(conflictEvents[0].reason, 'guest-conflict');
  assert.equal(conflictEvents[0].mode, 'guest');
  assert.equal(conflictEvents[0].ownerId, 'p1');
  assert.equal(typeof conflictEvents[0].notice, 'string');
  assert.ok(conflictEvents[0].notice.length > 0);
  assert.equal(conflictChanges.length, 1);

  // Retry succeeds against refreshed storage
  const retryOutcome = await conflictStore.save((current) => ({
    ...current,
    progress: { ...current.progress, 'kan-1': { stage: 1, availableAt: 1000 } },
  }));
  assert.deepEqual(retryOutcome, { ok: true, blocked: false, stale: false, notice: null });
  assert.equal(conflictStorage.writes.length, 1);
});

test('createProfileStore selectGuest() and createGuest() switch/create profiles, reject invalid inputs, and fire onOwnerChange', async () => {
  const storage = createMemoryStorage();
  const changes = [];
  const ownerChanges = [];
  const store = createProfileStore({
    storage,
    newProfile: makeCreateProfile(),
    hooks: {
      onChange: (v) => changes.push(v),
      onOwnerChange: (evt) => ownerChanges.push(evt),
    },
  });
  await store.start();
  const initialId = store.view().ownerId;

  // Reject blank/whitespace/non-string names without mutating storage
  assert.deepEqual(store.createGuest(''), { ok: false, blocked: false, notice: null });
  assert.deepEqual(store.createGuest('   \t\n '), { ok: false, blocked: false, notice: null });
  assert.deepEqual(store.createGuest(null), { ok: false, blocked: false, notice: null });
  assert.equal(store.view().guest.profiles.length, 1);
  assert.equal(storage.writes.length, 0);
  assert.equal(changes.length, 0);
  assert.equal(ownerChanges.length, 0);

  // Reject unknown profileId without mutating storage
  assert.deepEqual(store.selectGuest('missing-id'), { ok: false, blocked: false, notice: null });
  assert.equal(store.view().ownerId, initialId);
  assert.equal(storage.writes.length, 0);
  assert.equal(changes.length, 0);
  assert.equal(ownerChanges.length, 0);

  // Create trims name, activates, persists, and emits guest-add
  const addOutcome = store.createGuest('  Mika  ');
  assert.deepEqual(addOutcome, { ok: true, blocked: false, notice: null });
  const mikaId = store.view().ownerId;
  assert.notEqual(mikaId, initialId);
  assert.equal(store.view().profile.name, 'Mika');
  assert.equal(store.view().guest.profiles.length, 2);
  assert.equal(storage.writes.length, 1);
  assert.deepEqual(ownerChanges[0], {
    reason: 'guest-add',
    mode: 'guest',
    ownerId: mikaId,
    notice: null,
  });
  assert.equal(changes.length, 1);

  // Select switches back, persists, and emits guest-select
  const selectOutcome = store.selectGuest(initialId);
  assert.deepEqual(selectOutcome, { ok: true, blocked: false, notice: null });
  assert.equal(store.view().ownerId, initialId);
  assert.equal(storage.writes.length, 2);
  assert.deepEqual(ownerChanges[1], {
    reason: 'guest-select',
    mode: 'guest',
    ownerId: initialId,
    notice: null,
  });
  assert.equal(changes.length, 2);
});

test('createProfileStore importBackup() validates via readBackupFile, creates isolated (imported) guest profile, and catches ProfileError', async () => {
  const storage = createMemoryStorage();
  const changes = [];
  const ownerChanges = [];
  let seq = 0;
  const store = createProfileStore({
    storage,
    newProfile: makeCreateProfile(),
    randomId: () => `imported-${++seq}`,
    hooks: {
      onChange: (v) => changes.push(v),
      onOwnerChange: (evt) => ownerChanges.push(evt),
    },
  });
  await store.start();
  const initialId = store.view().ownerId;

  const makeFile = (content, size) => ({
    size: size ?? Buffer.byteLength(content, 'utf8'),
    async text() {
      return content;
    },
  });

  // Invalid backup rejects cleanly into { ok: false, blocked: false, notice } without modifying storage
  const badOutcome = await store.importBackup(makeFile('{not-json'));
  assert.equal(badOutcome.ok, false);
  assert.equal(badOutcome.blocked, false);
  assert.equal(typeof badOutcome.notice, 'string');
  assert.ok(badOutcome.notice.length > 0);
  assert.equal(storage.writes.length, 0);
  assert.equal(store.view().ownerId, initialId);
  assert.equal(changes.length, 0);
  assert.equal(ownerChanges.length, 0);

  // Valid backup creates isolated (imported) profile within MAX_NAME_LENGTH, activates it, and emits guest-import
  const longName = 'K'.repeat(45);
  const backupDoc = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-06T00:00:00.000Z',
    profile: {
      id: 'old-id',
      name: longName,
      unlockedLevel: 4,
      extraProfileField: { badge: 'silver' },
      progress: { 'future-99': { stage: 6, availableAt: 9999 } },
    },
  };
  const goodOutcome = await store.importBackup(makeFile(JSON.stringify(backupDoc)));
  assert.equal(goodOutcome.ok, true);
  assert.equal(goodOutcome.blocked, false);
  assert.equal(typeof goodOutcome.notice, 'string');
  assert.ok(goodOutcome.notice.length > 0);

  const view = store.view();
  assert.equal(view.ownerId, 'imported-1');
  assert.equal(view.guest.profiles.length, 2);
  assert.equal(view.profile.name, `${'K'.repeat(38)} (imported)`);
  assert.ok(view.profile.name.length <= MAX_NAME_LENGTH);
  assert.deepEqual(view.profile.progress['future-99'], { stage: 6, availableAt: 9999 });
  assert.deepEqual(view.profile.extraProfileField, { badge: 'silver' });
  assert.equal(storage.writes.length, 1);
  assert.deepEqual(ownerChanges[0], {
    reason: 'guest-import',
    mode: 'guest',
    ownerId: 'imported-1',
    notice: goodOutcome.notice,
  });
  assert.equal(changes.length, 1);

  // Cross-tab conflict on importBackup aborts overwrite, reloads latest state, and emits guest-conflict
  const conflictInitial = {
    version: 1,
    activeProfileId: 'p1',
    profiles: [{ id: 'p1', name: 'Tab 1', unlockedLevel: 1, progress: {} }],
  };
  const conflictExternal = {
    version: 1,
    activeProfileId: 'p2',
    profiles: [{ id: 'p2', name: 'Tab 2', unlockedLevel: 3, progress: {} }],
  };
  const conflictStorage = createMemoryStorage({ [GUEST_STORAGE_KEY]: JSON.stringify(conflictInitial) });
  const conflictOwnerEvents = [];
  const conflictStore = createProfileStore({
    storage: conflictStorage,
    newProfile: makeCreateProfile(),
    randomId: () => 'imported-conflict',
    hooks: { onOwnerChange: (evt) => conflictOwnerEvents.push(evt) },
  });
  await conflictStore.start();
  conflictStorage.setRaw(GUEST_STORAGE_KEY, JSON.stringify(conflictExternal));

  const conflictImport = await conflictStore.importBackup(makeFile(JSON.stringify({
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-06T00:00:00.000Z',
    profile: { name: 'Backup', unlockedLevel: 2, progress: {} },
  })));
  assert.equal(conflictImport.ok, false);
  assert.equal(conflictImport.blocked, false);
  assert.equal(typeof conflictImport.notice, 'string');
  assert.equal(conflictStorage.writes.length, 0);
  assert.equal(conflictStore.view().ownerId, 'p2');
  assert.equal(conflictStore.view().guest.profiles.length, 1);
  assert.equal(conflictOwnerEvents[0].reason, 'guest-conflict');
  conflictStore.dispose();

  // Degraded storage: importBackup updates in-memory state and warns without touching storage
  const throwingStorage = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError'); },
  };
  const degradedStore = createProfileStore({
    storage: throwingStorage,
    newProfile: makeCreateProfile(),
    randomId: () => 'imported-degraded',
  });
  await degradedStore.start();
  const degradedImport = await degradedStore.importBackup(makeFile(JSON.stringify({
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-06T00:00:00.000Z',
    profile: { name: 'Offline', unlockedLevel: 4, progress: {} },
  })));
  assert.equal(degradedImport.ok, true);
  assert.equal(typeof degradedImport.notice, 'string');
  assert.equal(degradedStore.view().guest.storageOK, false);
  assert.equal(degradedStore.view().ownerId, 'imported-degraded');
  assert.equal(degradedStore.view().profile.name, 'Offline (imported)');
  degradedStore.dispose();
});

test('createProfileStore start() connects cloud session, creates newProfile when server is empty, restores matching draft with PENDING, and falls back to placeholder on error', async () => {
  // 1. Server returns null -> builds newProfile with userId
  const cloud1 = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => null,
  });
  const store1 = createProfileStore({
    storage: createMemoryStorage(),
    cloud: cloud1,
    newProfile: (name, id) => ({
      id: id || 'fallback',
      name,
      unlockedLevel: 1,
      progress: {},
      settings: { batchSize: 5, reviewBatchSize: 0, dailyLessonTarget: 15 },
    }),
  });
  const start1 = await store1.start();
  assert.equal(start1.ok, true);
  const v1 = store1.view();
  assert.equal(v1.mode, 'cloud');
  assert.equal(v1.ownerId, 'u1');
  assert.equal(v1.profile.id, 'u1');
  assert.equal(v1.profile.name, 'aki');
  assert.equal(v1.cloud.configured, true);
  assert.equal(v1.cloud.signedIn, true);
  assert.equal(v1.cloud.userId, 'u1');
  assert.equal(v1.cloud.email, 'aki@example.com');
  assert.equal(v1.cloud.revision, 0);
  assert.equal(v1.cloud.hasPending, false);
  assert.equal(v1.cloud.placeholder, false);
  assert.equal(v1.cloud.error, '');
  assert.equal(v1.cloud.errorCode, '');
  assert.equal(v1.capabilities.importTarget, 'cloud');
  assert.equal(v1.capabilities.canImportBackup, true);

  // 2. Server returns profile + valid per-owner draft exists -> restores draft with PENDING
  const draftProfile = { id: 'u1', name: 'Aki', unlockedLevel: 3, progress: { 'rad-1': { stage: 2, availableAt: 100 } } };
  const storage2 = createMemoryStorage({
    [`${DRAFT_KEY}:u1`]: JSON.stringify({ userId: 'u1', revision: 4, profile: draftProfile }),
    // Foreign draft under u1 key must be ignored
    [`${DRAFT_KEY}:u2`]: JSON.stringify({ userId: 'u1', revision: 1, profile: { id: 'u1', name: 'Wrong', progress: {} } }),
  });
  const cloud2 = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 2, progress: {} },
      revision: 4,
    }),
  });
  const store2 = createProfileStore({ storage: storage2, cloud: cloud2 });
  await store2.start();
  const v2 = store2.view();
  assert.equal(v2.mode, 'cloud');
  assert.equal(v2.profile.unlockedLevel, 3);
  assert.deepEqual(v2.profile.progress['rad-1'], { stage: 2, availableAt: 100 });
  assert.equal(v2.cloud.revision, 4);
  assert.equal(v2.cloud.hasPending, true);
  assert.equal(v2.cloud.errorCode, 'PENDING');
  assert.ok(v2.cloud.error.length > 0);
  assert.equal(v2.cloud.placeholder, false);
  assert.equal(v2.capabilities.canSave, false);

  // 3. loadProfile throws -> falls back to placeholder with cloud.placeholder = true
  const cloud3 = createMemoryCloud({
    session: { user: { id: 'u3', email: 'sora@example.com' } },
    loadProfile: async () => {
      const err = new Error('Network unreachable');
      err.code = 'NETWORK_ERROR';
      throw err;
    },
  });
  const store3 = createProfileStore({ storage: createMemoryStorage(), cloud: cloud3 });
  await store3.start();
  const v3 = store3.view();
  assert.equal(v3.mode, 'cloud');
  assert.equal(v3.ownerId, 'u3');
  assert.equal(v3.profile.id, 'u3');
  assert.equal(v3.cloud.placeholder, true);
  assert.equal(v3.cloud.error, 'Network unreachable');
  assert.equal(v3.cloud.errorCode, 'NETWORK_ERROR');
  assert.equal(v3.capabilities.canSave, false);
  assert.equal(v3.capabilities.canImportBackup, false);
  assert.equal(v3.capabilities.canTransferGuest, false);
});

test('createProfileStore cloud save(), CAS CONFLICT, retry(), and reload() support two-session sync', async () => {
  let serverRecord = {
    profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
    revision: 1,
  };
  const makeDeviceCloud = () => createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => JSON.parse(JSON.stringify(serverRecord)),
    saveProfile: async (profile, revision) => {
      if (revision !== serverRecord.revision) {
        const err = new Error('Progress was updated on another device.');
        err.code = 'CONFLICT';
        throw err;
      }
      serverRecord = {
        profile: JSON.parse(JSON.stringify(profile)),
        revision: serverRecord.revision + 1,
      };
      return JSON.parse(JSON.stringify(serverRecord));
    },
  });

  const storageA = createMemoryStorage();
  const ownerChangesA = [];
  const storeA = createProfileStore({
    storage: storageA,
    cloud: makeDeviceCloud(),
    hooks: { onOwnerChange: (e) => ownerChangesA.push(e) },
  });
  const storeB = createProfileStore({
    storage: createMemoryStorage(),
    cloud: makeDeviceCloud(),
  });

  await storeA.start();
  await storeB.start();

  // Device B saves first -> revision 2 on server
  const saveB = await storeB.save((cur) => ({
    ...cur,
    progress: { ...cur.progress, 'rad-1': { stage: 2, availableAt: 5000 } },
  }));
  assert.deepEqual(saveB, { ok: true, blocked: false, stale: false, notice: null });
  assert.equal(storeB.view().cloud.revision, 2);

  // Device A saves against stale revision 1 -> CONFLICT, retains draft under DRAFT_KEY:u1
  const saveA = await storeA.save((cur) => ({
    ...cur,
    progress: { ...cur.progress, 'kan-1': { stage: 1, availableAt: 6000 } },
  }));
  assert.equal(saveA.ok, false);
  assert.equal(saveA.blocked, false);
  const vA1 = storeA.view();
  assert.equal(vA1.cloud.errorCode, 'CONFLICT');
  assert.equal(vA1.cloud.hasPending, true);
  assert.ok(storageA.raw(`${DRAFT_KEY}:u1`));
  assert.equal(vA1.capabilities.canSave, false);

  // Blocked while cloud.error is set
  const blockedSave = await storeA.save((cur) => cur);
  assert.equal(blockedSave.ok, false);
  assert.equal(blockedSave.blocked, true);

  // retry() attempts to push pending draft and still hits CONFLICT
  const retryA = await storeA.retry();
  assert.equal(retryA.ok, false);
  assert.equal(retryA.needsAuth, false);
  assert.equal(storeA.view().cloud.hasPending, true);

  // reload() clears draft, fetches Device B's revision 2, and emits cloud-reload
  const reloadA = await storeA.reload();
  assert.equal(reloadA.ok, true);
  const vA2 = storeA.view();
  assert.equal(vA2.cloud.revision, 2);
  assert.equal(vA2.cloud.hasPending, false);
  assert.equal(vA2.cloud.error, '');
  assert.equal(storageA.raw(`${DRAFT_KEY}:u1`), null);
  assert.deepEqual(vA2.profile.progress, { 'rad-1': { stage: 2, availableAt: 5000 } });
  assert.deepEqual(ownerChangesA[ownerChangesA.length - 1], {
    reason: 'cloud-reload',
    mode: 'cloud',
    ownerId: 'u1',
    notice: null,
  });
});

test('createProfileStore enforces AUTH_REQUIRED mode stickiness, two-account draft isolation, busy lock, and stale-epoch cancellation', async () => {
  // 1. AUTH_REQUIRED mode stickiness + retry() needsAuth
  const storage = createMemoryStorage();
  const cloud = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 2, progress: {} },
      revision: 1,
    }),
  });
  const store = createProfileStore({ storage, cloud });
  await store.start();

  // Session expires before save
  cloud.setSession(null);
  const authFail = await store.save((cur) => ({ ...cur, unlockedLevel: 3 }));
  assert.equal(authFail.ok, false);
  assert.equal(authFail.blocked, false);
  assert.equal(store.view().mode, 'cloud');
  assert.equal(store.view().ownerId, 'u1');
  assert.equal(store.view().profile.name, 'Aki');
  assert.equal(store.view().cloud.errorCode, 'AUTH_REQUIRED');
  assert.equal(store.view().cloud.signedIn, false);

  const retryNeedsAuth = await store.retry();
  assert.equal(retryNeedsAuth.ok, false);
  assert.equal(retryNeedsAuth.needsAuth, true);

  // 2. Busy lock blocks overlapping save & stale-epoch cancellation discards slow response
  let resolveSlowSave;
  const storage2 = createMemoryStorage();
  const cloud2 = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
    saveProfile: () => new Promise((resolve) => { resolveSlowSave = resolve; }),
  });
  const store2 = createProfileStore({ storage: storage2, cloud: cloud2 });
  await store2.start();

  const inflight = store2.save((cur) => ({ ...cur, unlockedLevel: 9 }));
  assert.equal(store2.view().busy, true);

  const overlap = await store2.save((cur) => ({ ...cur, unlockedLevel: 10 }));
  assert.equal(overlap.ok, false);
  assert.equal(overlap.blocked, true);

  // Switch account mid-flight (simulating account change)
  cloud2.setSession({ user: { id: 'u2', email: 'mika@example.com' } });
  resolveSlowSave({
    profile: { id: 'u1', name: 'Aki', unlockedLevel: 9, progress: {} },
    revision: 2,
  });
  const inflightResult = await inflight;
  assert.deepEqual(inflightResult, { ok: false, blocked: false, stale: true, notice: null });
  // u1's draft must NOT be deleted when stale response is discarded
  assert.ok(storage2.raw(`${DRAFT_KEY}:u1`));
  assert.equal(store2.view().busy, false);

  // Reloading under u2 must not adopt u1's draft
  await store2.reload();
  assert.equal(store2.view().ownerId, 'u2');
  assert.equal(store2.view().cloud.hasPending, false);
  assert.ok(storage2.raw(`${DRAFT_KEY}:u1`));
});

test('createProfileStore cloud importBackup() and transferGuestToCloud() enforce empty-cloud, non-empty-guest, and healthy-state guards', async () => {
  const makeFile = (profile) => {
    const content = JSON.stringify({
      app: BACKUP_APP,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-06T00:00:00.000Z',
      profile,
    });
    return { size: Buffer.byteLength(content, 'utf8'), async text() { return content; } };
  };

  // 1. Guest mode -> transferGuestToCloud() is blocked
  const guestOnly = createProfileStore({ storage: createMemoryStorage() });
  await guestOnly.start();
  const transferInGuest = await guestOnly.transferGuestToCloud();
  assert.equal(transferInGuest.ok, false);
  assert.equal(transferInGuest.blocked, true);

  // 2. Empty cloud + empty guest -> transferGuestToCloud() blocked; importBackup() succeeds
  let serverRecord = {
    profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
    revision: 1,
  };
  const storage = createMemoryStorage();
  const cloud = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => JSON.parse(JSON.stringify(serverRecord)),
    saveProfile: async (profile, revision) => {
      serverRecord = { profile: JSON.parse(JSON.stringify(profile)), revision: revision + 1 };
      return JSON.parse(JSON.stringify(serverRecord));
    },
  });
  const store = createProfileStore({ storage, cloud });
  await store.start();
  assert.equal(store.view().capabilities.canTransferGuest, false);
  assert.equal(store.view().capabilities.canImportBackup, true);
  assert.equal(store.view().capabilities.importTarget, 'cloud');

  const emptyGuestTransfer = await store.transferGuestToCloud();
  assert.equal(emptyGuestTransfer.ok, false);
  assert.equal(emptyGuestTransfer.blocked, true);

  // Import valid backup into empty healthy cloud account
  const imported = await store.importBackup(makeFile({
    id: 'guest-99',
    name: 'Imported Aki',
    unlockedLevel: 3,
    progress: { 'rad-1': { stage: 2, availableAt: 1000 } },
  }));
  assert.equal(imported.ok, true);
  assert.equal(imported.blocked, false);
  assert.equal(store.view().profile.id, 'u1');
  assert.equal(store.view().profile.unlockedLevel, 3);
  assert.deepEqual(store.view().profile.progress, { 'rad-1': { stage: 2, availableAt: 1000 } });
  assert.equal(store.view().capabilities.canImportBackup, false);

  // Non-empty cloud -> importBackup() blocked
  const nonEmptyImport = await store.importBackup(makeFile({
    id: 'guest-100',
    name: 'Another',
    unlockedLevel: 2,
    progress: {},
  }));
  assert.equal(nonEmptyImport.ok, false);
  assert.equal(nonEmptyImport.blocked, true);

  // 3. Empty cloud + non-empty guest -> transferGuestToCloud() succeeds
  let serverRecord3 = {
    profile: { id: 'u3', name: 'Sora', unlockedLevel: 1, progress: {} },
    revision: 0,
  };
  const guestData = {
    version: 1,
    activeProfileId: 'g1',
    profiles: [{ id: 'g1', name: 'Guest Sora', unlockedLevel: 2, progress: { 'kan-1': { stage: 3, availableAt: 2000 } } }],
  };
  const storage3 = createMemoryStorage({ [GUEST_STORAGE_KEY]: JSON.stringify(guestData) });
  const cloud3 = createMemoryCloud({
    session: { user: { id: 'u3', email: 'sora@example.com' } },
    loadProfile: async () => JSON.parse(JSON.stringify(serverRecord3)),
    saveProfile: async (profile, revision) => {
      serverRecord3 = { profile: JSON.parse(JSON.stringify(profile)), revision: revision + 1 };
      return JSON.parse(JSON.stringify(serverRecord3));
    },
  });
  const store3 = createProfileStore({ storage: storage3, cloud: cloud3 });
  await store3.start();
  assert.equal(store3.view().capabilities.canTransferGuest, true);

  const transferred = await store3.transferGuestToCloud();
  assert.equal(transferred.ok, true);
  assert.equal(transferred.blocked, false);
  assert.equal(store3.view().profile.id, 'u3');
  assert.deepEqual(store3.view().profile.progress, { 'kan-1': { stage: 3, availableAt: 2000 } });
  assert.equal(store3.view().capabilities.canTransferGuest, false);

  // Non-empty cloud -> transferGuestToCloud() blocked
  const secondTransfer = await store3.transferGuestToCloud();
  assert.equal(secondTransfer.ok, false);
  assert.equal(secondTransfer.blocked, true);
});

test('createProfileStore reload() emits cloud-reload on AUTH_REQUIRED cloud-to-guest fallback and skips guest-to-guest', async () => {
  // 1. Guest-only reload() does NOT emit cloud-reload
  const guestEvents = [];
  const guestStore = createProfileStore({
    storage: createMemoryStorage(),
    hooks: { onOwnerChange: (e) => guestEvents.push(e) },
  });
  await guestStore.start();
  await guestStore.reload();
  assert.equal(guestEvents.length, 0);

  // 2. Cloud mode under AUTH_REQUIRED (session expired) -> reload() resets to guest and emits cloud-reload
  const cloudEvents = [];
  const cloud = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 2, progress: {} },
      revision: 1,
    }),
  });
  const store = createProfileStore({
    storage: createMemoryStorage(),
    cloud,
    hooks: { onOwnerChange: (e) => cloudEvents.push(e) },
  });
  await store.start();
  cloud.setSession(null);
  await store.save((cur) => ({ ...cur, unlockedLevel: 3 }));
  assert.equal(store.view().mode, 'cloud');
  assert.equal(store.view().cloud.errorCode, 'AUTH_REQUIRED');

  await store.reload();
  assert.equal(store.view().mode, 'guest');
  assert.deepEqual(cloudEvents[cloudEvents.length - 1], {
    reason: 'cloud-reload',
    mode: 'guest',
    ownerId: store.view().ownerId,
    notice: null,
  });
});

test('createProfileStore cloud importBackup() settles via settle() to coalesce pendingConnect on read failure and stale-epoch exit', async () => {
  // 1. readBackupFile failure coalesces pendingConnect
  let loadCalls = 0;
  let resolveText;
  const cloud1 = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => {
      loadCalls += 1;
      return {
        profile: { id: 'u1', name: 'Aki', unlockedLevel: loadCalls, progress: {} },
        revision: loadCalls,
      };
    },
  });
  const store1 = createProfileStore({ storage: createMemoryStorage(), cloud: cloud1 });
  await store1.start();
  assert.equal(loadCalls, 1);

  const badFile = {
    size: 16,
    text: () => new Promise((resolve) => { resolveText = resolve; }),
  };
  const importPromise = store1.importBackup(badFile);
  assert.equal(store1.view().busy, true);

  // Trigger connect() while busy -> sets pendingConnect
  const pendingStart = store1.start();
  resolveText('{not-json');
  const importResult = await importPromise;
  await pendingStart;

  assert.equal(importResult.ok, false);
  assert.equal(importResult.blocked, false);
  assert.equal(loadCalls, 2);
  assert.equal(store1.view().profile.unlockedLevel, 2);
  assert.equal(store1.view().busy, false);

  // 2. Stale-owner exit after valid readBackupFile coalesces pendingConnect without saving to new account
  let loadCalls2 = 0;
  let saveCalls2 = 0;
  let resolveText2;
  const cloud2 = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => {
      loadCalls2 += 1;
      const uid = cloud2.getSession().user.id;
      return {
        profile: { id: uid, name: uid === 'u1' ? 'Aki' : 'Mika', unlockedLevel: 1, progress: {} },
        revision: 1,
      };
    },
    saveProfile: async (profile, revision) => {
      saveCalls2 += 1;
      return { profile, revision: revision + 1 };
    },
  });
  const store2 = createProfileStore({ storage: createMemoryStorage(), cloud: cloud2 });
  await store2.start();

  const validContent = JSON.stringify({
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-06T00:00:00.000Z',
    profile: { id: 'old', name: 'Imported', unlockedLevel: 5, progress: { 'rad-1': { stage: 2, availableAt: 1000 } } },
  });
  const slowValidFile = {
    size: Buffer.byteLength(validContent, 'utf8'),
    text: () => new Promise((resolve) => { resolveText2 = resolve; }),
  };
  const importPromise2 = store2.importBackup(slowValidFile);
  assert.equal(store2.view().busy, true);

  // Switch session and trigger connect() while import is reading file
  cloud2.setSession({ user: { id: 'u2', email: 'mika@example.com' } });
  const pendingStart2 = store2.start();
  resolveText2(validContent);
  const importResult2 = await importPromise2;
  await pendingStart2;

  assert.equal(importResult2.ok, false);
  assert.equal(saveCalls2, 0);
  assert.equal(loadCalls2, 2);
  assert.equal(store2.view().ownerId, 'u2');
  assert.equal(store2.view().profile.name, 'Mika');
  assert.equal(store2.view().busy, false);
});

test('createProfileStore start() invokes cloud.initializeFromUrl() when configured, surfaces recovery, and captures thrown errors', async () => {
  // 1. Recovery flow establishes session and connects Cloud Account
  let initCalls = 0;
  let loadCalls = 0;
  const cloudRecovery = createMemoryCloud({
    configured: true,
    session: null,
    loadProfile: async () => {
      loadCalls += 1;
      return { profile: { id: 'u-rec', name: 'Rec', unlockedLevel: 3, progress: {} }, revision: 2 };
    },
  });
  cloudRecovery.initializeFromUrl = async () => {
    initCalls += 1;
    cloudRecovery.setSession({ user: { id: 'u-rec', email: 'rec@example.com' } });
    return { session: cloudRecovery.getSession(), recovery: true };
  };

  const store1 = createProfileStore({
    storage: createMemoryStorage(),
    cloud: cloudRecovery,
  });
  const outcome1 = await store1.start();
  assert.equal(initCalls, 1);
  assert.equal(loadCalls, 1);
  assert.deepEqual(outcome1, {
    ok: true,
    recovery: true,
    notice: null,
    error: null,
    code: null,
  });
  assert.equal(store1.view().mode, 'cloud');
  assert.equal(store1.view().ownerId, 'u-rec');
  assert.equal(store1.view().profile.name, 'Rec');

  // 2. initializeFromUrl() throws -> captured into view().cloud.error / errorCode and returned
  const cloudErr = createMemoryCloud({ configured: true, session: null });
  cloudErr.initializeFromUrl = async () => {
    const err = new Error('This email link is invalid or expired.');
    err.code = 'AUTH_ERROR';
    throw err;
  };
  const changes = [];
  const store2 = createProfileStore({
    storage: createMemoryStorage(),
    cloud: cloudErr,
    hooks: { onChange: (v) => changes.push(v) },
  });
  const outcome2 = await store2.start();
  assert.deepEqual(outcome2, {
    ok: false,
    recovery: false,
    error: 'This email link is invalid or expired.',
    code: 'AUTH_ERROR',
    notice: 'This email link is invalid or expired.',
  });
  assert.equal(store2.view().mode, 'guest');
  assert.equal(store2.view().cloud.error, 'This email link is invalid or expired.');
  assert.equal(store2.view().cloud.errorCode, 'AUTH_ERROR');
  assert.ok(changes.length >= 1);

  // 3. Unconfigured cloud skips initializeFromUrl()
  let unconfiguredInitCalls = 0;
  const cloudOff = createMemoryCloud({ configured: false, session: null });
  cloudOff.initializeFromUrl = async () => {
    unconfiguredInitCalls += 1;
    return null;
  };
  const store3 = createProfileStore({
    storage: createMemoryStorage(),
    cloud: cloudOff,
  });
  const outcome3 = await store3.start();
  assert.equal(unconfiguredInitCalls, 0);
  assert.equal(outcome3.ok, true);
  assert.equal(outcome3.recovery, false);
});

test('createProfileStore signUp() and signIn() handle email confirmation, connect Cloud Account, and emit onOwnerChange', async () => {
  const calls = [];
  const ownerChanges = [];
  const cloud = createMemoryCloud({
    configured: true,
    session: null,
    loadProfile: async () => ({
      profile: { id: 'u-auth', name: 'Ren', unlockedLevel: 4, progress: { 'kan-1': { stage: 2, availableAt: 100 } } },
      revision: 3,
    }),
  });
  cloud.signUp = async (email, password, redirect) => {
    calls.push(['signUp', email, password, redirect]);
    if (email === 'confirm@example.com') {
      return { requiresEmailConfirmation: true };
    }
    cloud.setSession({ user: { id: 'u-auth', email } });
    return { requiresEmailConfirmation: false, session: cloud.getSession() };
  };
  const makeSignIn = (targetCloud) => async (email, password) => {
    calls.push(['signIn', email, password]);
    if (password === 'wrong') {
      const err = new Error('The email or password is incorrect.');
      err.code = 'AUTH_ERROR';
      throw err;
    }
    targetCloud.setSession({ user: { id: 'u-auth', email } });
    return targetCloud.getSession();
  };
  cloud.signIn = makeSignIn(cloud);

  const store = createProfileStore({
    storage: createMemoryStorage(),
    cloud,
    redirectTo: () => 'https://komorebi.example/app',
    hooks: { onOwnerChange: (ev) => ownerChanges.push(ev) },
  });
  await store.start();

  // 1. signUp with requiresEmailConfirmation stays in guest mode and does not emit onOwnerChange
  const confirmOutcome = await store.signUp('confirm@example.com', 'password123');
  assert.equal(confirmOutcome.ok, true);
  assert.equal(confirmOutcome.blocked, false);
  assert.equal(confirmOutcome.requiresEmailConfirmation, true);
  assert.ok(confirmOutcome.notice.includes('Check your email'));
  assert.equal(store.view().mode, 'guest');
  assert.equal(ownerChanges.length, 0);
  assert.deepEqual(calls[0], ['signUp', 'confirm@example.com', 'password123', 'https://komorebi.example/app']);

  // 2. signUp with options.redirectTo and immediate session connects cloud and emits 'sign-up'
  const immediateOutcome = await store.signUp('ren@example.com', 'password123', { redirectTo: 'https://custom.example/' });
  assert.equal(immediateOutcome.ok, true);
  assert.equal(immediateOutcome.requiresEmailConfirmation, false);
  assert.equal(store.view().mode, 'cloud');
  assert.equal(store.view().ownerId, 'u-auth');
  assert.equal(store.view().profile.name, 'Ren');
  assert.deepEqual(calls[1], ['signUp', 'ren@example.com', 'password123', 'https://custom.example/']);
  assert.deepEqual(ownerChanges[0], {
    reason: 'sign-up',
    mode: 'cloud',
    ownerId: 'u-auth',
    notice: immediateOutcome.notice,
  });

  // 3. signIn failure returns error outcome without crashing
  const cloud2 = createMemoryCloud({
    configured: true,
    session: null,
    loadProfile: cloud.loadProfile,
  });
  cloud2.signIn = makeSignIn(cloud2);
  const ownerChanges2 = [];
  const store3 = createProfileStore({
    storage: createMemoryStorage(),
    cloud: cloud2,
    hooks: { onOwnerChange: (ev) => ownerChanges2.push(ev) },
  });
  await store3.start();

  const badSignIn = await store3.signIn('ren@example.com', 'wrong');
  assert.equal(badSignIn.ok, false);
  assert.equal(badSignIn.blocked, false);
  assert.equal(badSignIn.error, 'The email or password is incorrect.');
  assert.equal(badSignIn.code, 'AUTH_ERROR');
  assert.equal(store3.view().mode, 'guest');
  assert.equal(ownerChanges2.length, 0);

  // 4. signIn success connects cloud and emits 'sign-in'
  const goodSignIn = await store3.signIn('ren@example.com', 'password123');
  assert.equal(goodSignIn.ok, true);
  assert.equal(goodSignIn.blocked, false);
  assert.equal(store3.view().mode, 'cloud');
  assert.equal(store3.view().ownerId, 'u-auth');
  assert.deepEqual(ownerChanges2[0], {
    reason: 'sign-in',
    mode: 'cloud',
    ownerId: 'u-auth',
    notice: goodSignIn.notice,
  });
});

test('createProfileStore signOut() blocks on pending draft, tolerates cleanupNotifications warning/throw, resets to guest, and emits onOwnerChange', async () => {
  // 1. Blocked when cloud.hasPending is true
  const cloud1 = createMemoryCloud({
    configured: true,
    session: { user: { id: 'u1', email: 'a@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
    saveProfile: async () => {
      const err = new Error('Network unavailable');
      err.code = 'NETWORK_ERROR';
      throw err;
    },
  });
  let signOutCalls1 = 0;
  cloud1.signOut = async () => { signOutCalls1 += 1; };

  const store1 = createProfileStore({
    storage: createMemoryStorage(),
    cloud: cloud1,
  });
  await store1.start();
  await store1.save((p) => ({ ...p, unlockedLevel: 2 }));
  assert.equal(store1.view().cloud.hasPending, true);

  const blockedSignOut = await store1.signOut();
  assert.equal(blockedSignOut.ok, false);
  assert.equal(blockedSignOut.blocked, true);
  assert.ok(blockedSignOut.notice.includes('pending'));
  assert.equal(signOutCalls1, 0);
  assert.equal(store1.view().mode, 'cloud');

  // 2. Non-fatal cleanupNotifications warning is appended to notice without aborting sign-out
  const cloud2 = createMemoryCloud({
    configured: true,
    session: { user: { id: 'u2', email: 'b@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u2', name: 'Beni', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
  });
  let signOutCalls2 = 0;
  cloud2.signOut = async () => {
    signOutCalls2 += 1;
    cloud2.setSession(null);
  };
  const ownerChanges2 = [];
  const store2 = createProfileStore({
    storage: createMemoryStorage(),
    cloud: cloud2,
    cleanupNotifications: async () => ({ ok: false, message: 'Could not unregister push.' }),
    hooks: { onOwnerChange: (ev) => ownerChanges2.push(ev) },
  });
  await store2.start();
  assert.equal(store2.view().mode, 'cloud');

  const okSignOut = await store2.signOut();
  assert.equal(signOutCalls2, 1);
  assert.equal(okSignOut.ok, true);
  assert.equal(okSignOut.blocked, false);
  assert.ok(okSignOut.notice.includes('Signed out.'));
  assert.ok(okSignOut.notice.includes('Could not unregister push.'));
  assert.equal(store2.view().mode, 'guest');
  assert.deepEqual(ownerChanges2[0], {
    reason: 'sign-out',
    mode: 'guest',
    ownerId: store2.view().guest.activeId,
    notice: okSignOut.notice,
  });

  // 3. Thrown cleanupNotifications error also does not abort sign-out
  const cloud3 = createMemoryCloud({
    configured: true,
    session: { user: { id: 'u3', email: 'c@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u3', name: 'Chie', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
  });
  cloud3.signOut = async () => { cloud3.setSession(null); };
  const store3 = createProfileStore({
    storage: createMemoryStorage(),
    cloud: cloud3,
    cleanupNotifications: async () => { throw new Error('Push service down'); },
  });
  await store3.start();
  const okSignOut3 = await store3.signOut();
  assert.equal(okSignOut3.ok, true);
  assert.ok(okSignOut3.notice.includes('Push service down'));
  assert.equal(store3.view().mode, 'guest');
});

test('createProfileStore requestPasswordReset() and setPassword() validate locally, handle CURRENT_PASSWORD_INVALID, AUTH_REQUIRED, and recovery', async () => {
  const calls = [];
  const cloud = createMemoryCloud({
    configured: true,
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
  });
  cloud.requestPasswordReset = async (email, redirect) => {
    calls.push(['reset', email, redirect]);
    return { sent: true };
  };
  cloud.changePassword = async (currentPassword, newPassword) => {
    calls.push(['change', currentPassword, newPassword]);
    if (currentPassword === 'wrong-current') {
      const err = new Error('Current password is incorrect.');
      err.code = 'CURRENT_PASSWORD_INVALID';
      throw err;
    }
    if (currentPassword === 'expired-session') {
      cloud.setSession(null);
      const err = new Error('Your session has expired. Please sign in again.');
      err.code = 'AUTH_REQUIRED';
      throw err;
    }
    return cloud.getSession();
  };
  cloud.updatePassword = async (newPassword) => {
    calls.push(['update', newPassword]);
    return cloud.getSession();
  };

  const store = createProfileStore({
    storage: createMemoryStorage(),
    cloud,
    redirectTo: () => 'https://komorebi.example/',
  });
  await store.start();

  // 1. requestPasswordReset delegates with redirectTo fallback or override
  const reset1 = await store.requestPasswordReset('aki@example.com');
  assert.equal(reset1.ok, true);
  assert.ok(reset1.notice.includes('reset link'));
  assert.deepEqual(calls[0], ['reset', 'aki@example.com', 'https://komorebi.example/']);

  const reset2 = await store.requestPasswordReset('aki@example.com', { redirectTo: 'https://other.example/' });
  assert.equal(reset2.ok, true);
  assert.deepEqual(calls[1], ['reset', 'aki@example.com', 'https://other.example/']);

  // 2. Local validation rejects mismatched or short passwords without calling cloud
  const invalidRecovery = await store.setPassword({
    password: 'short',
    confirmation: 'short',
  });
  assert.equal(invalidRecovery.ok, false);
  assert.equal(invalidRecovery.code, 'INVALID_PASSWORD');
  assert.equal(calls.length, 2);

  const invalidChange = await store.setPassword({
    currentPassword: '',
    password: 'newpassword1',
    confirmation: 'newpassword1',
  });
  assert.equal(invalidChange.ok, false);
  assert.equal(invalidChange.code, 'INVALID_PASSWORD');
  assert.equal(calls.length, 2);

  // 3. Recovery update (currentPassword === undefined) calls updatePassword
  const recoveryOk = await store.setPassword({
    password: 'newpassword1',
    confirmation: 'newpassword1',
  });
  assert.equal(recoveryOk.ok, true);
  assert.deepEqual(calls[2], ['update', 'newpassword1']);

  // 4. CURRENT_PASSWORD_INVALID surfaces invalidField: 'current' without dropping session
  const badCurrent = await store.setPassword({
    currentPassword: 'wrong-current',
    password: 'newpassword2',
    confirmation: 'newpassword2',
  });
  assert.equal(badCurrent.ok, false);
  assert.equal(badCurrent.invalidField, 'current');
  assert.equal(badCurrent.authRequired, false);
  assert.equal(badCurrent.code, 'CURRENT_PASSWORD_INVALID');
  assert.equal(store.view().mode, 'cloud');
  assert.equal(store.view().cloud.signedIn, true);
  assert.equal(store.view().cloud.errorCode, '');

  // 5. AUTH_REQUIRED promotes into view().cloud.error / errorCode and sets authRequired: true
  const expired = await store.setPassword({
    currentPassword: 'expired-session',
    password: 'newpassword3',
    confirmation: 'newpassword3',
  });
  assert.equal(expired.ok, false);
  assert.equal(expired.authRequired, true);
  assert.equal(expired.code, 'AUTH_REQUIRED');
  assert.equal(store.view().mode, 'cloud');
  assert.equal(store.view().cloud.errorCode, 'AUTH_REQUIRED');
  assert.ok(store.view().cloud.error.length > 0);
});

test('createProfileStore start() and dispose() wire events for AUTH_STORAGE_KEY, GUEST_STORAGE_KEY, and gated focus refresh', async () => {
  const events = createMemoryEvents();
  const storage = createMemoryStorage({
    [GUEST_STORAGE_KEY]: JSON.stringify({
      version: 1,
      activeProfileId: 'g1',
      profiles: [{ id: 'g1', name: 'Guest 1', unlockedLevel: 1, progress: {} }],
    }),
  });
  let serverRecord = {
    profile: { id: 'u1', name: 'Cloud U1', unlockedLevel: 2, progress: {} },
    revision: 1,
  };
  let loadCalls = 0;
  const cloud = createMemoryCloud({
    configured: true,
    session: null,
    loadProfile: async () => {
      loadCalls += 1;
      return JSON.parse(JSON.stringify(serverRecord));
    },
  });

  let allowRefresh = false;
  const ownerChanges = [];
  const store = createProfileStore({
    storage,
    cloud,
    events,
    canBackgroundRefresh: () => allowRefresh,
    hooks: { onOwnerChange: (ev) => ownerChanges.push(ev) },
  });

  await store.start();
  assert.equal(events.listeners.get('storage')?.size, 1);
  assert.equal(events.listeners.get('focus')?.size, 1);

  // 1. GUEST_STORAGE_KEY change while signed out reloads guest storage and emits 'external-guest'
  storage.setRaw(GUEST_STORAGE_KEY, JSON.stringify({
    version: 1,
    activeProfileId: 'g1',
    profiles: [{ id: 'g1', name: 'Updated Guest', unlockedLevel: 3, progress: {} }],
  }));
  await events.dispatch('storage', { key: GUEST_STORAGE_KEY });
  assert.equal(store.view().profile.name, 'Updated Guest');
  assert.equal(ownerChanges.at(-1)?.reason, 'external-guest');
  assert.equal(ownerChanges.at(-1)?.mode, 'guest');

  // 2. AUTH_STORAGE_KEY change from guest -> signed-in u1 connects u1 and emits 'external-auth'
  cloud.setSession({ user: { id: 'u1', email: 'u1@example.com' } });
  await events.dispatch('storage', { key: AUTH_STORAGE_KEY });
  assert.equal(store.view().mode, 'cloud');
  assert.equal(store.view().ownerId, 'u1');
  assert.equal(store.view().profile.name, 'Cloud U1');
  assert.equal(ownerChanges.at(-1)?.reason, 'external-auth');
  assert.equal(ownerChanges.at(-1)?.mode, 'cloud');
  assert.equal(ownerChanges.at(-1)?.ownerId, 'u1');

  // 3. focus refresh is gated by canBackgroundRefresh()
  const loadsBeforeFocus = loadCalls;
  serverRecord = {
    profile: { id: 'u1', name: 'Cloud U1', unlockedLevel: 5, progress: {} },
    revision: 2,
  };
  allowRefresh = false;
  await events.dispatch('focus');
  assert.equal(loadCalls, loadsBeforeFocus);
  assert.equal(store.view().profile.unlockedLevel, 2);

  allowRefresh = true;
  await events.dispatch('focus');
  assert.equal(loadCalls, loadsBeforeFocus + 1);
  assert.equal(store.view().profile.unlockedLevel, 5);

  // 4. AUTH_STORAGE_KEY change from u1 -> signed-out resets to guest and emits 'external-auth'
  cloud.setSession(null);
  await events.dispatch('storage', { key: AUTH_STORAGE_KEY });
  assert.equal(store.view().mode, 'guest');
  assert.equal(ownerChanges.at(-1)?.reason, 'external-auth');
  assert.equal(ownerChanges.at(-1)?.mode, 'guest');

  // 5. dispose() removes listeners so subsequent events are ignored
  store.dispose();
  assert.equal(events.listeners.get('storage')?.size, 0);
  assert.equal(events.listeners.get('focus')?.size, 0);
});

test('createProfileStore defers external-auth onOwnerChange until pendingConnect settles when AUTH_STORAGE_KEY changes while busy', async () => {
  let releaseSave;
  const saveInFlight = new Promise((resolve) => { releaseSave = resolve; });
  const events = createMemoryEvents();
  const cloud = createMemoryCloud({
    configured: true,
    session: { user: { id: 'u1', email: 'u1@example.com' } },
    loadProfile: async () => {
      const id = cloud.getSession()?.user?.id;
      return {
        profile: { id, name: id === 'u2' ? 'User Two' : 'User One', unlockedLevel: 1, progress: {} },
        revision: 1,
      };
    },
    saveProfile: async () => {
      await saveInFlight;
      return { profile: { id: 'u1', name: 'User One', unlockedLevel: 2, progress: {} }, revision: 2 };
    },
  });

  const ownerChanges = [];
  const store = createProfileStore({
    storage: createMemoryStorage(),
    cloud,
    events,
    hooks: { onOwnerChange: (ev) => ownerChanges.push(ev) },
  });
  await store.start();
  assert.equal(store.view().ownerId, 'u1');

  // Start an async save so busy === true
  const savePromise = store.save((p) => ({ ...p, unlockedLevel: 2 }));
  assert.equal(store.view().busy, true);

  // Another tab switches Cloud Account to u2 while save is still in flight
  cloud.setSession({ user: { id: 'u2', email: 'u2@example.com' } });
  await events.dispatch('storage', { key: AUTH_STORAGE_KEY });

  // Must NOT emit external-auth in temporary guest mode before deferred connect() completes
  assert.equal(ownerChanges.length, 0);

  // Release the in-flight u1 save; settle() should run deferred connect() for u2 and then emit external-auth
  releaseSave();
  await savePromise;

  assert.equal(store.view().mode, 'cloud');
  assert.equal(store.view().ownerId, 'u2');
  assert.equal(store.view().profile.name, 'User Two');
  assert.deepEqual(ownerChanges, [{
    reason: 'external-auth',
    mode: 'cloud',
    ownerId: 'u2',
    notice: null,
  }]);
  store.dispose();
});

test('createProfileStore view().capabilities.saveBlockedNotice reflects unresolved cloud sync only', async () => {
  const EXPECTED_NOTICE = 'Resolve cloud sync first so your progress can be saved safely.';

  // Guest mode -> null
  const guestStore = createProfileStore({ storage: createMemoryStorage(), newProfile: makeCreateProfile() });
  await guestStore.start();
  assert.equal(guestStore.view().capabilities.saveBlockedNotice, null);
  guestStore.dispose();

  // Healthy cloud mode -> null (even while busy saving)
  let resolveSave;
  const healthyCloud = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
    saveProfile: () => new Promise((resolve) => { resolveSave = resolve; }),
  });
  const healthyStore = createProfileStore({ storage: createMemoryStorage(), cloud: healthyCloud });
  await healthyStore.start();
  assert.equal(healthyStore.view().capabilities.saveBlockedNotice, null);

  const pendingSave = healthyStore.save((p) => ({ ...p, unlockedLevel: 2 }));
  assert.equal(healthyStore.view().busy, true);
  assert.equal(healthyStore.view().capabilities.canSave, false);
  assert.equal(healthyStore.view().capabilities.saveBlockedNotice, null);
  resolveSave({ profile: { id: 'u1', name: 'Aki', unlockedLevel: 2, progress: {} }, revision: 2 });
  await pendingSave;
  assert.equal(healthyStore.view().capabilities.saveBlockedNotice, null);
  healthyStore.dispose();

  // Cloud error (e.g. CONFLICT) -> blocked notice
  const errorCloud = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
    saveProfile: async () => {
      const err = new Error('Conflict');
      err.code = 'CONFLICT';
      throw err;
    },
  });
  const errorStore = createProfileStore({ storage: createMemoryStorage(), cloud: errorCloud });
  await errorStore.start();
  await errorStore.save((p) => ({ ...p, unlockedLevel: 2 }));
  assert.equal(errorStore.view().capabilities.canSave, false);
  assert.equal(errorStore.view().capabilities.saveBlockedNotice, EXPECTED_NOTICE);
  errorStore.dispose();

  // Cloud placeholder (loadProfile failed) -> blocked notice
  const placeholderCloud = createMemoryCloud({
    session: { user: { id: 'u2', email: 'sora@example.com' } },
    loadProfile: async () => {
      const err = new Error('Network unreachable');
      err.code = 'NETWORK_ERROR';
      throw err;
    },
  });
  const placeholderStore = createProfileStore({ storage: createMemoryStorage(), cloud: placeholderCloud });
  await placeholderStore.start();
  assert.equal(placeholderStore.view().cloud.placeholder, true);
  assert.equal(placeholderStore.view().capabilities.canSave, false);
  assert.equal(placeholderStore.view().capabilities.saveBlockedNotice, EXPECTED_NOTICE);
  placeholderStore.dispose();
});

function assertSaveOutcomeShape(outcome) {
  assert.deepEqual(Object.keys(outcome).sort(), ['blocked', 'notice', 'ok', 'stale']);
  assert.equal(typeof outcome.ok, 'boolean');
  assert.equal(typeof outcome.blocked, 'boolean');
  assert.equal(typeof outcome.stale, 'boolean');
  assert.ok(outcome.notice === null || typeof outcome.notice === 'string');
}

test('createProfileStore save() returns exact { ok, blocked, stale, notice } shape across every path', async () => {
  // 1. Guest Profile: success, degraded success, and conflict (stale with single owner-change notice)
  const guestInitial = {
    version: 1,
    activeProfileId: 'g1',
    profiles: [{ id: 'g1', name: 'Guest 1', unlockedLevel: 1, progress: {} }],
  };
  const guestStorage = createMemoryStorage({ [GUEST_STORAGE_KEY]: JSON.stringify(guestInitial) });
  const guestOwnerEvents = [];
  const guestStore = createProfileStore({
    storage: guestStorage,
    newProfile: makeCreateProfile(),
    hooks: { onOwnerChange: (evt) => guestOwnerEvents.push(evt) },
  });
  await guestStore.start();

  const guestOk = await guestStore.save((p) => ({ ...p, unlockedLevel: 2 }));
  assertSaveOutcomeShape(guestOk);
  assert.deepEqual(guestOk, { ok: true, blocked: false, stale: false, notice: null });

  // External tab modifies guest storage -> conflict returns stale: true, notice: null, and emits one owner-change notice
  guestStorage.setRaw(GUEST_STORAGE_KEY, JSON.stringify({
    version: 1,
    activeProfileId: 'g1',
    profiles: [{ id: 'g1', name: 'Guest 1', unlockedLevel: 3, progress: {} }],
  }));
  const guestConflict = await guestStore.save((p) => ({ ...p, unlockedLevel: 4 }));
  assertSaveOutcomeShape(guestConflict);
  assert.deepEqual(guestConflict, { ok: false, blocked: false, stale: true, notice: null });
  assert.equal(guestOwnerEvents.length, 1);
  assert.equal(guestOwnerEvents[0].reason, 'guest-conflict');
  assert.equal(typeof guestOwnerEvents[0].notice, 'string');
  assert.ok(guestOwnerEvents[0].notice.length > 0);
  guestStore.dispose();

  // Degraded guest storage -> ok: true with warning notice
  const degradedStore = createProfileStore({
    storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } },
    newProfile: makeCreateProfile(),
  });
  await degradedStore.start();
  const guestDegraded = await degradedStore.save((p) => ({ ...p, unlockedLevel: 2 }));
  assertSaveOutcomeShape(guestDegraded);
  assert.equal(guestDegraded.ok, true);
  assert.equal(guestDegraded.blocked, false);
  assert.equal(guestDegraded.stale, false);
  assert.equal(typeof guestDegraded.notice, 'string');
  degradedStore.dispose();

  // 2. Cloud: busy guard, push success, push failure, cloud error (blocked), placeholder (blocked), signed-in mismatch, draft-owner mismatch
  let saveBehavior = async (profile, revision) => ({ profile, revision: revision + 1 });
  const cloud = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
    saveProfile: (profile, revision) => saveBehavior(profile, revision),
  });
  const store = createProfileStore({ storage: createMemoryStorage(), cloud });
  await store.start();

  // Busy guard
  let releaseFirst;
  saveBehavior = () => new Promise((resolve) => { releaseFirst = resolve; });
  const firstSave = store.save((p) => ({ ...p, unlockedLevel: 2 }));
  const busyOutcome = await store.save((p) => ({ ...p, unlockedLevel: 3 }));
  assertSaveOutcomeShape(busyOutcome);
  assert.deepEqual(busyOutcome, {
    ok: false,
    blocked: true,
    stale: false,
    notice: 'Please wait for the current sync to finish.',
  });
  releaseFirst({ profile: { id: 'u1', name: 'Aki', unlockedLevel: 2, progress: {} }, revision: 2 });
  const cloudOk = await firstSave;
  assertSaveOutcomeShape(cloudOk);
  assert.deepEqual(cloudOk, { ok: true, blocked: false, stale: false, notice: null });

  // Cloud push failure
  saveBehavior = async () => {
    const err = new Error('Server unavailable');
    err.code = 'NETWORK_ERROR';
    throw err;
  };
  const cloudFail = await store.save((p) => ({ ...p, unlockedLevel: 3 }));
  assertSaveOutcomeShape(cloudFail);
  assert.deepEqual(cloudFail, { ok: false, blocked: false, stale: false, notice: 'Server unavailable' });

  // Cloud error (blocked)
  const cloudErrorBlocked = await store.save((p) => ({ ...p, unlockedLevel: 4 }));
  assertSaveOutcomeShape(cloudErrorBlocked);
  assert.deepEqual(cloudErrorBlocked, {
    ok: false,
    blocked: true,
    stale: false,
    notice: 'Resolve cloud sync first so your progress can be saved safely.',
  });
  store.dispose();

  // Cloud placeholder (blocked)
  const placeholderCloud = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => { throw new Error('Load failed'); },
  });
  const placeholderStore = createProfileStore({ storage: createMemoryStorage(), cloud: placeholderCloud });
  await placeholderStore.start();
  const placeholderBlocked = await placeholderStore.save((p) => ({ ...p, unlockedLevel: 2 }));
  assertSaveOutcomeShape(placeholderBlocked);
  assert.deepEqual(placeholderBlocked, {
    ok: false,
    blocked: true,
    stale: false,
    notice: 'Resolve cloud sync first so your progress can be saved safely.',
  });
  placeholderStore.dispose();

  // Signed-in user mismatch before save
  const mismatchCloud = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
  });
  const mismatchStore = createProfileStore({ storage: createMemoryStorage(), cloud: mismatchCloud });
  await mismatchStore.start();
  mismatchCloud.setSession({ user: { id: 'u2', email: 'mika@example.com' } });
  const mismatchOutcome = await mismatchStore.save((p) => ({ ...p, unlockedLevel: 2 }));
  assertSaveOutcomeShape(mismatchOutcome);
  assert.deepEqual(mismatchOutcome, {
    ok: false,
    blocked: false,
    stale: false,
    notice: 'Sign in again to save your cloud progress.',
  });
  mismatchStore.dispose();

  // Draft-owner mismatch inside pushPending (session switches while persisting local draft)
  const draftMismatchCloud = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
  });
  const draftSwitchStorage = {
    getItem: () => null,
    setItem(key) {
      if (key === `${DRAFT_KEY}:u1`) {
        draftMismatchCloud.setSession({ user: { id: 'u2', email: 'mika@example.com' } });
      }
    },
    removeItem: () => {},
  };
  const draftMismatchStore = createProfileStore({ storage: draftSwitchStorage, cloud: draftMismatchCloud });
  await draftMismatchStore.start();
  const draftMismatchOutcome = await draftMismatchStore.save((p) => ({ ...p, unlockedLevel: 2 }));
  assertSaveOutcomeShape(draftMismatchOutcome);
  assert.deepEqual(draftMismatchOutcome, {
    ok: false,
    blocked: false,
    stale: false,
    notice: 'Sign in again as the account that owns this progress.',
  });
  draftMismatchStore.dispose();
});

test('createProfileStore cloud save() returns stale when owner changes mid-flight (epoch move or user change, resolve or reject)', async () => {
  // 1. Signed-in user changes mid-flight and cloud.saveProfile rejects -> stale, not generic failure
  let rejectSave1;
  const cloud1 = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
    saveProfile: () => new Promise((_, reject) => { rejectSave1 = reject; }),
  });
  const store1 = createProfileStore({ storage: createMemoryStorage(), cloud: cloud1 });
  await store1.start();

  const save1 = store1.save((p) => ({ ...p, unlockedLevel: 2 }));
  cloud1.setSession({ user: { id: 'u2', email: 'mika@example.com' } });
  rejectSave1(new Error('Network aborted'));
  const outcome1 = await save1;
  assertSaveOutcomeShape(outcome1);
  assert.deepEqual(outcome1, { ok: false, blocked: false, stale: true, notice: null });
  assert.equal(store1.view().cloud.error, '');
  store1.dispose();

  // 2. Store epoch moves via external auth storage event (sign-out in another tab) while save is in flight and rejects -> stale
  let rejectSave2;
  const events2 = createMemoryEvents();
  const cloud2 = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => ({
      profile: { id: 'u1', name: 'Aki', unlockedLevel: 1, progress: {} },
      revision: 1,
    }),
    saveProfile: () => new Promise((_, reject) => { rejectSave2 = reject; }),
  });
  const store2 = createProfileStore({ storage: createMemoryStorage(), cloud: cloud2, events: events2 });
  await store2.start();

  const save2 = store2.save((p) => ({ ...p, unlockedLevel: 2 }));
  cloud2.setSession(null);
  await events2.dispatch('storage', { key: AUTH_STORAGE_KEY });
  rejectSave2(new Error('Unauthorized'));
  const outcome2 = await save2;
  assertSaveOutcomeShape(outcome2);
  assert.deepEqual(outcome2, { ok: false, blocked: false, stale: true, notice: null });
  assert.equal(store2.view().mode, 'guest');
  store2.dispose();

  // 3. Store epoch moves via external auth storage event (account switch) while save is in flight and resolves -> stale
  let resolveSave3;
  const events3 = createMemoryEvents();
  const cloud3 = createMemoryCloud({
    session: { user: { id: 'u1', email: 'aki@example.com' } },
    loadProfile: async () => {
      const id = cloud3.getSession()?.user?.id;
      return {
        profile: { id, name: id === 'u2' ? 'Mika' : 'Aki', unlockedLevel: 1, progress: {} },
        revision: 1,
      };
    },
    saveProfile: () => new Promise((resolve) => { resolveSave3 = resolve; }),
  });
  const store3 = createProfileStore({ storage: createMemoryStorage(), cloud: cloud3, events: events3 });
  await store3.start();

  const save3 = store3.save((p) => ({ ...p, unlockedLevel: 2 }));
  cloud3.setSession({ user: { id: 'u2', email: 'mika@example.com' } });
  await events3.dispatch('storage', { key: AUTH_STORAGE_KEY });
  resolveSave3({ profile: { id: 'u1', name: 'Aki', unlockedLevel: 2, progress: {} }, revision: 2 });
  const outcome3 = await save3;
  assertSaveOutcomeShape(outcome3);
  assert.deepEqual(outcome3, { ok: false, blocked: false, stale: true, notice: null });
  assert.equal(store3.view().ownerId, 'u2');
  store3.dispose();
});



