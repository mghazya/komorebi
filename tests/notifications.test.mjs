import test from 'node:test';
import assert from 'node:assert/strict';
import { createReviewNotifications } from '../notifications.mjs';

const VALID_VAPID_KEY = 'BMRlYAei4SQEIt6y5WAxmmyNzHVvl-rhnCtpErI8unJefvSiNnd_JZ1vNhwO8CDhLyZFMZZkFQY6vBKF5mkD8kI';

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeEnvironment({
  userId = 'user-1',
  isSecureContext = true,
  hasServiceWorker = true,
  hasPushManager = true,
  hasNotification = true,
  permission = 'default',
  requestPermissionResult = 'granted',
  existingSubscription = null,
  subscribeResult = null,
  cloudRecords = [],
} = {}) {
  let currentUserId = userId;
  let currentSub = existingSubscription;
  let currentRecords = [...cloudRecords];
  let currentPermission = permission;

  const calls = {
    register: 0,
    getRegistration: 0,
    requestPermission: 0,
    subscribe: 0,
    unsubscribe: [],
    listPushSubscriptions: 0,
    registerPushSubscription: [],
    removePushSubscription: [],
  };

  function makeSub(endpoint, { unsubscribeResult = true, unsubscribeError = null } = {}) {
    return {
      endpoint,
      toJSON() {
        return { endpoint, keys: { p256dh: 'p256dh-key', auth: 'auth-key' } };
      },
      async unsubscribe() {
        calls.unsubscribe.push(endpoint);
        if (unsubscribeError) throw unsubscribeError;
        if (unsubscribeResult && currentSub?.endpoint === endpoint) {
          currentSub = null;
        }
        return unsubscribeResult;
      },
    };
  }

  const registration = {
    active: {},
    pushManager: {
      async getSubscription() {
        return currentSub;
      },
      async subscribe(opts) {
        calls.subscribe++;
        if (typeof subscribeResult === 'function') {
          currentSub = await subscribeResult(opts, makeSub);
        } else if (subscribeResult) {
          currentSub = subscribeResult;
        } else {
          currentSub = makeSub(`https://push.example/sub-${calls.subscribe}`);
        }
        return currentSub;
      },
    },
  };

  const win = { isSecureContext };
  if (hasPushManager) win.PushManager = function PushManager() {};
  if (hasNotification) {
    win.Notification = {
      get permission() {
        return currentPermission;
      },
      async requestPermission() {
        calls.requestPermission++;
        const res = typeof requestPermissionResult === 'function'
          ? await requestPermissionResult()
          : requestPermissionResult;
        currentPermission = res;
        return res;
      },
    };
  }

  const nav = {};
  if (hasServiceWorker) {
    nav.serviceWorker = {
      async register() {
        calls.register++;
        return registration;
      },
      async getRegistration() {
        calls.getRegistration++;
        return registration;
      },
      ready: Promise.resolve(registration),
    };
  }

  let listHandler = null;
  let registerHandler = null;
  let removeHandler = null;

  const cloud = {
    getSession() {
      return currentUserId ? { user: { id: currentUserId } } : null;
    },
    async listPushSubscriptions() {
      calls.listPushSubscriptions++;
      if (listHandler) return listHandler();
      return [...currentRecords];
    },
    async registerPushSubscription(subJson) {
      calls.registerPushSubscription.push(subJson);
      if (registerHandler) return registerHandler(subJson);
      currentRecords = [...currentRecords, { endpoint: subJson.endpoint }];
    },
    async removePushSubscription(endpoint) {
      calls.removePushSubscription.push(endpoint);
      if (removeHandler) return removeHandler(endpoint);
      currentRecords = currentRecords.filter((r) => r.endpoint !== endpoint);
    },
  };

  return {
    win,
    nav,
    cloud,
    calls,
    registration,
    makeSub,
    setUser(id) { currentUserId = id; },
    setSub(sub) { currentSub = sub; },
    setRecords(recs) { currentRecords = [...recs]; },
    setPermission(p) { currentPermission = p; },
    setListHandler(fn) { listHandler = fn; },
    setRegisterHandler(fn) { registerHandler = fn; },
    setRemoveHandler(fn) { removeHandler = fn; },
  };
}

