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
  createGuestStore,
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

test('createGuestStore load() initializes Learner 1 in memory when storage is empty without eager writes', () => {
  const storage = createMemoryStorage();
  const store = createGuestStore({
    storage,
    createProfile: makeCreateProfile(),
  });

  const state = store.load();
  assert.equal(GUEST_STORAGE_KEY, 'komorebi.study.v1');
  assert.equal(state.version, 1);
  assert.equal(state.profiles.length, 1);
  assert.equal(state.profiles[0].name, 'Learner 1');
  assert.equal(state.activeProfileId, state.profiles[0].id);
  assert.equal(store.activeProfile().id, state.profiles[0].id);
  assert.equal(store.profiles().length, 1);
  assert.equal(store.storageOK(), true);
  assert.equal(storage.writes.length, 0);
});

test('createGuestStore load() restores multi-profile state losslessly and falls back missing activeProfileId', () => {
  const stored = {
    version: 1,
    activeProfileId: 'missing-id',
    extraTopField: 'kept',
    profiles: [
      {
        id: 'p1',
        name: 'Aki',
        unlockedLevel: 5,
        extraProfileField: { nested: true },
        progress: {
          'rad-1': { stage: 3, availableAt: 123456 },
          'future-level-99-kanji': { stage: 6, availableAt: 999999 },
        },
        contextPractice: {
          'pack-1': {
            completedAt: 5000,
            patterns: ['wa-desu'],
            lastScore: { correct: 4, total: 5 },
          },
        },
      },
      {
        id: 'p2',
        name: 'Ren',
        unlockedLevel: 1,
        progress: {},
      },
    ],
  };
  const storage = createMemoryStorage({
    [GUEST_STORAGE_KEY]: JSON.stringify(stored),
  });
  const store = createGuestStore({ storage, createProfile: makeCreateProfile() });

  const state = store.load();
  assert.equal(store.storageOK(), true);
  assert.equal(state.activeProfileId, 'p1');
  assert.equal(store.activeProfile().id, 'p1');
  assert.equal(store.profiles().length, 2);
  assert.deepEqual(state.profiles[0].progress['future-level-99-kanji'], { stage: 6, availableAt: 999999 });
  assert.deepEqual(state.profiles[0].contextPractice['pack-1'], stored.profiles[0].contextPractice['pack-1']);
  assert.deepEqual(state.profiles[0].extraProfileField, { nested: true });
  assert.equal(state.extraTopField, 'kept');
  assert.equal(storage.writes.length, 0);
});

test('createGuestStore load() preserves corrupted/invalid storage bytes and falls back to Learner 1 with storageOK() = false', () => {
  const invalidPayloads = [
    '{not json',
    JSON.stringify({ version: 2, activeProfileId: 'p1', profiles: [{ id: 'p1', name: 'Aki', progress: {} }] }),
    JSON.stringify({ version: 1, activeProfileId: 'p1', profiles: 'not-an-array' }),
    JSON.stringify({ version: 1, activeProfileId: 'p1', profiles: [] }),
    JSON.stringify({ version: 1, activeProfileId: 'p1', profiles: [{ id: 'p1', name: 'Aki', progress: { x: { stage: 99, availableAt: 0 } } }] }),
  ];

  for (const raw of invalidPayloads) {
    const storage = createMemoryStorage({ [GUEST_STORAGE_KEY]: raw });
    const store = createGuestStore({ storage, createProfile: makeCreateProfile() });

    const state = store.load();
    assert.equal(store.storageOK(), false);
    assert.equal(state.profiles.length, 1);
    assert.equal(state.profiles[0].name, 'Learner 1');
    assert.equal(storage.raw(), raw);
    assert.equal(storage.writes.length, 0);
  }

  const throwingStorage = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('Should not be called');
    },
  };
  const store = createGuestStore({ storage: throwingStorage, createProfile: makeCreateProfile() });
  const state = store.load();
  assert.equal(store.storageOK(), false);
  assert.equal(state.profiles[0].name, 'Learner 1');
});

