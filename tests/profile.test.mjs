import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BACKUP_APP,
  BACKUP_MAX_BYTES,
  BACKUP_VERSION,
  GUEST_STORAGE_KEY,
  MAX_NAME_LENGTH,
  ProfileError,
  createGuestStore,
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