test('Review Reminder without public key reports unavailable, canEnable false, and cleanupForSignOut is a no-op', async () => {
  const env = createFakeEnvironment();
  let changes = 0;
  const reminders = createReviewNotifications({
    cloud: env.cloud,
    publicKey: '',
    win: env.win,
    nav: env.nav,
    onChange: () => { changes++; },
  });

  const initial = reminders.view();
  assert.equal(initial.canEnable, false);
  assert.equal(initial.enabled, false);
  assert.equal(initial.pending, false);
  assert.equal(initial.error, null);
  assert.match(initial.message, /coming soon/i);

  await reminders.refresh();
  const afterRefresh = reminders.view();
  assert.equal(afterRefresh.canEnable, false);
  assert.equal(afterRefresh.enabled, false);
  assert.equal(afterRefresh.pending, false);
  assert.equal(afterRefresh.error, null);
  assert.match(afterRefresh.message, /coming soon/i);
  assert.ok(changes >= 1);

  const cleanup = await reminders.cleanupForSignOut();
  assert.deepEqual(cleanup, { ok: true });
  assert.equal(env.calls.getRegistration, 0);
  assert.equal(env.calls.removePushSubscription.length, 0);
});

test('Review Reminder unsubscribes another account subscription before subscribing for current account', async () => {
  const env = createFakeEnvironment({ userId: 'user-b' });
  const otherAccountSub = env.makeSub('https://push.example/other-account');
  env.setSub(otherAccountSub);
  env.setRecords([]); // current user does not own otherAccountSub

  const reminders = createReviewNotifications({
    cloud: env.cloud,
    publicKey: VALID_VAPID_KEY,
    win: env.win,
    nav: env.nav,
  });

  await reminders.refresh();
  assert.equal(reminders.view().canEnable, true);
  assert.equal(reminders.view().enabled, false);

  await reminders.toggle();

  assert.deepEqual(env.calls.unsubscribe, ['https://push.example/other-account']);
  assert.equal(env.calls.subscribe, 1);
  assert.equal(env.calls.registerPushSubscription.length, 1);
  assert.notEqual(env.calls.registerPushSubscription[0].endpoint, 'https://push.example/other-account');

  const afterEnable = reminders.view();
  assert.equal(afterEnable.enabled, true);
  assert.equal(afterEnable.canEnable, true);
  assert.equal(afterEnable.pending, false);
  assert.equal(afterEnable.error, null);
  assert.match(afterEnable.message, /Reminders are on for this device/);
});

test('Review Reminder account change mid-enable ends in an error view and cleans up newly created subscription', async () => {
  const subscribeEntered = deferred();
  const gate = deferred();
  const env = createFakeEnvironment({
    userId: 'user-a',
    subscribeResult: async (_opts, makeSub) => {
      const sub = makeSub('https://push.example/created-mid-switch');
      subscribeEntered.resolve();
      await gate.promise;
      return sub;
    },
  });

  const changes = [];
  const reminders = createReviewNotifications({
    cloud: env.cloud,
    publicKey: VALID_VAPID_KEY,
    win: env.win,
    nav: env.nav,
    onChange: () => { changes.push(reminders.view()); },
  });

  await reminders.refresh();
  assert.equal(reminders.view().enabled, false);

  const togglePromise = reminders.toggle();
  // Pending immediately while enable is in flight
  assert.equal(reminders.view().pending, true);
  assert.equal(reminders.view().error, null);

  // Wait until pushManager.subscribe() is in flight, then switch account
  await subscribeEntered.promise;
  env.setUser('user-b');
  gate.resolve();
  await togglePromise;

  const finalView = reminders.view();
  assert.equal(finalView.pending, false);
  assert.equal(finalView.canEnable, false);
  assert.equal(finalView.enabled, false);
  assert.match(finalView.error, /Account changed/i);
  assert.equal(finalView.message, finalView.error);
  // Newly created subscription was rolled back via unsubscribe and never registered on cloud
  assert.deepEqual(env.calls.unsubscribe, ['https://push.example/created-mid-switch']);
  assert.equal(env.calls.registerPushSubscription.length, 0);
});