test('createGuestStore saveProfile() persists updates and fires onChange', () => {
  const storage = createMemoryStorage();
  const changes = [];
  const store = createGuestStore({
    storage,
    createProfile: makeCreateProfile(),
    hooks: {
      onChange: (nextState) => changes.push(nextState),
    },
  });

  store.load();
  const updated = {
    ...store.activeProfile(),
    progress: { 'rad-1': { stage: 1, availableAt: 1000 } },
  };
  const ok = store.saveProfile(updated);

  assert.equal(ok, true);
  assert.equal(storage.writes.length, 1);
  assert.equal(storage.writes[0][0], GUEST_STORAGE_KEY);
  assert.deepEqual(store.activeProfile().progress['rad-1'], { stage: 1, availableAt: 1000 });
  assert.equal(changes.length, 1);
  assert.deepEqual(JSON.parse(storage.raw()).profiles[0].progress['rad-1'], { stage: 1, availableAt: 1000 });
});

test('createGuestStore mutating operations degrade gracefully when storageOK() is false or setItem throws', () => {
  // Case 1: storageOK() is already false from corrupted load
  const corruptedRaw = '{bad json';
  const corruptedStorage = createMemoryStorage({ [GUEST_STORAGE_KEY]: corruptedRaw });
  const warnings1 = [];
  const store1 = createGuestStore({
    storage: corruptedStorage,
    createProfile: makeCreateProfile(),
    hooks: {
      onStorageWarning: (msg) => warnings1.push(msg),
    },
  });
  store1.load();
  assert.equal(store1.storageOK(), false);

  const updated1 = {
    ...store1.activeProfile(),
    progress: { 'rad-1': { stage: 1, availableAt: 2000 } },
  };
  assert.equal(store1.saveProfile(updated1), true);
  assert.equal(store1.storageOK(), false);
  assert.deepEqual(store1.activeProfile().progress['rad-1'], { stage: 1, availableAt: 2000 });
  assert.equal(store1.addProfile('Sora'), true);
  assert.equal(store1.activeProfile().name, 'Sora');
  assert.equal(store1.selectProfile(updated1.id), true);
  assert.equal(store1.activeProfile().id, updated1.id);
  assert.equal(corruptedStorage.writes.length, 0);
  assert.equal(corruptedStorage.raw(), corruptedRaw);
  assert.deepEqual(warnings1, [
    'Saving is unavailable. Export a backup before you close this tab.',
    'Saving is unavailable. Export a backup before you close this tab.',
    'Saving is unavailable. Export a backup before you close this tab.',
  ]);

  // Case 2: storage.setItem throws on write (e.g. quota exceeded)
  const quotaStorage = {
    getItem: () => null,
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  const warnings2 = [];
  const store2 = createGuestStore({
    storage: quotaStorage,
    createProfile: makeCreateProfile(),
    hooks: {
      onStorageWarning: (msg) => warnings2.push(msg),
    },
  });
  store2.load();
  assert.equal(store2.storageOK(), true);

  const updated2 = {
    ...store2.activeProfile(),
    progress: { 'kan-1': { stage: 2, availableAt: 3000 } },
  };
  assert.equal(store2.saveProfile(updated2), true);
  assert.equal(store2.storageOK(), false);
  assert.deepEqual(store2.activeProfile().progress['kan-1'], { stage: 2, availableAt: 3000 });
  assert.deepEqual(warnings2, ['Your browser could not save. Export a backup before closing.']);
});

test('createGuestStore detects cross-tab conflict, aborts overwrite, reloads latest state, and allows retry', () => {
  const initial = {
    version: 1,
    activeProfileId: 'p1',
    profiles: [{ id: 'p1', name: 'Learner 1', unlockedLevel: 1, progress: {} }],
  };
  const storage = createMemoryStorage({ [GUEST_STORAGE_KEY]: JSON.stringify(initial) });
  let conflicts = 0;
  const store = createGuestStore({
    storage,
    createProfile: makeCreateProfile(),
    hooks: {
      onConflict: () => { conflicts += 1; },
    },
  });

  store.load();

  // Another tab writes newer progress
  const tab2State = {
    version: 1,
    activeProfileId: 'p1',
    profiles: [{ id: 'p1', name: 'Learner 1', unlockedLevel: 2, progress: { 'rad-1': { stage: 5, availableAt: 9000 } } }],
  };
  storage.setRaw(GUEST_STORAGE_KEY, JSON.stringify(tab2State));

  const staleWrite = { ...store.activeProfile(), progress: { 'kan-1': { stage: 1, availableAt: 1000 } } };
  const ok = store.saveProfile(staleWrite);

  assert.equal(ok, false);
  assert.equal(conflicts, 1);
  assert.equal(storage.writes.length, 0);
  assert.equal(store.storageOK(), true);
  assert.equal(store.activeProfile().unlockedLevel, 2);
  assert.deepEqual(store.activeProfile().progress['rad-1'], { stage: 5, availableAt: 9000 });

  // Retry against refreshed savedRaw succeeds
  const retryWrite = {
    ...store.activeProfile(),
    progress: { ...store.activeProfile().progress, 'kan-1': { stage: 1, availableAt: 1000 } },
  };
  assert.equal(store.saveProfile(retryWrite), true);
  assert.equal(storage.writes.length, 1);
  assert.deepEqual(JSON.parse(storage.raw()).profiles[0].progress, {
    'rad-1': { stage: 5, availableAt: 9000 },
    'kan-1': { stage: 1, availableAt: 1000 },
  });
});

test('createGuestStore reload() refreshes state, savedRaw, and storageOK after external storage change', () => {
  const storage = createMemoryStorage({ [GUEST_STORAGE_KEY]: '{corrupted' });
  const changes = [];
  const store = createGuestStore({
    storage,
    createProfile: makeCreateProfile(),
    hooks: {
      onChange: (nextState) => changes.push(nextState),
    },
  });

  store.load();
  assert.equal(store.storageOK(), false);

  // Another tab writes valid state
  const external = {
    version: 1,
    activeProfileId: 'p9',
    profiles: [{ id: 'p9', name: 'Sora', unlockedLevel: 3, progress: {} }],
  };
  storage.setRaw(GUEST_STORAGE_KEY, JSON.stringify(external));

  const reloaded = store.reload();
  assert.equal(store.storageOK(), true);
  assert.equal(reloaded.activeProfileId, 'p9');
  assert.equal(store.activeProfile().name, 'Sora');
  assert.equal(changes.length, 1);

  // Subsequent save uses refreshed savedRaw without conflict
  assert.equal(store.saveProfile({ ...store.activeProfile(), unlockedLevel: 4 }), true);
  assert.equal(JSON.parse(storage.raw()).profiles[0].unlockedLevel, 4);
});

test('createGuestStore addProfile() trims name, rejects blank names, creates/activates profile, and selectProfile() switches profiles', () => {
  const storage = createMemoryStorage();
  const store = createGuestStore({
    storage,
    createProfile: makeCreateProfile(),
  });

  store.load();
  const initialId = store.activeProfile().id;

  // Blank or whitespace-only names are ignored without mutating state or storage
  assert.equal(store.addProfile(''), false);
  assert.equal(store.addProfile('   \t\n  '), false);
  assert.equal(store.addProfile(null), false);
  assert.equal(store.profiles().length, 1);
  assert.equal(storage.writes.length, 0);

  // Valid name is trimmed, appended, activated, and persisted
  assert.equal(store.addProfile('  Mika  '), true);
  assert.equal(store.profiles().length, 2);
  assert.equal(store.activeProfile().name, 'Mika');
  const mikaId = store.activeProfile().id;
  assert.notEqual(mikaId, initialId);
  assert.equal(storage.writes.length, 1);
  assert.equal(JSON.parse(storage.raw()).activeProfileId, mikaId);

  // Unknown profileId is ignored
  assert.equal(store.selectProfile('does-not-exist'), false);
  assert.equal(store.activeProfile().id, mikaId);
  assert.equal(storage.writes.length, 1);

  // Switching back to initial profile persists
  assert.equal(store.selectProfile(initialId), true);
  assert.equal(store.activeProfile().id, initialId);
  assert.equal(storage.writes.length, 2);
  assert.equal(JSON.parse(storage.raw()).activeProfileId, initialId);
});

test('createGuestStore importProfile() assigns fresh ID, clamps name within MAX_NAME_LENGTH, deep-copies losslessly, activates, and persists', () => {
  const storage = createMemoryStorage();
  const changes = [];
  let seq = 0;
  const store = createGuestStore({
    storage,
    createProfile: makeCreateProfile(),
    randomId: () => `imported-${++seq}`,
    hooks: { onChange: (s) => changes.push(s) },
  });

  store.load();
  const longName = 'A'.repeat(45); // 45 > 38; 38 + ' (imported)'.length (11) = 49 <= MAX_NAME_LENGTH (50)
  const backupProfile = {
    id: 'original-cloud-or-guest-id',
    name: longName,
    unlockedLevel: 7,
    extraProfileField: { badge: 'gold' },
    progress: {
      'future-level-99-kanji': { stage: 6, availableAt: 999999 },
    },
    contextPractice: {
      'pack-1': {
        completedAt: 5000,
        patterns: ['wa-desu'],
        lastScore: { correct: 4, total: 5 },
      },
    },
  };

  const ok = store.importProfile(backupProfile);
  assert.equal(ok, true);
  assert.equal(store.profiles().length, 2);
  assert.equal(store.activeProfile().id, 'imported-1');
  assert.equal(store.activeProfile().name, `${'A'.repeat(38)} (imported)`);
  assert.ok(store.activeProfile().name.length <= MAX_NAME_LENGTH);
  assert.deepEqual(store.activeProfile().progress['future-level-99-kanji'], { stage: 6, availableAt: 999999 });
  assert.deepEqual(store.activeProfile().contextPractice['pack-1'], backupProfile.contextPractice['pack-1']);
  assert.deepEqual(store.activeProfile().extraProfileField, { badge: 'gold' });

  // Caller input must never be mutated
  assert.equal(backupProfile.id, 'original-cloud-or-guest-id');
  assert.equal(backupProfile.name, longName);
  store.activeProfile().progress['rad-1'] = { stage: 1, availableAt: 100 };
  assert.equal(backupProfile.progress['rad-1'], undefined);

  // Persisted to storage and notified via onChange
  assert.equal(storage.writes.length, 1);
  const persisted = JSON.parse(storage.raw());
  assert.equal(persisted.activeProfileId, 'imported-1');
  assert.equal(persisted.profiles.length, 2);
  assert.equal(changes.length, 1);
});

test('createGuestStore importProfile() aborts on cross-tab conflict, reloads latest state, and degrades when storageOK() is false', () => {
  const initial = {
    version: 1,
    activeProfileId: 'p1',
    profiles: [{ id: 'p1', name: 'Tab 1', unlockedLevel: 1, progress: {} }],
  };
  const external = {
    version: 1,
    activeProfileId: 'p2',
    profiles: [{ id: 'p2', name: 'Tab 2', unlockedLevel: 3, progress: {} }],
  };
  const storage = createMemoryStorage({
    [GUEST_STORAGE_KEY]: JSON.stringify(initial),
  });
  let conflicts = 0;
  const warnings = [];
  const store = createGuestStore({
    storage,
    createProfile: makeCreateProfile(),
    randomId: () => 'imported-conflict',
    hooks: {
      onConflict: () => { conflicts += 1; },
      onStorageWarning: (msg) => warnings.push(msg),
    },
  });

  store.load();
  storage.setRaw(GUEST_STORAGE_KEY, JSON.stringify(external));

  const ok = store.importProfile({ name: 'Backup', unlockedLevel: 2, progress: {} });
  assert.equal(ok, false);
  assert.equal(conflicts, 1);
  assert.equal(storage.writes.length, 0);
  assert.equal(store.activeProfile().id, 'p2');
  assert.equal(store.profiles().length, 1);

  // Degraded storage: importProfile updates in-memory state, warns, and returns true without touching storage
  const throwingStorage = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError'); },
  };
  const degradedStore = createGuestStore({
    storage: throwingStorage,
    createProfile: makeCreateProfile(),
    randomId: () => 'imported-degraded',
    hooks: { onStorageWarning: (msg) => warnings.push(msg) },
  });
  degradedStore.load();
  assert.equal(degradedStore.importProfile({ name: 'Offline', unlockedLevel: 4, progress: {} }), true);
  assert.equal(degradedStore.storageOK(), false);
  assert.equal(degradedStore.activeProfile().id, 'imported-degraded');
  assert.equal(degradedStore.activeProfile().name, 'Offline (imported)');
  assert.equal(warnings.length, 1);
});

