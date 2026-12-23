const NO_KEY_MESSAGE = 'Review reminders are coming soon. They are not enabled yet.';
const CHECKING_MESSAGE = 'Checking notification support…';
const CONNECT_ERROR_MESSAGE = 'Reminders could not connect. Your study progress is unchanged. Try opening Settings again.';

export function notificationSupport(win = globalThis.window, nav = globalThis.navigator) {
  if (!win?.isSecureContext || !nav || !('serviceWorker' in nav) || !('PushManager' in win) || !('Notification' in win)) {
    return 'This browser does not support push notifications. On iPhone, add Komorebi to your Home Screen and open it there.';
  }
  return '';
}

export function publicKeyBytes(key) {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64 + '='.repeat((4 - base64.length % 4) % 4)), (c) => c.charCodeAt(0));
}

export function createReviewNotifications({
  cloud,
  publicKey,
  win = globalThis.window,
  nav = globalThis.navigator,
  onChange = () => {},
} = {}) {
  let busy = false;
  let token = 0;
  let state = publicKey
    ? { message: CHECKING_MESSAGE, canEnable: false, enabled: false, pending: false, error: null }
    : { message: NO_KEY_MESSAGE, canEnable: false, enabled: false, pending: false, error: null };

  const currentUser = () => cloud.getSession()?.user?.id;
  const sameUser = (id) => {
    if (!id || currentUser() !== id) throw Error('Account changed. Open notification settings again.');
  };
  const registration = () => nav.serviceWorker.register('./sw.js', { scope: './' });

  function view() {
    return { ...state };
  }

  function setState(next) {
    state = {
      message: next.message ?? '',
      canEnable: Boolean(next.canEnable),
      enabled: Boolean(next.enabled),
      pending: Boolean(next.pending),
      error: next.error ?? null,
    };
    onChange();
  }

  async function activeRegistration() {
    const reg = await registration();
    if (reg.active) return reg;
    // ready resolves only once there is an active service worker for this page.
    return await nav.serviceWorker.ready;
  }

  async function loadStatus(myToken, { markPending = true } = {}) {
    const unsupported = notificationSupport(win, nav);
    if (unsupported) {
      setState({ message: unsupported, canEnable: false, enabled: false, pending: false, error: null });
      return view();
    }
    const id = currentUser();
    if (!id) {
      setState({ message: 'Sign in to receive reminders for your own reviews.', canEnable: false, enabled: false, pending: false, error: null });
      return view();
    }
    if (!publicKey) {
      setState({ message: NO_KEY_MESSAGE, canEnable: false, enabled: false, pending: false, error: null });
      return view();
    }
    if (win.Notification.permission === 'denied') {
      setState({ message: 'Notifications are blocked. Allow them in your browser’s site settings to enable reminders.', canEnable: false, enabled: false, pending: false, error: null });
      return view();
    }

    if (markPending) {
      setState({ ...state, pending: true, error: null });
    }

    try {
      const reg = await activeRegistration();
      if (myToken !== token) return view();
      const sub = await reg.pushManager.getSubscription();
      if (myToken !== token) return view();
      const records = await cloud.listPushSubscriptions();
      if (myToken !== token) return view();
      sameUser(id);
      const enabled = Boolean(sub && records.some((r) => r.endpoint === sub.endpoint));
      setState({
        enabled,
        canEnable: true,
        pending: false,
        error: null,
        message: enabled
          ? 'Reminders are on for this device. At most one alert per hour when reviews are due.'
          : 'Get a reminder when reviews are due, even when Komorebi is closed. At most once per hour.',
      });
    } catch {
      if (myToken !== token) return view();
      setState({
        enabled: false,
        canEnable: false,
        pending: false,
        error: CONNECT_ERROR_MESSAGE,
        message: CONNECT_ERROR_MESSAGE,
      });
    }
    return view();
  }

  async function refresh() {
    const myToken = ++token;
    return loadStatus(myToken, { markPending: true });
  }

  async function enable() {
    if (busy) throw Error('Please wait for the current notification change.');
    const id = currentUser();
    sameUser(id);
    if (!publicKey) throw Error('Review reminders are not ready yet.');
    busy = true;
    let created;
    try {
      // Called directly from the user's click, before another await (required on iOS).
      const permission = await win.Notification.requestPermission();
      sameUser(id);
      if (permission !== 'granted') throw Error('Notifications were not allowed. Your study progress is unchanged.');
      const reg = await activeRegistration();
      sameUser(id);
      let sub = await reg.pushManager.getSubscription();
      if (sub) {
        const own = await cloud.listPushSubscriptions();
        sameUser(id);
        if (own.some((r) => r.endpoint === sub.endpoint)) return;
        // A subscription from another account must not be re-used or transferred.
        if (!await sub.unsubscribe()) throw Error('Could not clear the previous notification subscription.');
        sub = null;
      }
      created = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKeyBytes(publicKey) });
      sameUser(id);
      await cloud.registerPushSubscription(created.toJSON());
      sameUser(id);
    } catch (e) {
      if (created) await created.unsubscribe().catch(() => {});
      throw e;
    } finally {
      busy = false;
    }
  }

  /**
   * Remove this device's reminder subscription. Never throws. Browser unsubscribe is attempted even
   * if the server row cannot be deleted: an unsubscribed endpoint is rejected by the push service,
   * and the sender prunes rows that return 404/410, so a later learner on this device gets no alerts.
   * Endpoints are only ever removed for the signed-in account (server RPC checks auth.uid()).
   */
  async function cleanup() {
    const result = { ok: true, serverRemoved: false, browserUnsubscribed: false, hadSubscription: false, message: '' };
    if (typeof nav?.serviceWorker?.getRegistration !== 'function') return result; // no service worker API: nothing can be subscribed here
    let sub;
    try {
      const reg = await nav.serviceWorker.getRegistration('./');
      sub = await reg?.pushManager?.getSubscription();
    } catch {
      result.ok = false;
      result.message = 'Could not check this browser’s reminder settings. If reminders were on, turn off notifications for this site in your browser settings.';
      return result;
    }
    if (!sub) return result;
    result.hadSubscription = true;
    const id = currentUser();
    let serverError = !id;
    let browserError = false;
    if (id) {
      try {
        await cloud.removePushSubscription(sub.endpoint);
        result.serverRemoved = true;
      } catch {
        serverError = true;
      }
    }
    try {
      result.browserUnsubscribed = Boolean(await sub.unsubscribe());
      if (!result.browserUnsubscribed) browserError = true;
    } catch {
      browserError = true;
    }
    if (browserError) {
      result.ok = false;
      result.message = 'Reminders could not be turned off in this browser. Turn off notifications for this site in your browser settings.';
    } else if (serverError) {
      result.ok = false;
      result.message = 'This device will not receive reminders. The server record could not be removed now; it is cleared automatically on the next reminder run.';
    }
    return result;
  }

  async function disable() {
    sameUser(currentUser());
    const result = await cleanup();
    if (!result.ok) throw Error(result.message);
  }

  async function toggle() {
    if (state.pending || !state.canEnable) return view();
    const shouldDisable = Boolean(state.enabled);
    const myToken = ++token;
    setState({ ...state, pending: true, error: null });
    try {
      if (shouldDisable) {
        await disable();
      } else {
        await enable();
      }
    } catch (error) {
      if (myToken !== token) return view();
      const msg = error?.message || 'Reminders could not be updated. Your study progress is unchanged.';
      setState({
        enabled: false,
        canEnable: false,
        pending: false,
        error: msg,
        message: msg,
      });
      return view();
    }
    if (myToken !== token) return view();
    return loadStatus(myToken, { markPending: false });
  }

  /** Sign-out path: cleanup failures are reported, never block signing out. */
  async function cleanupForSignOut() {
    if (!publicKey) return { ok: true };
    try {
      return await cleanup();
    } catch {
      return {
        ok: false,
        message: 'Reminder cleanup did not finish. Turn off notifications for this site in your browser settings if needed.',
      };
    }
  }

  return { view, refresh, toggle, cleanupForSignOut };
}