test('cleanupForSignOut never throws even when browser registration, server removal, or unsubscribe fails', async () => {
  // 1. Server removal throws, browser unsubscribe succeeds -> returns { ok: false, browserUnsubscribed: true }
  const env1 = createFakeEnvironment({ userId: 'user-1' });
  env1.setSub(env1.makeSub('https://push.example/sub-1'));
  env1.setRemoveHandler(async () => { throw new Error('server down'); });
  const r1 = createReviewNotifications({
    cloud: env1.cloud,
    publicKey: VALID_VAPID_KEY,
    win: env1.win,
    nav: env1.nav,
  });
  const res1 = await r1.cleanupForSignOut();
  assert.equal(res1.ok, false);
  assert.equal(res1.browserUnsubscribed, true);
  assert.equal(res1.serverRemoved, false);
  assert.match(res1.message, /server record could not be removed/i);

  // 2. Browser unsubscribe throws -> returns { ok: false, browserUnsubscribed: false }
  const env2 = createFakeEnvironment({ userId: 'user-1' });
  env2.setSub(env2.makeSub('https://push.example/sub-2', { unsubscribeError: new Error('browser fail') }));
  const r2 = createReviewNotifications({
    cloud: env2.cloud,
    publicKey: VALID_VAPID_KEY,
    win: env2.win,
    nav: env2.nav,
  });
  const res2 = await r2.cleanupForSignOut();
  assert.equal(res2.ok, false);
  assert.equal(res2.browserUnsubscribed, false);
  assert.match(res2.message, /could not be turned off in this browser/i);

  // 3. getRegistration throws -> returns { ok: false } without throwing
  const env3 = createFakeEnvironment({ userId: 'user-1' });
  env3.nav.serviceWorker.getRegistration = async () => { throw new Error('sw broken'); };
  const r3 = createReviewNotifications({
    cloud: env3.cloud,
    publicKey: VALID_VAPID_KEY,
    win: env3.win,
    nav: env3.nav,
  });
  const res3 = await r3.cleanupForSignOut();
  assert.equal(res3.ok, false);
  assert.match(res3.message, /Could not check/i);

  // 4. Unexpected throw in currentUser() -> still never throws
  const env4 = createFakeEnvironment({ userId: 'user-1' });
  env4.setSub(env4.makeSub('https://push.example/sub-4'));
  env4.cloud.getSession = () => { throw new Error('unexpected crash'); };
  const r4 = createReviewNotifications({
    cloud: env4.cloud,
    publicKey: VALID_VAPID_KEY,
    win: env4.win,
    nav: env4.nav,
  });
  const res4 = await r4.cleanupForSignOut();
  assert.equal(res4.ok, false);
  assert.match(res4.message, /cleanup did not finish/i);
});