test('readBackupFile() rejects invalid files and schemas while leaving guest storage unchanged', async () => {
  const initialRaw = JSON.stringify({
    version: 1,
    activeProfileId: 'p1',
    profiles: [{ id: 'p1', name: 'Existing', unlockedLevel: 1, progress: {} }],
  });
  const storage = createMemoryStorage({ [GUEST_STORAGE_KEY]: initialRaw });
  const store = createGuestStore({ storage, createProfile: makeCreateProfile() });
  store.load();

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
      async () => {
        const validated = await readBackupFile(candidate);
        store.importProfile(validated);
      },
      (err) => err instanceof ProfileError,
    );
  }

  assert.equal(storage.writes.length, 0);
  assert.equal(storage.raw(), initialRaw);
  assert.equal(store.profiles().length, 1);
  assert.equal(store.activeProfile().id, 'p1');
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
    canSignOut: false,
    canTransferGuest: false,
    canImportBackup: true,
    importTarget: 'guest',
  });
  assert.equal(emptyStorage.writes.length, 0);

  // 2. Lossless multi-profile load
  const stored = {
    version: 1,
    activeProfileId: 'p1',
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
  assert.deepEqual(popView.profile.extraProfileField, { badge: 'gold' });
  assert.equal(populatedStorage.writes.length, 0);

  // 3. Corrupted storage preserves raw bytes and sets storageOK: false
  const rawCorrupted = '{corrupted';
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
  assert.deepEqual(fullOutcome, { ok: true, blocked: false, notice: null });
  assert.equal(store.view().guest.activeSubjectCount, 1);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].guest.activeSubjectCount, 1);
  assert.equal(ownerChanges.length, 0);

  const updaterOutcome = await store.save((current) => ({
    ...current,
    progress: { ...current.progress, 'kan-1': { stage: 2, availableAt: 2000 } },
  }));
  assert.deepEqual(updaterOutcome, { ok: true, blocked: false, notice: null });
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
  assert.equal(conflictOutcome.ok, false);
  assert.equal(conflictOutcome.blocked, false);
  assert.equal(typeof conflictOutcome.notice, 'string');
  assert.ok(conflictOutcome.notice.length > 0);
  assert.equal(conflictStorage.writes.length, 0);
  assert.equal(conflictStore.view().profile.unlockedLevel, 2);
  assert.deepEqual(conflictStore.view().profile.progress['rad-1'], { stage: 5, availableAt: 9000 });
  assert.equal(conflictEvents.length, 1);
  assert.deepEqual(conflictEvents[0], {
    reason: 'guest-conflict',
    mode: 'guest',
    ownerId: 'p1',
    notice: conflictOutcome.notice,
  });
  assert.equal(conflictChanges.length, 1);

  // Retry succeeds against refreshed storage
  const retryOutcome = await conflictStore.save((current) => ({
    ...current,
    progress: { ...current.progress, 'kan-1': { stage: 1, availableAt: 1000 } },
  }));
  assert.deepEqual(retryOutcome, { ok: true, blocked: false, notice: null });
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
  assert.deepEqual(saveB, { ok: true, blocked: false, notice: null });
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
  assert.equal(inflightResult.ok, false);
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

test('createProfileStore start() invokes cloud.initializeFromUrl() when configured, surfaces recovery, and captures thrown errors', async () => {
  // 1. Recovery flow establishes session and connects cloud profile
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
  cloud.signIn = async (email, password) => {
    calls.push(['signIn', email, password]);
    if (password === 'wrong') {
      const err = new Error('The email or password is incorrect.');
      err.code = 'AUTH_ERROR';
      throw err;
    }
    cloud.setSession({ user: { id: 'u-auth', email } });
    return cloud.getSession();
  };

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
  cloud2.signIn = async (email, password) => {
    if (password === 'wrong') {
      const err = new Error('The email or password is incorrect.');
      err.code = 'AUTH_ERROR';
      throw err;
    }
    cloud2.setSession({ user: { id: 'u-auth', email } });
    return cloud2.getSession();
  };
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