test('Superseded refresh is ignored and never overwrites a newer refresh view', async () => {
  const firstListEntered = deferred();
  const firstList = deferred();
  const secondList = deferred();
  let callNum = 0;

  const env = createFakeEnvironment({ userId: 'user-1' });
  const sub = env.makeSub('https://push.example/device-sub');
  env.setSub(sub);
  env.setListHandler(() => {
    callNum++;
    if (callNum === 1) {
      firstListEntered.resolve();
      return firstList.promise;
    }
    return secondList.promise;
  });

  const reminders = createReviewNotifications({
    cloud: env.cloud,
    publicKey: VALID_VAPID_KEY,
    win: env.win,
    nav: env.nav,
  });

  const r1 = reminders.refresh();
  await firstListEntered.promise;
  const r2 = reminders.refresh();

  // Newer refresh resolves first with reminders enabled
  secondList.resolve([{ endpoint: 'https://push.example/device-sub' }]);
  await r2;
  assert.equal(reminders.view().enabled, true);
  assert.equal(reminders.view().pending, false);

  // Older refresh resolves later with empty list (disabled) -> must be ignored
  firstList.resolve([]);
  await r1;
  assert.equal(reminders.view().enabled, true);
  assert.equal(reminders.view().pending, false);

  // Also test older refresh rejecting after a newer synchronous refresh (sign-out)
  const thirdListEntered = deferred();
  const thirdList = deferred();
  env.setListHandler(() => {
    thirdListEntered.resolve();
    return thirdList.promise;
  });
  const r3 = reminders.refresh();
  await thirdListEntered.promise;
  env.setUser(null);
  await reminders.refresh();
  assert.match(reminders.view().message, /Sign in to receive reminders/);
  assert.equal(reminders.view().error, null);

  thirdList.reject(new Error('network error'));
  await r3;
  assert.match(reminders.view().message, /Sign in to receive reminders/);
  assert.equal(reminders.view().error, null);
});

test('Pending and error views transition cleanly across refresh, toggle enable/disable, and retry', async () => {
  const listGate = deferred();
  const env = createFakeEnvironment({ userId: 'user-1' });
  env.setListHandler(() => listGate.promise);

  const history = [];
  const reminders = createReviewNotifications({
    cloud: env.cloud,
    publicKey: VALID_VAPID_KEY,
    win: env.win,
    nav: env.nav,
    onChange: () => { history.push(reminders.view()); },
  });

  // 1. Refresh enters pending, then errors on network failure
  const p1 = reminders.refresh();
  assert.equal(reminders.view().pending, true);
  assert.equal(reminders.view().error, null);

  listGate.reject(new Error('offline'));
  await p1;
  assert.equal(reminders.view().pending, false);
  assert.equal(reminders.view().canEnable, false);
  assert.match(reminders.view().error, /Reminders could not connect/);

  // 2. Retry via refresh() clears error and resets to checking state while in flight, then loads enabled=false
  const retryGate = deferred();
  env.setListHandler(() => retryGate.promise);
  const retryPromise = reminders.refresh();
  assert.equal(reminders.view().pending, true);
  assert.equal(reminders.view().error, null);
  assert.equal(reminders.view().canEnable, false);
  assert.match(reminders.view().message, /Checking notification support/);
  retryGate.resolve([]);
  await retryPromise;
  assert.equal(reminders.view().pending, false);
  assert.equal(reminders.view().canEnable, true);
  assert.equal(reminders.view().enabled, false);
  assert.equal(reminders.view().error, null);
  env.setListHandler(null);

  // 3. Toggle to enable -> pending while in flight -> enabled=true
  const permGate = deferred();
  env.win.Notification.requestPermission = async () => permGate.promise;
  const enablePromise = reminders.toggle();
  assert.equal(reminders.view().pending, true);
  assert.equal(reminders.view().canEnable, true);
  assert.equal(reminders.view().enabled, false);

  permGate.resolve('granted');
  await enablePromise;
  assert.equal(reminders.view().pending, false);
  assert.equal(reminders.view().enabled, true);
  assert.equal(reminders.view().canEnable, true);
  assert.equal(reminders.view().error, null);

  // 4. Toggle to disable -> enabled=false
  await reminders.toggle();
  assert.equal(reminders.view().pending, false);
  assert.equal(reminders.view().enabled, false);
  assert.equal(reminders.view().canEnable, true);
  assert.equal(reminders.view().error, null);
});

