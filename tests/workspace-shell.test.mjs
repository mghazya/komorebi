import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VIEWS,
  viewFromHash,
  createWorkspaceShell,
  createRenderScheduler,
  quizViewport,
  installQuizViewport,
} from '../workspace-shell.mjs';
import { projectWorkspace } from '../workspace-projection.mjs';
import { createCurriculum } from '../curriculum.mjs';
import { createStudySession } from '../study-session.mjs';
import { createContextPractice } from '../context.mjs';
import { AUTH_STORAGE_KEY } from '../cloud.mjs';
import { createProfileStore, GUEST_STORAGE_KEY, parseBackupDocument } from '../profile.mjs';
import { createReviewNotifications } from '../notifications.mjs';
import { newProfile } from '../engine.mjs';

function createFakeBrowser({ hash = '', pathname = '/', search = '' } = {}) {
  const listeners = new Map();
  const historyCalls = [];

  const location = {
    pathname,
    search,
    hash,
    get href() {
      return `https://komorebi.test${this.pathname}${this.search}${this.hash}`;
    },
  };

  const history = {
    state: null,
    pushState(data, _title, url) {
      this.state = data;
      historyCalls.push({ method: 'pushState', data, url });
    },
    replaceState(data, _title, url) {
      this.state = data;
      historyCalls.push({ method: 'replaceState', data, url });
    },
  };

  const win = {
    location,
    history,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
  };

  return {
    win,
    history,
    location,
    historyCalls,
  };
}

function createFakePorts({ onEvent } = {}) {
  const toasts = [];
  const confirms = [];
  const focuses = [];
  const retryPrompts = [];
  let retryDismissals = 0;
  const modals = [];
  const closedModals = [];
  const downloads = [];
  let scrollTops = 0;
  let modalCloses = 0;
  let reloads = 0;
  let confirmResult = true;
  let nowMs = 1_000_000;
  let nextTimerId = 1;
  const timers = new Map();

  const record = (name, value) => onEvent?.(name, value);

  const ports = {
    toast(text) {
      toasts.push(text);
      record('toast', text);
    },
    confirm(text) {
      confirms.push(text);
      record('confirm', text);
      return typeof confirmResult === 'function' ? confirmResult(text) : confirmResult;
    },
    focus(selector) {
      focuses.push(selector);
      record('focus', selector);
    },
    showRetry(message) {
      retryPrompts.push(message);
      record('showRetry', message);
    },
    dismissRetry() {
      retryDismissals++;
      record('dismissRetry');
    },
    scrollTop() {
      scrollTops++;
      record('scrollTop');
    },
    openModal(name, payload) {
      modals.push({ name, payload });
      record('openModal', { name, payload });
    },
    closeModal(name) {
      modalCloses++;
      closedModals.push(name ?? null);
      record('closeModal', name ?? null);
    },
    download(filename, text) {
      downloads.push({ filename, text });
      record('download', { filename, text });
    },
    reloadPage() {
      reloads++;
      record('reloadPage');
    },
    clock: {
      now: () => nowMs,
      setTimeout(fn, ms) {
        const id = nextTimerId++;
        timers.set(id, { fn, due: nowMs + ms });
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
  };

  return {
    ports,
    toasts,
    confirms,
    focuses,
    retryPrompts,
    modals,
    closedModals,
    downloads,
    get retryDismissals() { return retryDismissals; },
    get scrollTops() { return scrollTops; },
    get modalCloses() { return modalCloses; },
    get reloads() { return reloads; },
    get pendingTimerCount() { return timers.size; },
    setConfirm(val) { confirmResult = val; },
    advanceTime(ms) {
      nowMs += ms;
      for (const [id, entry] of [...timers.entries()]) {
        if (entry.due <= nowMs) {
          timers.delete(id);
          entry.fn();
        }
      }
    },
  };
}

function createFakeProfileStore(initial = {}) {
  let current = {
    busy: false,
    busyMessage: null,
    capabilities: { canSave: true, saveBlockedNotice: null },
    ...initial,
  };
  return {
    setView(next) {
      current = {
        ...current,
        ...next,
        capabilities: {
          ...current.capabilities,
          ...(next.capabilities || {}),
        },
      };
    },
    view() { return current; },
  };
}

function createFakeSession(initial = { active: false }) {
  let current = { ...initial };
  const calls = [];
  return {
    calls,
    setView(next) { current = { ...next }; },
    view() { return current; },
    start(opts) {
      calls.push({ method: 'start', opts });
      current = { active: true, mode: opts.mode || 'lesson', phase: 'quiz' };
      return { ok: true };
    },
    open(packId) {
      calls.push({ method: 'open', packId });
      current = { active: true, packId, phase: 'question' };
      return Promise.resolve({ ok: true });
    },
    leave(opts) {
      calls.push({ method: 'leave', opts });
      current = { active: false };
    },
    checkpoint() {
      calls.push({ method: 'checkpoint' });
    },
  };
}

test('VIEWS and viewFromHash parse valid workspace hashes and return null for unknown or empty hashes', () => {
  assert.deepEqual(VIEWS, ['dashboard', 'library', 'guide', 'settings']);
  assert.equal(viewFromHash('#dashboard'), 'dashboard');
  assert.equal(viewFromHash('#library'), 'library');
  assert.equal(viewFromHash('#/guide'), 'guide');
  assert.equal(viewFromHash('settings'), 'settings');
  assert.equal(viewFromHash(''), null);
  assert.equal(viewFromHash('#access_token=abc'), null);
  assert.equal(viewFromHash('#unknown'), null);
});

test('Navigation initializes from hash, updates history, resets Library state, normalizes Dashboard filter, and clamps Library pages', () => {
  const browser = createFakeBrowser({ hash: '#library' });
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();
  let renders = 0;

  const shell = createWorkspaceShell({
    win: browser.win,
    studySession,
    contextPractice,
    onRender: () => { renders++; },
  });

  shell.init();
  assert.equal(shell.state().view, 'library');
  assert.deepEqual(browser.historyCalls.at(-1), {
    method: 'replaceState',
    data: { view: 'library' },
    url: '/#library',
  });

  shell.setFilter('all');
  shell.setSearch('mountain');
  shell.setLibraryPage(3);
  assert.equal(shell.state().filter, 'all');
  assert.equal(shell.state().search, 'mountain');
  assert.equal(shell.state().libraryPage, 3);

  // Clamping when filtered list shrinks
  const clamped = shell.clampLibraryPage(50); // pageSize 48 => 2 pages (0, 1)
  assert.deepEqual(clamped, { page: 1, pages: 2 });
  assert.equal(shell.state().libraryPage, 1);

  // Navigating from Library to Dashboard resets search & libraryPage and normalizes filter 'all' -> 'radical'
  assert.equal(shell.go('dashboard'), true);
  assert.equal(shell.state().view, 'dashboard');
  assert.equal(shell.state().search, '');
  assert.equal(shell.state().libraryPage, 0);
  assert.equal(shell.state().filter, 'radical');
  assert.equal(renders, 4);
  assert.deepEqual(browser.historyCalls.at(-1), {
    method: 'pushState',
    data: { view: 'dashboard' },
    url: '/',
  });
});

test('Session mutual exclusion tears down the other session, manages session history, and blocks while busy', async () => {
  const browser = createFakeBrowser();
  const profileStore = createFakeProfileStore();
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();
  const fakePorts = createFakePorts();
  let renders = 0;

  const shell = createWorkspaceShell({
    win: browser.win,
    profileStore,
    studySession,
    contextPractice,
    ports: fakePorts.ports,
    onRender: () => { renders++; },
  });

  // Start Study Session -> tears down contextPractice and pushes session history
  const s1 = shell.startStudySession({ mode: 'lesson' });
  assert.equal(s1.ok, true);
  assert.equal(contextPractice.calls.at(-1)?.method, 'leave');
  assert.deepEqual(browser.historyCalls.at(-1), {
    method: 'pushState',
    data: { view: 'dashboard', session: true },
    url: '/',
  });
  assert.equal(renders, 1);

  // Start Practice in Context while Study Session is active -> tears down studySession and replaces session history
  const c1 = await shell.startContextPractice('pack-1');
  assert.equal(c1.ok, true);
  assert.equal(studySession.calls.at(-1)?.method, 'leave');
  assert.deepEqual(browser.historyCalls.at(-1), {
    method: 'replaceState',
    data: { view: 'dashboard', session: true },
    url: '/',
  });
  assert.equal(renders, 2);

  // Starting a Study Session or Practice in Context while busy is blocked silently
  profileStore.setView({
    busy: true,
    busyMessage: 'Syncing…',
    capabilities: { canSave: false, saveBlockedNotice: 'Resolve cloud sync first so your progress can be saved safely.' },
  });
  const blockedStudy = shell.startStudySession({ mode: 'review' });
  assert.equal(blockedStudy.ok, false);
  assert.equal(blockedStudy.blocked, true);

  const blockedContext = await shell.startContextPractice('pack-2');
  assert.equal(blockedContext.ok, false);
  assert.equal(blockedContext.blocked, true);
  assert.deepEqual(fakePorts.toasts, []);

  // Leaving while busy is also blocked (go and popstate)
  assert.equal(shell.go('library'), false);
  assert.equal(shell.state().view, 'dashboard');

  const historyBeforePop = browser.historyCalls.length;
  assert.equal(shell.handlePopState({ state: { view: 'library' } }), false);
  assert.equal(shell.state().view, 'dashboard');
  assert.equal(browser.historyCalls.length, historyBeforePop + 1);
  assert.deepEqual(browser.historyCalls.at(-1), {
    method: 'pushState',
    data: { view: 'dashboard', session: true },
    url: '/',
  });
});

test('Failed session start after tearing down a prior session clears session state, resets history, and re-renders', async () => {
  const browser = createFakeBrowser();
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();
  const fakePorts = createFakePorts();
  let renders = 0;

  const shell = createWorkspaceShell({
    win: browser.win,
    studySession,
    contextPractice,
    ports: fakePorts.ports,
    onRender: () => { renders++; },
  });

  // Active Review -> confirmed Placement start fails -> Review is torn down and UI re-renders
  assert.equal(shell.startStudySession({ mode: 'review' }).ok, true);
  studySession.start = () => ({ ok: false, notice: 'No eligible placement subjects.' });
  const rendersBeforePlacement = renders;
  const placementOutcome = shell.startStudySession({ mode: 'placement' });
  assert.equal(placementOutcome.ok, false);
  assert.equal(studySession.view().active, false);
  assert.equal(renders, rendersBeforePlacement + 1);
  assert.deepEqual(browser.historyCalls.at(-1), {
    method: 'replaceState',
    data: { view: 'dashboard' },
    url: '/',
  });
  assert.match(fakePorts.toasts.at(-1), /No eligible placement subjects/);

  // Active Study Session -> Practice in Context open fails -> Study Session is torn down and UI re-renders
  studySession.setView({ active: true, mode: 'lesson', phase: 'quiz' });
  browser.history.state = { view: 'dashboard', session: true };
  contextPractice.open = () => Promise.resolve({ ok: false, notice: 'Pack unavailable.' });
  const rendersBeforeContext = renders;
  const ctxOutcome = await shell.startContextPractice('pack-missing');
  assert.equal(ctxOutcome.ok, false);
  assert.equal(studySession.view().active, false);
  assert.equal(renders, rendersBeforeContext + 1);
  assert.deepEqual(browser.historyCalls.at(-1), {
    method: 'replaceState',
    data: { view: 'dashboard' },
    url: '/',
  });
  assert.match(fakePorts.toasts.at(-1), /Pack unavailable/);
});

test('Unified leave-guard checkpoints active Review and applies Review confirm/toast across Leave, popstate, and Placement', () => {
  const browser = createFakeBrowser();
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();
  const fakePorts = createFakePorts();

  const shell = createWorkspaceShell({
    win: browser.win,
    studySession,
    contextPractice,
    ports: fakePorts.ports,
  });

  // 1. Active Review + explicit Leave (cancel then confirm)
  studySession.setView({ active: true, mode: 'review', phase: 'quiz' });
  fakePorts.setConfirm(false);
  assert.equal(shell.leaveSession(), false);
  assert.equal(studySession.calls.filter((c) => c.method === 'checkpoint').length, 1);
  assert.match(fakePorts.confirms.at(-1), /Leave this review session\?/);
  assert.equal(fakePorts.toasts.length, 0);

  fakePorts.setConfirm(true);
  assert.equal(shell.go('library'), true);
  assert.equal(studySession.calls.filter((c) => c.method === 'checkpoint').length, 2);
  assert.match(fakePorts.toasts.at(-1), /Review session saved/);

  // 2. Active Review + popstate (cancel restores history, confirm navigates and closes modal)
  studySession.setView({ active: true, mode: 'review', phase: 'quiz' });
  fakePorts.setConfirm(false);
  assert.equal(shell.handlePopState({ state: { view: 'dashboard' } }), false);
  assert.equal(studySession.calls.filter((c) => c.method === 'checkpoint').length, 3);
  assert.match(fakePorts.confirms.at(-1), /Leave this review session\?/);
  assert.deepEqual(browser.historyCalls.at(-1), {
    method: 'pushState',
    data: { view: 'library', session: true },
    url: '/#library',
  });
  assert.equal(shell.state().view, 'library');

  fakePorts.setConfirm(true);
  assert.equal(shell.handlePopState({ state: { view: 'guide' } }), true);
  assert.equal(studySession.calls.filter((c) => c.method === 'checkpoint').length, 4);
  assert.equal(shell.state().view, 'guide');
  assert.equal(fakePorts.modalCloses, 1);

  // 3. Active Review + Placement launch uses the same unified leave-guard
  studySession.setView({ active: true, mode: 'review', phase: 'quiz' });
  fakePorts.setConfirm(false);
  const cancelledPlacement = shell.startStudySession({ mode: 'placement' });
  assert.equal(cancelledPlacement.ok, false);
  assert.equal(cancelledPlacement.cancelled, true);
  assert.equal(studySession.calls.filter((c) => c.method === 'checkpoint').length, 5);
  assert.match(fakePorts.confirms.at(-1), /Leave this review session\?/);

  fakePorts.setConfirm(true);
  const startedPlacement = shell.startStudySession({ mode: 'placement' });
  assert.equal(startedPlacement.ok, true);
  assert.equal(studySession.calls.filter((c) => c.method === 'checkpoint').length, 6);

  // 4. Completed sessions (phase === 'done') leave without prompting
  const confirmsBeforeDone = fakePorts.confirms.length;
  studySession.setView({ active: true, mode: 'review', phase: 'done' });
  assert.equal(shell.go('settings'), true);
  assert.equal(fakePorts.confirms.length, confirmsBeforeDone);

  contextPractice.setView({ active: true, packId: 'pack-1', phase: 'done' });
  assert.equal(shell.go('dashboard'), true);
  assert.equal(fakePorts.confirms.length, confirmsBeforeDone);
});

test('Unified beforeunload checkpoints active Review, prevents unload only for unfinished sessions, and install/dispose cleans up listeners', () => {
  const browser = createFakeBrowser();
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();

  const shell = createWorkspaceShell({
    win: browser.win,
    studySession,
    contextPractice,
  });

  const dispose = shell.install();
  assert.equal(browser.win.listenerCount('popstate'), 1);
  assert.equal(browser.win.listenerCount('beforeunload'), 1);

  const makeUnloadEvent = () => {
    const evt = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true; } };
    return evt;
  };

  // Idle -> no-op
  const idleEvent = makeUnloadEvent();
  browser.win.dispatch('beforeunload', idleEvent);
  assert.equal(idleEvent.prevented, false);
  assert.equal(idleEvent.returnValue, undefined);
  assert.equal(studySession.calls.length, 0);

  // Active unfinished Review -> checkpoints + prevents unload
  studySession.setView({ active: true, mode: 'review', phase: 'quiz' });
  const reviewEvent = makeUnloadEvent();
  browser.win.dispatch('beforeunload', reviewEvent);
  assert.equal(studySession.calls.filter((c) => c.method === 'checkpoint').length, 1);
  assert.equal(reviewEvent.prevented, true);
  assert.equal(reviewEvent.returnValue, '');

  // Finished Review (phase === 'done') -> no checkpoint, no preventDefault
  studySession.setView({ active: true, mode: 'review', phase: 'done' });
  const doneEvent = makeUnloadEvent();
  browser.win.dispatch('beforeunload', doneEvent);
  assert.equal(studySession.calls.filter((c) => c.method === 'checkpoint').length, 1);
  assert.equal(doneEvent.prevented, false);

  // Unfinished Practice in Context -> prevents unload
  studySession.setView({ active: false });
  contextPractice.setView({ active: true, packId: 'pack-1', phase: 'question' });
  const ctxEvent = makeUnloadEvent();
  browser.win.dispatch('beforeunload', ctxEvent);
  assert.equal(ctxEvent.prevented, true);
  assert.equal(ctxEvent.returnValue, '');

  // Dispose removes both listeners
  dispose();
  assert.equal(browser.win.listenerCount('popstate'), 0);
  assert.equal(browser.win.listenerCount('beforeunload'), 0);
});

test('quizViewport clamps height >= 160 and top >= 0, and installQuizViewport registers and disposes listeners', () => {
  assert.deepEqual(quizViewport({ height: 420, offsetTop: 24 }, 800), { height: 420, top: 24 });
  assert.deepEqual(quizViewport({ height: 80, offsetTop: -12 }, 800), { height: 160, top: 0 });
  assert.deepEqual(quizViewport(null, 640), { height: 640, top: 0 });
  assert.deepEqual(quizViewport(undefined, 100), { height: 160, top: 0 });

  const makeTarget = () => {
    const map = new Map();
    return {
      addEventListener(type, fn) {
        if (!map.has(type)) map.set(type, new Set());
        map.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        map.get(type)?.delete(fn);
      },
      dispatch(type) {
        for (const fn of map.get(type) || []) fn();
      },
      count(type) {
        return map.get(type)?.size || 0;
      },
    };
  };

  const visualViewport = { ...makeTarget(), height: 390, offsetTop: 15 };
  const props = new Map();
  let nextFrameId = 1;
  let cancelledId = null;
  let queuedFrame = null;

  const win = {
    ...makeTarget(),
    innerHeight: 800,
    visualViewport,
    requestAnimationFrame(cb) {
      queuedFrame = cb;
      return nextFrameId++;
    },
    cancelAnimationFrame(id) {
      cancelledId = id;
    },
  };
  const doc = {
    ...makeTarget(),
    documentElement: {
      style: {
        setProperty(name, value) { props.set(name, value); },
      },
    },
  };

  const controller = installQuizViewport(win, doc);
  assert.equal(typeof controller.update, 'function');
  assert.equal(typeof controller.dispose, 'function');
  assert.equal(props.get('--quiz-viewport-height'), '390px');
  assert.equal(props.get('--quiz-viewport-top'), '15px');
  assert.equal(visualViewport.count('resize'), 1);
  assert.equal(visualViewport.count('scroll'), 1);
  assert.equal(win.count('resize'), 1);
  assert.equal(doc.count('focusin'), 1);
  assert.equal(doc.count('focusout'), 1);

  visualViewport.height = 310;
  visualViewport.offsetTop = 20;
  visualViewport.dispatch('resize');
  assert.equal(props.get('--quiz-viewport-height'), '310px');
  assert.equal(props.get('--quiz-viewport-top'), '20px');

  controller.dispose();
  assert.ok(cancelledId !== null);
  assert.equal(visualViewport.count('resize'), 0);
  assert.equal(visualViewport.count('scroll'), 0);
  assert.equal(win.count('resize'), 0);
  assert.equal(doc.count('focusin'), 0);
  assert.equal(doc.count('focusout'), 0);
  assert.equal(typeof queuedFrame, 'function');
});

test('createRenderScheduler coalesces multiple notifications per microtask and runs afterRender callbacks in order', async () => {
  const events = [];
  const scheduler = createRenderScheduler(() => {
    events.push('render');
  });

  // Multiple schedule() calls in one tick produce exactly one render
  scheduler.schedule();
  scheduler.schedule();
  scheduler.schedule();
  scheduler.afterRender(() => events.push('after-1'));
  scheduler.afterRender(() => events.push('after-2'));

  assert.deepEqual(events, [], 'render must not run synchronously');
  await Promise.resolve();
  assert.deepEqual(events, ['render', 'after-1', 'after-2']);

  // afterRender when no render is pending runs immediately
  scheduler.afterRender(() => events.push('immediate'));
  assert.deepEqual(events, ['render', 'after-1', 'after-2', 'immediate']);

  // Scheduling again in a later tick renders once more
  scheduler.schedule();
  scheduler.schedule();
  scheduler.afterRender(() => events.push('after-3'));
  await Promise.resolve();
  assert.deepEqual(events, ['render', 'after-1', 'after-2', 'immediate', 'render', 'after-3']);

  // Scheduling from inside an afterRender callback triggers a subsequent coalesced render
  scheduler.schedule();
  scheduler.afterRender(() => {
    events.push('reschedule');
    scheduler.schedule();
  });
  await Promise.resolve();
  assert.deepEqual(events, ['render', 'after-1', 'after-2', 'immediate', 'render', 'after-3', 'render', 'reschedule']);
  await Promise.resolve();
  assert.deepEqual(events, ['render', 'after-1', 'after-2', 'immediate', 'render', 'after-3', 'render', 'reschedule', 'render']);
});

test('busy() aggregates Profile Store and active sessions only, with message precedence', async () => {
  const profileStore = createFakeProfileStore();
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();

  const shell = createWorkspaceShell({
    profileStore,
    studySession,
    contextPractice,
  });

  // Idle -> null
  assert.equal(shell.busy(), null);

  // Active Study Session busy -> default message
  studySession.setView({ active: true, mode: 'review', phase: 'saving', busy: true });
  assert.deepEqual(shell.busy(), { message: 'Saving your progress…' });

  // Inactive Study Session reporting busy does not make the workspace busy
  studySession.setView({ active: false, busy: true });
  assert.equal(shell.busy(), null);
  studySession.setView({ active: false, busy: false });

  // Inactive Practice in Context reporting busy (e.g. loading Grammar Pack from dashboard)
  // -> busy() is null and other commands dispatch normally
  contextPractice.setView({ active: false, busy: true, busyMessage: 'Opening practice pack…' });
  assert.equal(shell.busy(), null);
  const dispatched = await shell.dispatch('set-filter', { filter: 'kanji' });
  assert.deepEqual(dispatched, { handled: true });
  assert.equal(shell.state().filter, 'kanji');

  // Profile Store busy without message ignores inactive Practice in Context's busyMessage
  profileStore.setView({ busy: true, busyMessage: null });
  assert.deepEqual(shell.busy(), { message: 'Saving your progress…' });
  profileStore.setView({ busy: false, busyMessage: null });

  // Active Practice in Context busy with message -> returns its message
  contextPractice.setView({ active: true, phase: 'quiz', busy: true, busyMessage: 'Opening practice pack…' });
  assert.deepEqual(shell.busy(), { message: 'Opening practice pack…' });

  // Active Practice in Context busy without message (e.g. saving completion) -> falls back to default
  contextPractice.setView({ active: true, phase: 'saving', busy: true, busyMessage: null });
  assert.deepEqual(shell.busy(), { message: 'Saving your progress…' });

  // Profile Store busyMessage takes precedence over active Practice in Context busyMessage
  contextPractice.setView({ active: true, phase: 'quiz', busy: true, busyMessage: 'Opening practice pack…' });
  profileStore.setView({ busy: true, busyMessage: 'Signing in…' });
  assert.deepEqual(shell.busy(), { message: 'Signing in…' });

  // Profile Store busy without message falls through to active Practice in Context busyMessage
  profileStore.setView({ busy: true, busyMessage: null });
  assert.deepEqual(shell.busy(), { message: 'Opening practice pack…' });

  // Profile Store busy without message and Practice in Context not busy -> default message
  contextPractice.setView({ active: false, busy: false, busyMessage: null });
  assert.deepEqual(shell.busy(), { message: 'Saving your progress…' });

  // Clearing Profile Store busy returns null
  profileStore.setView({ busy: false, busyMessage: null });
  assert.equal(shell.busy(), null);
});

test('Starting a Study Session or Practice in Context is refused with store notice when cloud sync is unresolved', async () => {
  const browser = createFakeBrowser();
  const blockedNotice = 'Resolve cloud sync first so your progress can be saved safely.';
  const profileStore = createFakeProfileStore({
    busy: false,
    capabilities: { canSave: false, saveBlockedNotice: blockedNotice },
  });
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();
  const fakePorts = createFakePorts();
  let renders = 0;

  const shell = createWorkspaceShell({
    win: browser.win,
    profileStore,
    studySession,
    contextPractice,
    ports: fakePorts.ports,
    onRender: () => { renders++; },
  });

  const studyOut = shell.startStudySession({ mode: 'lesson' });
  assert.equal(studyOut.ok, false);
  assert.equal(studyOut.blocked, true);
  assert.equal(studySession.calls.length, 0);
  assert.equal(renders, 0);
  assert.deepEqual(fakePorts.toasts, [blockedNotice]);

  const contextOut = await shell.startContextPractice('pack-1');
  assert.equal(contextOut.ok, false);
  assert.equal(contextOut.blocked, true);
  assert.equal(contextPractice.calls.length, 0);
  assert.equal(renders, 0);
  assert.deepEqual(fakePorts.toasts, [blockedNotice, blockedNotice]);

  // Once cloud sync is resolved, both sessions can start
  profileStore.setView({
    capabilities: { canSave: true, saveBlockedNotice: null },
  });
  assert.equal(shell.startStudySession({ mode: 'lesson' }).ok, true);
  assert.equal((await shell.startContextPractice('pack-1')).ok, true);
});

test('Workspace Shell refreshes Review Reminder when entering Settings via init, go, or popstate', () => {
  // 1. init() on #settings triggers refresh once
  let refreshes = 0;
  const reviewReminder = { refresh() { refreshes++; } };
  const browserSettings = createFakeBrowser({ hash: '#settings' });
  const shellSettings = createWorkspaceShell({
    win: browserSettings.win,
    reviewReminder,
  });
  shellSettings.init();
  assert.equal(refreshes, 1);

  // 2. init() on #dashboard does not refresh; go('settings') does; repeated go('settings') does not
  refreshes = 0;
  const browser = createFakeBrowser({ hash: '#dashboard' });
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();
  const shell = createWorkspaceShell({
    win: browser.win,
    studySession,
    contextPractice,
    reviewReminder,
  });
  shell.init();
  assert.equal(refreshes, 0);

  shell.go('library');
  assert.equal(refreshes, 0);

  shell.go('settings');
  assert.equal(refreshes, 1);

  shell.go('settings');
  assert.equal(refreshes, 1);

  // 3. popstate to settings refreshes; popstate to dashboard does not
  shell.go('dashboard');
  assert.equal(refreshes, 1);

  shell.handlePopState({ state: { view: 'settings' } });
  assert.equal(refreshes, 2);

  shell.handlePopState({ state: { view: 'dashboard' } });
  assert.equal(refreshes, 2);
});

test('dispatch returns {handled:false} for unknown commands and {handled:true, busy:true} while busy', async () => {
  const browser = createFakeBrowser();
  const profileStore = createFakeProfileStore();
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();
  const fakePorts = createFakePorts();
  let renders = 0;

  const shell = createWorkspaceShell({
    win: browser.win,
    profileStore,
    studySession,
    contextPractice,
    ports: fakePorts.ports,
    onRender: () => { renders++; },
  });

  assert.deepEqual(await shell.dispatch('not-a-real-command'), { handled: false });
  assert.equal(renders, 0);

  // While busy, known commands are silently rejected with { handled: true, busy: true }
  profileStore.setView({ busy: true, busyMessage: 'Syncing…' });
  assert.deepEqual(await shell.dispatch('nav', { nav: 'library' }), { handled: true, busy: true });
  assert.deepEqual(await shell.dispatch('lessons'), { handled: true, busy: true });
  assert.deepEqual(await shell.dispatch('not-a-real-command'), { handled: false });
  assert.equal(shell.state().view, 'dashboard');
  assert.equal(studySession.calls.length, 0);
  assert.equal(renders, 0);
  assert.deepEqual(fakePorts.toasts, []);
  assert.equal(fakePorts.scrollTops, 0);

  // search is exempt from busy rejection so typed text is preserved while the busy cover shows
  assert.deepEqual(await shell.dispatch('search', { value: 'mountain' }), { handled: true });
  assert.equal(shell.state().search, 'mountain');
  assert.equal(renders, 1);

  // Once idle, nav handles the command
  profileStore.setView({ busy: false, busyMessage: null });
  assert.deepEqual(await shell.dispatch('nav', { nav: 'library' }), { handled: true });
  assert.equal(shell.state().view, 'library');
  assert.equal(fakePorts.scrollTops, 1);
});

test('dispatch handles Study Library controls: set-filter, search, library-page, library-level', async () => {
  const browser = createFakeBrowser({ hash: '#library' });
  const fakePorts = createFakePorts();
  let renders = 0;

  const shell = createWorkspaceShell({
    win: browser.win,
    ports: fakePorts.ports,
    onRender: () => { renders++; },
  });
  shell.init();

  assert.deepEqual(await shell.dispatch('set-filter', { filter: 'kanji' }), { handled: true });
  assert.equal(shell.state().filter, 'kanji');
  assert.equal(shell.state().libraryPage, 0);

  assert.deepEqual(await shell.dispatch('search', { value: 'sun' }), { handled: true });
  assert.equal(shell.state().search, 'sun');
  assert.equal(fakePorts.focuses.at(-1), '#search');

  assert.deepEqual(await shell.dispatch('library-page', { page: 'next' }), { handled: true });
  assert.equal(shell.state().libraryPage, 1);
  assert.equal(fakePorts.focuses.at(-1), '[data-page="next"]');

  assert.deepEqual(await shell.dispatch('library-page', { page: 'prev' }), { handled: true });
  assert.equal(shell.state().libraryPage, 0);
  assert.equal(fakePorts.focuses.at(-1), '[data-page="prev"]');

  assert.deepEqual(await shell.dispatch('library-level', { value: '2' }), { handled: true });
  assert.equal(shell.state().libraryLevel, 2);
  assert.equal(shell.state().libraryPage, 0);
  assert.equal(fakePorts.focuses.at(-1), '#library-level');

  assert.deepEqual(await shell.dispatch('library-level', { value: 'all' }), { handled: true });
  assert.equal(shell.state().libraryLevel, 'all');
  assert.equal(fakePorts.focuses.at(-1), '#library-level');
  assert.equal(renders, 6);

  // Invalid library-level payloads (empty string, null, 0) are ignored
  assert.deepEqual(await shell.dispatch('library-level', { value: '' }), { handled: true });
  assert.deepEqual(await shell.dispatch('library-level', { value: null }), { handled: true });
  assert.deepEqual(await shell.dispatch('library-level', { value: 0 }), { handled: true });
  assert.equal(shell.state().libraryLevel, 'all');
  assert.equal(renders, 6);
});

test('dispatch handles session start and exit commands: lessons, reviews, resume-reviews, placement, practice, context-practice, finish, exit-session', async () => {
  const browser = createFakeBrowser();
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'k1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'] },
    { id: 'k2', type: 'kanji', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
  ];
  const curriculum = createCurriculum({ subjects, availableLevels: [1, 2], loadedLevels: [1, 2] });
  const profileStore = createFakeProfileStore({
    profile: { progress: {} },
  });
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();
  const fakePorts = createFakePorts();

  const shell = createWorkspaceShell({
    win: browser.win,
    profileStore,
    studySession,
    contextPractice,
    getCurriculum: () => curriculum,
    ports: fakePorts.ports,
  });

  // lessons
  assert.deepEqual(await shell.dispatch('lessons'), { handled: true });
  assert.deepEqual(studySession.calls.at(-1), { method: 'start', opts: { mode: 'lesson' } });

  // exit-session returns to dashboard
  studySession.setView({ active: true, mode: 'lesson', phase: 'done' });
  assert.deepEqual(await shell.dispatch('exit-session'), { handled: true });
  assert.equal(studySession.view().active, false);
  assert.equal(shell.state().view, 'dashboard');

  // reviews and resume-reviews both start review mode
  assert.deepEqual(await shell.dispatch('reviews'), { handled: true });
  assert.deepEqual(studySession.calls.at(-1), { method: 'start', opts: { mode: 'review' } });

  assert.deepEqual(await shell.dispatch('resume-reviews'), { handled: true });
  assert.deepEqual(studySession.calls.at(-1), { method: 'start', opts: { mode: 'review' } });

  // finish returns to dashboard
  studySession.setView({ active: true, mode: 'review', phase: 'done' });
  assert.deepEqual(await shell.dispatch('finish'), { handled: true });
  assert.equal(studySession.view().active, false);
  assert.equal(shell.state().view, 'dashboard');

  // placement
  assert.deepEqual(await shell.dispatch('placement'), { handled: true });
  assert.deepEqual(studySession.calls.at(-1), { method: 'start', opts: { mode: 'placement' } });

  // practice uses current library level (defaulting to learnerLevel), filter, search, and limit 10
  studySession.setView({ active: false });
  await shell.dispatch('set-filter', { filter: 'kanji' });
  await shell.dispatch('search', { value: 'One' });
  assert.deepEqual(await shell.dispatch('practice'), { handled: true });
  assert.deepEqual(studySession.calls.at(-1), {
    method: 'start',
    opts: {
      mode: 'practice',
      subjects: subjects.filter((s) => s.level === 1),
      filter: 'kanji',
      query: 'One',
      limit: 10,
    },
  });

  // practice with libraryLevel === 'all' passes all curriculum subjects
  studySession.setView({ active: false });
  await shell.dispatch('library-level', { value: 'all' });
  assert.deepEqual(await shell.dispatch('practice'), { handled: true });
  assert.equal(studySession.calls.at(-1).opts.subjects.length, 3);

  // context-practice reads pack id from payload (dataset shape { pack })
  studySession.setView({ active: false });
  assert.deepEqual(await shell.dispatch('context-practice', { pack: 'pack-3' }), { handled: true });
  assert.deepEqual(contextPractice.calls.at(-1), { method: 'open', packId: 'pack-3' });
});

test('focus and scrollTop port requests during dispatch run after the coalesced render', async () => {
  const browser = createFakeBrowser();
  const studySession = createFakeSession();
  const contextPractice = createFakeSession();
  const events = [];
  const fakePorts = createFakePorts({
    onEvent(name, value) {
      events.push(value === undefined ? name : `${name}:${value}`);
    },
  });
  const scheduler = createRenderScheduler(() => {
    events.push('render');
  });

  const shell = createWorkspaceShell({
    win: browser.win,
    studySession,
    contextPractice,
    ports: fakePorts.ports,
    onRender: scheduler.schedule,
    afterRender: scheduler.afterRender,
  });

  // Navigation schedules render first, then scrollTop runs after render
  await shell.dispatch('nav', { nav: 'library' });
  assert.deepEqual(events, ['render', 'scrollTop']);

  // Library level change schedules render first, then focus runs after render
  events.length = 0;
  await shell.dispatch('library-level', { value: '2' });
  assert.deepEqual(events, ['render', 'focus:#library-level']);

  // Library pagination schedules render first, then focus runs after render
  events.length = 0;
  await shell.dispatch('library-page', { page: 'next' });
  assert.deepEqual(events, ['render', 'focus:[data-page="next"]']);

  // Starting a Study Session schedules render first, then scrollTop runs after render
  events.length = 0;
  await shell.dispatch('lessons');
  assert.deepEqual(events, ['render', 'scrollTop']);
});

function createRealStudyHarness({ subjects, progress = {}, saveOutcome = null } = {}) {
  const browser = createFakeBrowser();
  const events = [];
  const fakePorts = createFakePorts({
    onEvent(name, value) {
      events.push(value === undefined ? name : `${name}:${value}`);
    },
  });
  const curriculum = createCurriculum({
    subjects,
    availableLevels: [...new Set(subjects.map((s) => s.level))].sort((a, b) => a - b),
    loadedLevels: [...new Set(subjects.map((s) => s.level))].sort((a, b) => a - b),
  });
  let profile = { ...newProfile('Learner'), progress: structuredClone(progress) };
  const profileStore = createFakeProfileStore({ profile });
  let nextSaveOutcome = saveOutcome;
  const reviewStorage = new Map();
  const reviewStore = {
    getItem: (k) => (reviewStorage.has(k) ? reviewStorage.get(k) : null),
    setItem: (k, v) => reviewStorage.set(k, String(v)),
    removeItem: (k) => reviewStorage.delete(k),
  };
  const scheduler = createRenderScheduler(() => {
    events.push('render');
  });
  const studySession = createStudySession({
    getCurriculum: () => curriculum,
    getProfile: () => profile,
    saveProfile: async (nextProfile) => {
      if (nextSaveOutcome) {
        const out = typeof nextSaveOutcome === 'function' ? nextSaveOutcome(nextProfile) : nextSaveOutcome;
        if (out.ok) {
          profile = nextProfile;
          profileStore.setView({ profile });
        }
        return out;
      }
      profile = nextProfile;
      profileStore.setView({ profile });
      return { ok: true, blocked: false, stale: false, notice: null };
    },
    reviewStore,
    onChange: scheduler.schedule,
    now: () => fakePorts.ports.clock.now(),
    random: () => 0,
  });
  const contextPractice = createFakeSession();
  const shell = createWorkspaceShell({
    win: browser.win,
    profileStore,
    studySession,
    contextPractice,
    getCurriculum: () => curriculum,
    ports: fakePorts.ports,
    onRender: scheduler.schedule,
    afterRender: scheduler.afterRender,
  });

  return {
    browser,
    events,
    fakePorts,
    curriculum,
    profileStore,
    studySession,
    shell,
    getProfile: () => profile,
    setSaveOutcome: (out) => { nextSaveOutcome = out; },
    flushRender: () => Promise.resolve(),
  };
}

test('dispatch handles lesson stepping (next-lesson, previous-lesson, lesson-jump) with real Study Session', async () => {
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'r2', type: 'radical', level: 1, character: '丨', meaning: 'Stick', meanings: ['Stick'] },
    { id: 'r3', type: 'radical', level: 1, character: '丶', meaning: 'Drop', meanings: ['Drop'] },
  ];
  const { shell, studySession, fakePorts, events, flushRender } = createRealStudyHarness({ subjects });

  await shell.dispatch('lessons');
  await flushRender();
  assert.equal(studySession.view().phase, 'learn');
  assert.equal(studySession.view().position, 0);

  // previous-lesson at index 0 is a no-op and does not scroll
  const scrollsBefore = fakePorts.scrollTops;
  assert.deepEqual(await shell.dispatch('previous-lesson'), { handled: true });
  await flushRender();
  assert.equal(studySession.view().position, 0);
  assert.equal(fakePorts.scrollTops, scrollsBefore);

  // next-lesson advances and scrolls to top after render
  events.length = 0;
  assert.deepEqual(await shell.dispatch('next-lesson'), { handled: true });
  await flushRender();
  assert.equal(studySession.view().position, 1);
  assert.deepEqual(events, ['render', 'scrollTop']);

  // lesson-jump jumps to index 2 and scrolls to top
  events.length = 0;
  assert.deepEqual(await shell.dispatch('lesson-jump', { lessonJump: '2' }), { handled: true });
  await flushRender();
  assert.equal(studySession.view().position, 2);
  assert.deepEqual(events, ['render', 'scrollTop']);

  // previous-lesson steps back to index 1 and scrolls to top
  events.length = 0;
  assert.deepEqual(await shell.dispatch('previous-lesson'), { handled: true });
  await flushRender();
  assert.equal(studySession.view().position, 1);
  assert.deepEqual(events, ['render', 'scrollTop']);

  // Invalid lesson-jump payloads do nothing
  events.length = 0;
  assert.deepEqual(await shell.dispatch('lesson-jump', { lessonJump: '' }), { handled: true });
  assert.deepEqual(await shell.dispatch('lesson-jump', { lessonJump: '99' }), { handled: true });
  await flushRender();
  assert.equal(studySession.view().position, 1);
  assert.deepEqual(events, []);

  // Stepping past the last lesson transitions to quiz phase
  await shell.dispatch('lesson-jump', { lessonJump: '2' });
  await shell.dispatch('next-lesson');
  await flushRender();
  assert.equal(studySession.view().phase, 'quiz');
});

test('dispatch handles toggle-wrapup with real Study Session in Review mode', async () => {
  const subjects = Array.from({ length: 12 }, (_, idx) => ({
    id: `r${idx + 1}`,
    type: 'radical',
    level: 1,
    character: String.fromCodePoint(0x4e00 + idx),
    meaning: `Radical ${idx + 1}`,
    meanings: [`Radical ${idx + 1}`],
  }));
  const progress = Object.fromEntries(
    subjects.map((s) => [s.id, { stage: 1, availableAt: 500_000 }]),
  );
  const { shell, studySession, fakePorts, flushRender } = createRealStudyHarness({ subjects, progress });

  await shell.dispatch('reviews');
  await flushRender();
  assert.equal(studySession.view().mode, 'review');
  assert.equal(studySession.view().wrapUp.available, true);
  assert.equal(studySession.view().wrapUp.active, false);

  // Toggle Wrap-up on -> active and toasts notice
  assert.deepEqual(await shell.dispatch('toggle-wrapup'), { handled: true });
  await flushRender();
  assert.equal(studySession.view().wrapUp.active, true);
  assert.equal(studySession.view().wrapUp.pausedCount, 2);
  assert.equal(fakePorts.toasts.at(-1), 'Wrapping up: finishing your current items.');

  // Toggle Wrap-up off -> inactive and toasts notice
  assert.deepEqual(await shell.dispatch('toggle-wrapup'), { handled: true });
  await flushRender();
  assert.equal(studySession.view().wrapUp.active, false);
  assert.equal(studySession.view().wrapUp.pausedCount, 0);
  assert.equal(fakePorts.toasts.at(-1), 'Wrap up cancelled.');
});

test('dispatch handles submit-answer, dont-know, toggle-info, and continue-answer: Retry vs. wrong answer, failure toast, and continue focus', async () => {
  const subjects = [
    {
      id: 'k1',
      type: 'kanji',
      level: 1,
      character: '一',
      meaning: 'One',
      meanings: ['One'],
      readingType: 'onyomi',
      onyomi: ['いち'],
      kunyomi: ['ひと'],
      readings: ['いち'],
    },
  ];
  const progress = { k1: { stage: 1, availableAt: 500_000 } };
  const { shell, studySession, fakePorts, events, flushRender } = createRealStudyHarness({ subjects, progress });

  await shell.dispatch('reviews');
  await flushRender();
  assert.equal(studySession.view().phase, 'quiz');

  // If meaning is first, answer it and advance so we are on the reading question for the Retry check
  if (studySession.view().kind === 'meaning') {
    await shell.dispatch('submit-answer', { value: 'One' });
    await shell.dispatch('continue-answer');
    await flushRender();
  }
  assert.equal(studySession.view().kind, 'reading');

  // 1. Empty answer fails and toasts notice without focusing continue
  fakePorts.toasts.length = 0;
  fakePorts.focuses.length = 0;
  assert.deepEqual(await shell.dispatch('submit-answer', { value: '   ' }), { handled: true });
  await flushRender();
  assert.equal(fakePorts.toasts.length, 1);
  assert.match(fakePorts.toasts[0], /Enter an answer/);
  assert.deepEqual(fakePorts.focuses, []);

  // 2. Retry (kun'yomi entered when on'yomi is taught) shows retry prompt after render, does not toast, does not focus continue
  events.length = 0;
  fakePorts.toasts.length = 0;
  fakePorts.retryPrompts.length = 0;
  fakePorts.focuses.length = 0;
  assert.deepEqual(await shell.dispatch('submit-answer', { value: 'ひと' }), { handled: true });
  await flushRender();
  assert.equal(studySession.view().feedback.retry, true);
  assert.equal(fakePorts.retryPrompts.length, 1);
  assert.ok(fakePorts.retryPrompts[0].length > 0);
  assert.deepEqual(fakePorts.toasts, []);
  assert.deepEqual(fakePorts.focuses, []);
  // retry prompt fires after render
  assert.ok(events.indexOf('render') !== -1);
  assert.ok(events.indexOf(`showRetry:${fakePorts.retryPrompts[0]}`) > events.indexOf('render'));

  // toggle-info is ignored while feedback is a Retry
  await shell.dispatch('toggle-info');
  assert.equal(studySession.view().infoOpen, false);

  // 3. Wrong answer (wrong kana via submit-answer) dismisses retry, does not show retry prompt, focuses continue after render
  events.length = 0;
  fakePorts.retryPrompts.length = 0;
  fakePorts.focuses.length = 0;
  const dismissalsBefore = fakePorts.retryDismissals;
  assert.deepEqual(await shell.dispatch('submit-answer', { value: 'に' }), { handled: true });
  await flushRender();
  assert.equal(fakePorts.retryDismissals, dismissalsBefore + 1);
  assert.equal(studySession.view().feedback.correct, false);
  assert.equal(studySession.view().feedback.retry, false);
  assert.deepEqual(fakePorts.retryPrompts, []);
  assert.deepEqual(fakePorts.focuses, ['[data-action="continue-answer"]']);
  assert.ok(events.indexOf('focus:[data-action="continue-answer"]') > events.indexOf('render'));

  // 4. toggle-info works once feedback is shown (not Retry)
  assert.deepEqual(await shell.dispatch('toggle-info'), { handled: true });
  assert.equal(studySession.view().infoOpen, true);
  assert.deepEqual(await shell.dispatch('toggle-info'), { handled: true });
  assert.equal(studySession.view().infoOpen, false);

  // 5. continue-answer advances to next question and clears feedback
  assert.deepEqual(await shell.dispatch('continue-answer'), { handled: true });
  await flushRender();
  assert.equal(studySession.view().feedback, null);

  // 6. dont-know submits as incorrect and focuses continue
  fakePorts.focuses.length = 0;
  assert.deepEqual(await shell.dispatch('dont-know'), { handled: true });
  await flushRender();
  assert.equal(studySession.view().feedback.correct, false);
  assert.equal(studySession.view().feedback.retry, false);
  assert.deepEqual(fakePorts.focuses, ['[data-action="continue-answer"]']);
});

test('dispatch toasts level unlock when a Review answer unlocks the next level', async () => {
  const subjects = [
    {
      id: 'k1',
      type: 'kanji',
      level: 1,
      character: '一',
      meaning: 'One',
      meanings: ['One'],
      readingType: 'onyomi',
      onyomi: ['いち'],
      readings: ['いち'],
    },
    { id: 'r2', type: 'radical', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
  ];
  const progress = { k1: { stage: 4, availableAt: 500_000 } };
  const { shell, studySession, fakePorts, flushRender } = createRealStudyHarness({ subjects, progress });

  await shell.dispatch('reviews');
  await flushRender();

  // Answer both prompts for k1 (meaning + reading) to promote it from stage 4 to Guru I (stage 5)
  for (let i = 0; i < 2; i++) {
    const v = studySession.view();
    const ans = v.kind === 'reading' ? v.item.readings[0] : v.item.meaning;
    await shell.dispatch('submit-answer', { value: ans });
    await flushRender();
    if (i === 0) {
      await shell.dispatch('continue-answer');
      await flushRender();
    }
  }

  assert.ok(
    fakePorts.toasts.includes('Level 2 is unlocked. New lessons are ready to grow.'),
    `expected level-unlock toast, got: ${JSON.stringify(fakePorts.toasts)}`,
  );
  assert.ok(studySession.view().milestone);
  assert.equal(studySession.view().milestone.stageAfter, 5);
});

test('dispatch auto-dismisses milestone after 3s on clock port and cancels timer on manual dismiss or session end', async () => {
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'r2', type: 'radical', level: 1, character: '丨', meaning: 'Stick', meanings: ['Stick'] },
    { id: 'r3', type: 'radical', level: 1, character: '丶', meaning: 'Drop', meanings: ['Drop'] },
  ];
  const progress = {
    r1: { stage: 4, availableAt: 500_000 },
    r2: { stage: 4, availableAt: 500_001 },
    r3: { stage: 4, availableAt: 500_002 },
  };
  const { shell, studySession, fakePorts, flushRender } = createRealStudyHarness({ subjects, progress });

  await shell.dispatch('reviews');
  await flushRender();

  const answerCurrent = async () => {
    const v = studySession.view();
    await shell.dispatch('submit-answer', { value: v.item.meaning });
    await flushRender();
  };

  // 1. First milestone auto-dismisses at 3000ms (still visible at 2999ms)
  await answerCurrent();
  assert.ok(studySession.view().milestone);
  assert.equal(fakePorts.pendingTimerCount, 1);

  fakePorts.advanceTime(2999);
  assert.ok(studySession.view().milestone, 'milestone must remain before 3000ms');
  fakePorts.advanceTime(1);
  await flushRender();
  assert.equal(studySession.view().milestone, null);
  assert.equal(fakePorts.pendingTimerCount, 0);

  // 2. Manual dismissal clears milestone immediately and cancels the timer
  await shell.dispatch('continue-answer');
  await flushRender();
  await answerCurrent();
  assert.ok(studySession.view().milestone);
  assert.equal(fakePorts.pendingTimerCount, 1);

  assert.deepEqual(await shell.dispatch('dismiss-levelup'), { handled: true });
  await flushRender();
  assert.equal(studySession.view().milestone, null);
  assert.equal(fakePorts.pendingTimerCount, 0);

  // 3. Ending the session cancels the milestone timer
  await shell.dispatch('continue-answer');
  await flushRender();
  await answerCurrent();
  assert.ok(studySession.view().milestone);
  assert.equal(fakePorts.pendingTimerCount, 1);

  fakePorts.setConfirm(true);
  await shell.dispatch('exit-session');
  await flushRender();
  assert.equal(studySession.view().active, false);
  assert.equal(fakePorts.pendingTimerCount, 0);
});

test('owner change mid-save during Study Session dispatch ends stale, silent, without rolling back new owner, and tears down session', async () => {
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'r2', type: 'radical', level: 1, character: '丨', meaning: 'Stick', meanings: ['Stick'] },
  ];
  const curriculum = createCurriculum({
    subjects,
    availableLevels: [1],
    loadedLevels: [1],
  });
  const browser = createFakeBrowser();
  const fakePorts = createFakePorts();
  const storage = createMemoryStorage();
  const reviewStore = createMemoryStorage();
  const eventsListeners = new Map();
  const events = {
    addEventListener(type, fn) {
      if (!eventsListeners.has(type)) eventsListeners.set(type, new Set());
      eventsListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      eventsListeners.get(type)?.delete(fn);
    },
    async dispatch(type, event = {}) {
      for (const fn of [...(eventsListeners.get(type) || [])]) await fn(event);
    },
  };

  const user1Profile = {
    id: 'u1',
    name: 'Aki',
    unlockedLevel: 1,
    progress: { r1: { stage: 1, availableAt: 500_000 } },
    settings: { batchSize: 5, reviewBatchSize: 0, dailyLessonTarget: 15 },
  };
  const user2Profile = {
    id: 'u2',
    name: 'Mika',
    unlockedLevel: 1,
    progress: { r2: { stage: 5, passedAt: 400_000, availableAt: 2_000_000 } },
    settings: { batchSize: 5, reviewBatchSize: 0, dailyLessonTarget: 15 },
  };

  let currentSession = { user: { id: 'u1', email: 'aki@example.com' } };
  let resolveInFlightSave;
  const cloud = {
    isConfigured: true,
    getSession: () => currentSession,
    setSession(next) { currentSession = next; },
    async loadProfile() {
      const id = currentSession?.user?.id;
      if (id === 'u2') return { profile: structuredClone(user2Profile), revision: 1 };
      return { profile: structuredClone(user1Profile), revision: 1 };
    },
    saveProfile() {
      return new Promise((resolve) => {
        resolveInFlightSave = resolve;
      });
    },
  };

  const scheduler = createRenderScheduler(() => {});
  const ownerChanges = [];
  let shell;
  const profileStore = createProfileStore({
    cloud,
    storage,
    events,
    newProfile,
    hooks: {
      onChange: scheduler.schedule,
      onOwnerChange: ({ reason, notice }) => {
        ownerChanges.push({ reason, notice });
        shell.handleOwnerChange();
        scheduler.schedule();
        if (notice) fakePorts.ports.toast(notice);
      },
    },
  });
  await profileStore.start();

  const saveOutcomes = [];
  const studySession = createStudySession({
    getCurriculum: () => curriculum,
    getProfile: () => profileStore.view().profile,
    saveProfile: async (next) => {
      const out = await profileStore.save(next);
      saveOutcomes.push(out);
      return out;
    },
    reviewStore,
    onChange: scheduler.schedule,
    now: () => fakePorts.ports.clock.now(),
    random: () => 0,
  });

  shell = createWorkspaceShell({
    win: browser.win,
    profileStore,
    studySession,
    contextPractice: createFakeSession(),
    getCurriculum: () => curriculum,
    ports: fakePorts.ports,
    onRender: scheduler.schedule,
    afterRender: scheduler.afterRender,
  });
  shell.init();

  // 1. Start a Review session for u1 and submit the final answer for r1, kicking off an in-flight cloud save
  await shell.dispatch('reviews');
  await Promise.resolve();
  assert.equal(studySession.view().active, true);
  assert.equal(studySession.view().mode, 'review');

  fakePorts.toasts.length = 0;
  fakePorts.focuses.length = 0;
  const submitPromise = shell.dispatch('submit-answer', { value: 'Ground' });
  assert.equal(typeof resolveInFlightSave, 'function', 'cloud save should be in flight');
  assert.ok(shell.busy(), 'workspace shell should report busy while save is in flight');

  // 2. While the save is in flight, another tab signs in u2 (moving the store epoch and owner)
  cloud.setSession({ user: { id: 'u2', email: 'mika@example.com' } });
  await events.dispatch('storage', { key: AUTH_STORAGE_KEY });

  // 3. The in-flight save for u1 resolves after the owner changed
  resolveInFlightSave({
    profile: { ...user1Profile, progress: { r1: { stage: 2, availableAt: 1_500_000 } } },
    revision: 2,
  });
  assert.deepEqual(await submitPromise, { handled: true });
  await Promise.resolve();

  // Expected: save ended stale, no toast, new owner's state intact, session torn down by owner-change hook
  assert.deepEqual(saveOutcomes, [{ ok: false, blocked: false, stale: true, notice: null }]);
  assert.deepEqual(fakePorts.toasts, []);
  assert.deepEqual(fakePorts.focuses, []);
  assert.equal(ownerChanges.length, 1);
  assert.equal(ownerChanges[0].reason, 'external-auth');
  assert.equal(studySession.view().active, false);
  assert.equal(shell.busy(), null);
  assert.equal(profileStore.view().ownerId, 'u2');
  assert.equal(profileStore.view().profile.name, 'Mika');
  assert.deepEqual(profileStore.view().profile.progress, user2Profile.progress);

  profileStore.dispose();
});

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

async function createRealWorkspaceHarness({ subjects, progress = {}, hash = '#dashboard' } = {}) {
  const browser = createFakeBrowser({ hash });
  const events = [];
  const fakePorts = createFakePorts({
    onEvent(name, value) {
      events.push(value === undefined ? name : `${name}:${value}`);
    },
  });
  const levels = [...new Set(subjects.map((s) => s.level))].sort((a, b) => a - b);
  const curriculum = createCurriculum({
    subjects,
    availableLevels: levels,
    loadedLevels: levels,
  });
  const storage = createMemoryStorage();
  const scheduler = createRenderScheduler(() => {
    events.push('render');
  });
  const profileStore = createProfileStore({
    storage,
    events: null,
    newProfile,
    hooks: { onChange: scheduler.schedule },
  });
  await profileStore.start();
  if (Object.keys(progress).length) {
    const out = await profileStore.save((p) => ({ ...p, progress: structuredClone(progress) }));
    assert.equal(out.ok, true);
  }
  const reviewStore = createMemoryStorage();
  const studySession = createStudySession({
    getCurriculum: () => curriculum,
    getProfile: () => profileStore.view().profile,
    saveProfile: profileStore.save,
    reviewStore,
    onChange: scheduler.schedule,
    now: () => fakePorts.ports.clock.now(),
    random: () => 0,
  });
  const contextPractice = createFakeSession();
  const shell = createWorkspaceShell({
    win: browser.win,
    profileStore,
    studySession,
    contextPractice,
    getCurriculum: () => curriculum,
    ports: fakePorts.ports,
    onRender: scheduler.schedule,
    afterRender: scheduler.afterRender,
  });
  shell.init();
  await Promise.resolve();
  events.length = 0;

  return {
    browser,
    events,
    fakePorts,
    curriculum,
    profileStore,
    studySession,
    shell,
    profile: () => profileStore.view().profile,
    flushRender: () => Promise.resolve(),
  };
}

test('dispatch mark-known enforces Guru guard, respects declined confirmation, and closes Subject modal on success', async () => {
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'r2', type: 'radical', level: 1, character: '丨', meaning: 'Stick', meanings: ['Stick'] },
    { id: 'r3', type: 'radical', level: 1, character: '丶', meaning: 'Drop', meanings: ['Drop'] },
  ];
  const { shell, profile, fakePorts, flushRender } = await createRealWorkspaceHarness({
    subjects,
    progress: {
      r1: { stage: 5, passedAt: 500_000, availableAt: 2_000_000 },
      r3: { stage: 4, passedAt: 500_000, availableAt: 2_000_000 },
    },
  });

  // 1. Guru guard refuses Subjects at Guru+ and previously-passed demoted Subjects without confirmation
  assert.deepEqual(await shell.dispatch('mark-known', { item: 'r1' }), { handled: true });
  assert.deepEqual(await shell.dispatch('mark-known', { item: 'r3' }), { handled: true });
  await flushRender();
  assert.deepEqual(fakePorts.confirms, []);
  assert.deepEqual(fakePorts.toasts, ['Already at Guru or higher.', 'Already at Guru or higher.']);
  assert.equal(fakePorts.modalCloses, 0);

  // 2. Declined confirmation changes nothing
  fakePorts.toasts.length = 0;
  fakePorts.setConfirm(false);
  assert.deepEqual(await shell.dispatch('mark-known', { item: 'r2' }), { handled: true });
  await flushRender();
  assert.equal(fakePorts.confirms.length, 1);
  assert.match(fakePorts.confirms[0], /Mark “Stick” as Guru I\?/);
  assert.equal(profile().progress.r2, undefined);
  assert.deepEqual(fakePorts.toasts, []);
  assert.equal(fakePorts.modalCloses, 0);

  // 3. Confirmed mark-known saves Guru I, closes Subject modal, and toasts
  fakePorts.setConfirm(true);
  assert.deepEqual(await shell.dispatch('mark-known', { item: 'r2' }), { handled: true });
  await flushRender();
  assert.equal(profile().progress.r2.stage, 5);
  assert.deepEqual(fakePorts.closedModals, ['subject']);
  assert.deepEqual(fakePorts.toasts, ['“Stick” is Guru I. Dependents can unlock.']);
});

test('dispatch mark-known on the last Lesson Subject closes modal, routes to dashboard, and toasts', async () => {
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
  ];
  const { shell, studySession, profile, fakePorts, flushRender } = await createRealWorkspaceHarness({
    subjects,
    hash: '#library',
  });

  await shell.dispatch('lessons');
  await flushRender();
  assert.equal(studySession.view().active, true);
  assert.equal(studySession.view().mode, 'lesson');
  assert.equal(studySession.view().phase, 'learn');

  fakePorts.toasts.length = 0;
  fakePorts.closedModals.length = 0;
  fakePorts.setConfirm(true);
  assert.deepEqual(await shell.dispatch('mark-known', { item: 'r1' }), { handled: true });
  await flushRender();

  assert.equal(profile().progress.r1.stage, 5);
  assert.equal(studySession.view().active, false);
  assert.equal(shell.state().view, 'dashboard');
  assert.deepEqual(fakePorts.closedModals, [null]);
  assert.deepEqual(fakePorts.toasts, ['“Ground” is Guru I. No lessons left in this batch.']);
});

test('dispatch mark-known toasts level unlock when marking a Subject known unlocks the next level', async () => {
  const subjects = [
    {
      id: 'k1',
      type: 'kanji',
      level: 1,
      character: '一',
      meaning: 'One',
      meanings: ['One'],
      readingType: 'onyomi',
      onyomi: ['いち'],
      readings: ['いち'],
    },
    { id: 'r2', type: 'radical', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
  ];
  const { shell, profile, fakePorts, flushRender } = await createRealWorkspaceHarness({ subjects });

  fakePorts.setConfirm(true);
  assert.deepEqual(await shell.dispatch('mark-known', { item: 'k1' }), { handled: true });
  await flushRender();

  assert.equal(profile().progress.k1.stage, 5);
  assert.deepEqual(fakePorts.toasts, [
    '“One” is Guru I. Dependents can unlock.',
    'Level 2 is unlocked. New lessons are ready to grow.',
  ]);
});

test('dispatch mark-known stays silent on stale save and toasts notice on save failure', async () => {
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
  ];
  const { shell, fakePorts, setSaveOutcome, flushRender } = createRealStudyHarness({ subjects });
  fakePorts.setConfirm(true);

  // Stale save -> silent, does not close modal
  setSaveOutcome({ ok: false, blocked: false, stale: true, notice: 'Ignored stale notice' });
  assert.deepEqual(await shell.dispatch('mark-known', { item: 'r1' }), { handled: true });
  await flushRender();
  assert.deepEqual(fakePorts.toasts, []);
  assert.equal(fakePorts.modalCloses, 0);

  // Failed save -> toasts notice, does not close modal
  setSaveOutcome({ ok: false, blocked: false, stale: false, notice: 'Cloud is offline.' });
  assert.deepEqual(await shell.dispatch('mark-known', { item: 'r1' }), { handled: true });
  await flushRender();
  assert.deepEqual(fakePorts.toasts, ['Cloud is offline.']);
  assert.equal(fakePorts.modalCloses, 0);
});

test('dispatch graduate-level handles declined and confirmed Placement graduation with level unlock', async () => {
  const subjects = [
    ...Array.from({ length: 12 }, (_, idx) => ({
      id: `k${idx + 1}`,
      type: 'kanji',
      level: 1,
      character: String.fromCodePoint(0x4e00 + idx),
      meaning: `Kanji ${idx + 1}`,
      meanings: [`Kanji ${idx + 1}`],
      readingType: 'onyomi',
      onyomi: ['いち'],
      readings: ['いち'],
    })),
    { id: 'r2', type: 'radical', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
  ];
  const { shell, studySession, profile, fakePorts, flushRender } = await createRealWorkspaceHarness({ subjects });

  // Start Placement and answer all 10 sampled kanji correctly
  await shell.dispatch('placement');
  await flushRender();
  assert.equal(studySession.view().mode, 'placement');
  assert.equal(studySession.view().phase, 'quiz');

  while (studySession.view().phase === 'quiz') {
    const v = studySession.view();
    const ans = v.kind === 'reading' ? v.item.readings[0] : v.item.meaning;
    await shell.dispatch('submit-answer', { value: ans });
    await shell.dispatch('continue-answer');
    await flushRender();
  }

  assert.equal(studySession.view().phase, 'done');
  assert.equal(studySession.view().completion.graduateCandidates.length, 2);
  assert.equal(studySession.view().completion.graduateLevel, 1);
  const candidateIds = studySession.view().completion.graduateCandidates.map((s) => s.id);

  // 1. Declined confirmation changes nothing
  fakePorts.toasts.length = 0;
  fakePorts.confirms.length = 0;
  fakePorts.setConfirm(false);
  assert.deepEqual(await shell.dispatch('graduate-level'), { handled: true });
  await flushRender();
  assert.deepEqual(fakePorts.confirms, [
    'Also mark 2 more unlocked subjects on Level 1 as Guru I?',
  ]);
  assert.deepEqual(fakePorts.toasts, []);
  assert.equal(studySession.view().completion.graduateCandidates.length, 2);
  for (const id of candidateIds) {
    assert.equal(profile().progress[id], undefined);
  }

  // 2. Confirmed graduation marks remaining candidates Guru I, unlocks Level 2, and toasts both
  fakePorts.setConfirm(true);
  assert.deepEqual(await shell.dispatch('graduate-level'), { handled: true });
  await flushRender();
  assert.equal(studySession.view().completion.graduateCandidates.length, 0);
  for (const id of candidateIds) {
    assert.equal(profile().progress[id].stage, 5);
  }
  assert.deepEqual(fakePorts.toasts, [
    'Marked 2 more Level 1 subjects Guru I.',
    'Level 2 is unlocked. New lessons are ready to grow.',
  ]);
});

const FIXTURE_GRAMMAR_PACK = Object.freeze({
  schemaVersion: 1,
  id: 'pack:beginner-1',
  title: 'Fixture Pack',
  label: '1 pattern · 2 questions',
  patterns: [
    {
      id: 'grammar:fixture-copula',
      pattern: 'は…です',
      gloss: 'X is Y',
      summary: 'Connects a topic to a noun.',
      examples: [
        {
          id: 'ex:1',
          japanese: 'これは本です。',
          reading: 'これはほんです。',
          english: 'This is a book.',
        },
      ],
      questions: [
        {
          id: 'question:fixture-1',
          prompt: 'Choose the right meaning.',
          japanese: 'これは本です。',
          reading: 'これはほんです。',
          words: [
            { text: 'これ', kana: 'これ', romaji: 'kore', meaning: 'this' },
            { text: 'は', kana: 'は', romaji: 'wa', meaning: 'topic marker' },
            { text: '本', kana: 'ほん', romaji: 'hon', meaning: 'book' },
            { text: 'です', kana: 'です', romaji: 'desu', meaning: 'is' },
            { text: '。', punctuation: true },
          ],
          choices: [
            { id: 'A', text: 'This is a book.', explanation: '本 means book.' },
            { id: 'B', text: 'This is a pen.', explanation: '本 means book, not pen.' },
          ],
          correctChoice: 'A',
          followUp: {
            id: 'followup:fixture-1',
            prompt: 'Try another sentence.',
            japanese: 'それは本です。',
            reading: 'それはほんです。',
            words: [
              { text: 'それ', kana: 'それ', romaji: 'sore', meaning: 'that' },
              { text: 'は', kana: 'は', romaji: 'wa', meaning: 'topic marker' },
              { text: '本', kana: 'ほん', romaji: 'hon', meaning: 'book' },
              { text: 'です', kana: 'です', romaji: 'desu', meaning: 'is' },
              { text: '。', punctuation: true },
            ],
            choices: [
              { id: 'A', text: 'That is a book.', explanation: 'それ is that, 本 is book.' },
              { id: 'B', text: 'That is a dog.', explanation: '本 means book, not dog.' },
            ],
            correctChoice: 'A',
            workedExample: {
              japanese: 'あれは本です。',
              reading: 'あれはほんです。',
              english: 'That over there is a book.',
              breakdown: 'あれ (that over there) + は + 本 (book) + です.',
            },
          },
        },
        {
          id: 'question:fixture-2',
          prompt: 'Choose the right meaning for the second sentence.',
          japanese: 'あれは本です。',
          reading: 'あれはほんです。',
          words: [
            { text: 'あれ', kana: 'あれ', romaji: 'are', meaning: 'that over there' },
            { text: 'は', kana: 'は', romaji: 'wa', meaning: 'topic marker' },
            { text: '本', kana: 'ほん', romaji: 'hon', meaning: 'book' },
            { text: 'です', kana: 'です', romaji: 'desu', meaning: 'is' },
            { text: '。', punctuation: true },
          ],
          choices: [
            { id: 'A', text: 'That over there is a book.', explanation: 'あれ means that over there.' },
            { id: 'B', text: 'Here is a book.', explanation: 'あれ means that over there, not here.' },
          ],
          correctChoice: 'A',
          followUp: {
            id: 'followup:fixture-2',
            prompt: 'Follow-up for second sentence.',
            japanese: 'これは山です。',
            reading: 'これはやまです。',
            choices: [
              { id: 'A', text: 'This is a mountain.', explanation: '山 means mountain.' },
              { id: 'B', text: 'This is a river.', explanation: '山 means mountain, not river.' },
            ],
            correctChoice: 'A',
            workedExample: {
              japanese: 'それは山です。',
              reading: 'それはやまです。',
              english: 'That is a mountain.',
              breakdown: 'それ (that) + は + 山 (mountain) + です.',
            },
          },
        },
      ],
    },
  ],
});

function createRealContextHarness({ pack = FIXTURE_GRAMMAR_PACK, saveOutcome = null } = {}) {
  const browser = createFakeBrowser();
  const events = [];
  const fakePorts = createFakePorts({
    onEvent(name, value) {
      events.push(value === undefined ? name : `${name}:${value}`);
    },
  });
  const curriculum = createCurriculum({ subjects: [], availableLevels: [1], loadedLevels: [1] });
  let profile = newProfile('Learner');
  const profileStore = createFakeProfileStore({ profile });
  let nextSaveOutcome = saveOutcome;
  const scheduler = createRenderScheduler(() => {
    events.push('render');
  });
  const contextPractice = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => structuredClone(pack) }),
    getCurriculum: () => curriculum,
    getProfile: () => profile,
    saveProfile: async (nextProfile) => {
      if (nextSaveOutcome) {
        const out = typeof nextSaveOutcome === 'function' ? nextSaveOutcome(nextProfile) : nextSaveOutcome;
        if (out.ok) {
          profile = nextProfile;
          profileStore.setView({ profile });
        }
        return out;
      }
      profile = nextProfile;
      profileStore.setView({ profile });
      return { ok: true, blocked: false, stale: false, notice: null };
    },
    onChange: scheduler.schedule,
    now: () => fakePorts.ports.clock.now(),
  });
  const studySession = createFakeSession();
  const shell = createWorkspaceShell({
    win: browser.win,
    profileStore,
    studySession,
    contextPractice,
    getCurriculum: () => curriculum,
    ports: fakePorts.ports,
    onRender: scheduler.schedule,
    afterRender: scheduler.afterRender,
  });

  return {
    browser,
    events,
    fakePorts,
    profileStore,
    contextPractice,
    shell,
    getProfile: () => profile,
    setSaveOutcome: (out) => { nextSaveOutcome = out; },
    flushRender: () => Promise.resolve(),
  };
}

test('dispatch handles Practice in Context choose -> Follow-up -> Worked Example with focus and scroll', async () => {
  const { shell, contextPractice, fakePorts, events, flushRender } = createRealContextHarness();

  await shell.dispatch('context-practice', { pack: 'pack:beginner-1' });
  await flushRender();
  assert.equal(contextPractice.view().active, true);
  assert.equal(contextPractice.view().phase, 'quiz');
  assert.equal(contextPractice.view().position, 0);

  // 1. Wrong primary choice -> awaiting Follow-up, focuses start-context-followup after render
  events.length = 0;
  fakePorts.focuses.length = 0;
  assert.deepEqual(await shell.dispatch('context-choice', { contextChoice: 'B' }), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().canStartFollowUp, true);
  assert.equal(contextPractice.view().feedback.correct, false);
  assert.deepEqual(fakePorts.focuses, ['[data-action="start-context-followup"]']);
  assert.ok(events.indexOf('focus:[data-action="start-context-followup"]') > events.indexOf('render'));

  // 2. Start Follow-up -> enters Follow-up and scrolls to top after render
  events.length = 0;
  assert.deepEqual(await shell.dispatch('start-context-followup'), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().inFollowUp, true);
  assert.equal(contextPractice.view().feedback, null);
  assert.deepEqual(events, ['render', 'scrollTop']);

  // 3. Wrong Follow-up choice -> shows Worked Example and focuses next-context-question after render
  events.length = 0;
  fakePorts.focuses.length = 0;
  assert.deepEqual(await shell.dispatch('context-choice', { contextChoice: 'B' }), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().canAdvance, true);
  assert.ok(contextPractice.view().feedback.workedExample);
  assert.equal(contextPractice.view().feedback.workedExample.japanese, 'あれは本です。');
  assert.deepEqual(fakePorts.focuses, ['[data-action="next-context-question"]']);
  assert.ok(events.indexOf('focus:[data-action="next-context-question"]') > events.indexOf('render'));
});

test('dispatch handles Practice in Context Word Help open/close and reading toggle', async () => {
  const { shell, contextPractice, flushRender } = createRealContextHarness();

  await shell.dispatch('context-practice', { pack: 'pack:beginner-1' });
  await flushRender();
  assert.equal(contextPractice.view().activeWordHelp, null);
  assert.equal(contextPractice.view().showReading, false);

  // Open Word Help via dataset shape ({ wordIndex: '2' })
  assert.deepEqual(await shell.dispatch('context-word-help', { wordIndex: '2' }), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().activeWordHelp, 2);
  assert.equal(contextPractice.view().wordHelp.activeWord.text, '本');

  // Close Word Help via close-context-word-help
  assert.deepEqual(await shell.dispatch('close-context-word-help'), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().activeWordHelp, null);
  assert.equal(contextPractice.view().wordHelp.activeWord, null);

  // Open Word Help via dataset shape ({ wordIndex: '0' }) and ignore empty/invalid payloads
  assert.deepEqual(await shell.dispatch('context-word-help', { wordIndex: '0' }), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().activeWordHelp, 0);
  assert.deepEqual(await shell.dispatch('context-word-help', { wordIndex: '' }), { handled: true });
  assert.deepEqual(await shell.dispatch('context-word-help', { wordIndex: 'abc' }), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().activeWordHelp, 0);

  // Toggle reading on and off
  assert.deepEqual(await shell.dispatch('toggle-context-reading'), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().showReading, true);
  assert.equal(contextPractice.view().reading, 'これはほんです。');

  assert.deepEqual(await shell.dispatch('toggle-context-reading'), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().showReading, false);
  assert.equal(contextPractice.view().reading, null);
});

test('dispatch next-context-question scrolls to top on advance/complete and toasts notices', async () => {
  const { shell, contextPractice, fakePorts, events, getProfile, setSaveOutcome, flushRender } = createRealContextHarness();

  await shell.dispatch('context-practice', { pack: 'pack:beginner-1' });
  await flushRender();

  // Advancing before choosing an answer toasts notice and does not scroll
  events.length = 0;
  fakePorts.toasts.length = 0;
  const scrollsBefore = fakePorts.scrollTops;
  assert.deepEqual(await shell.dispatch('next-context-question'), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().position, 0);
  assert.equal(fakePorts.toasts.length, 1);
  assert.match(fakePorts.toasts[0], /Choose an answer/);
  assert.equal(fakePorts.scrollTops, scrollsBefore);

  // Answer Q1 correctly and advance to Q2 -> scrolls to top after render
  await shell.dispatch('context-choice', { contextChoice: 'A' });
  await flushRender();
  events.length = 0;
  fakePorts.toasts.length = 0;
  assert.deepEqual(await shell.dispatch('next-context-question'), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().position, 1);
  assert.deepEqual(fakePorts.toasts, []);
  assert.deepEqual(events, ['render', 'scrollTop']);

  // Answer Q2 correctly and complete -> saves, toasts any save notice, and scrolls to top after render
  setSaveOutcome({ ok: true, blocked: false, stale: false, notice: 'Saved to cloud.' });
  await shell.dispatch('context-choice', { contextChoice: 'A' });
  await flushRender();
  events.length = 0;
  fakePorts.toasts.length = 0;
  assert.deepEqual(await shell.dispatch('next-context-question'), { handled: true });
  await flushRender();
  assert.equal(contextPractice.view().phase, 'done');
  assert.ok(getProfile().contextPractice['pack:beginner-1']);
  assert.deepEqual(fakePorts.toasts, ['Saved to cloud.']);
  assert.equal(events.at(-1), 'scrollTop');
  assert.ok(events.includes('render'));
});

test('dispatch next-context-question stays silent when completion save is stale', async () => {
  const { shell, contextPractice, fakePorts, setSaveOutcome, flushRender } = createRealContextHarness();

  await shell.dispatch('context-practice', { pack: 'pack:beginner-1' });
  await flushRender();

  // Complete Q1 and advance to Q2
  await shell.dispatch('context-choice', { contextChoice: 'A' });
  await shell.dispatch('next-context-question');
  await flushRender();

  // Answer Q2 and return a stale save outcome
  await shell.dispatch('context-choice', { contextChoice: 'A' });
  await flushRender();
  setSaveOutcome({ ok: false, blocked: false, stale: true, notice: 'Ignored stale notice' });
  fakePorts.toasts.length = 0;
  const scrollsBefore = fakePorts.scrollTops;

  assert.deepEqual(await shell.dispatch('next-context-question'), { handled: true });
  await flushRender();
  assert.deepEqual(fakePorts.toasts, []);
  assert.equal(fakePorts.scrollTops, scrollsBefore);
  assert.equal(contextPractice.view().phase, 'saving');
});

test('dispatch set-batch-size, set-daily-target, and set-review-batch-size accept only allowed Profile values', async () => {
  const { shell, profile, fakePorts, flushRender } = await createRealWorkspaceHarness({ subjects: [] });

  // Allowed values save to the real Profile Store (including 0 for unlimited/all)
  assert.deepEqual(await shell.dispatch('set-batch-size', { batch: '10' }), { handled: true });
  assert.deepEqual(await shell.dispatch('set-daily-target', { dailyTarget: '0' }), { handled: true });
  assert.deepEqual(await shell.dispatch('set-review-batch-size', { reviewBatch: '20' }), { handled: true });
  await flushRender();
  assert.equal(profile().settings.batchSize, 10);
  assert.equal(profile().settings.dailyLessonTarget, 0);
  assert.equal(profile().settings.reviewBatchSize, 20);
  assert.deepEqual(fakePorts.toasts, []);

  // Disallowed values (out-of-list numbers, floats, strings, empty string, null, booleans) are rejected without saving
  for (const bad of [0, 4, 99, -5, 3.5, '', '   ', null, undefined, false, 'abc']) {
    assert.deepEqual(await shell.dispatch('set-batch-size', { batch: bad }), { handled: true });
  }
  for (const bad of [1, 12, -1, 10.5, '', '   ', null, undefined, false, 'abc']) {
    assert.deepEqual(await shell.dispatch('set-daily-target', { dailyTarget: bad }), { handled: true });
  }
  for (const bad of [5, 15, -10, 20.5, '', '   ', null, undefined, false, 'abc']) {
    assert.deepEqual(await shell.dispatch('set-review-batch-size', { reviewBatch: bad }), { handled: true });
  }
  await flushRender();
  assert.equal(profile().settings.batchSize, 10);
  assert.equal(profile().settings.dailyLessonTarget, 0);
  assert.equal(profile().settings.reviewBatchSize, 20);
});

test('dispatch rename and set-days-studied validate input, save to Profile Store, and toast on success', async () => {
  const { shell, profile, fakePorts, flushRender } = await createRealWorkspaceHarness({ subjects: [] });
  const initialName = profile().name;

  // Blank, whitespace, or non-string names are rejected without saving or toasting
  for (const bad of ['', '   ', null, undefined, 123]) {
    assert.deepEqual(await shell.dispatch('rename', { value: bad }), { handled: true });
  }
  await flushRender();
  assert.equal(profile().name, initialName);
  assert.deepEqual(fakePorts.toasts, []);

  // Trimmed non-empty name saves and toasts
  assert.deepEqual(await shell.dispatch('rename', { value: '  Hana  ' }), { handled: true });
  await flushRender();
  assert.equal(profile().name, 'Hana');
  assert.deepEqual(fakePorts.toasts, ['Your name has been updated.']);

  // Negative, non-numeric, or blank days-studied values are rejected
  fakePorts.toasts.length = 0;
  for (const bad of ['-3', -1, '', '   ', null, undefined, false, NaN, Infinity, 'abc']) {
    assert.deepEqual(await shell.dispatch('set-days-studied', { value: bad }), { handled: true });
  }
  await flushRender();
  assert.equal(profile().daysStudied, undefined);
  assert.deepEqual(fakePorts.toasts, []);

  // Leading integer parsing (like parseInt(text, 10)): "1e2" -> 1, "12" -> 12, "0" -> 0, 42 -> 42
  assert.deepEqual(await shell.dispatch('set-days-studied', { value: '1e2' }), { handled: true });
  await flushRender();
  assert.equal(profile().daysStudied, 1);
  assert.deepEqual(fakePorts.toasts, ['Total days studied has been updated.']);

  assert.deepEqual(await shell.dispatch('set-days-studied', { value: '12' }), { handled: true });
  await flushRender();
  assert.equal(profile().daysStudied, 12);

  assert.deepEqual(await shell.dispatch('set-days-studied', { value: '0' }), { handled: true });
  await flushRender();
  assert.equal(profile().daysStudied, 0);

  assert.deepEqual(await shell.dispatch('set-days-studied', { value: 42 }), { handled: true });
  await flushRender();
  assert.equal(profile().daysStudied, 42);
  assert.equal(fakePorts.toasts.length, 4);
});

test('settings commands apply real Profile Store save outcomes (stale, ok notice, failure notice) and reject silently while busy', async () => {
  // 1. Real Profile Store over memory storage: cross-tab guest conflict -> stale (no double toast from settings)
  {
    const storage = createMemoryStorage();
    const fakePorts = createFakePorts();
    const ownerNotices = [];
    const profileStore = createProfileStore({
      storage,
      events: null,
      newProfile,
      hooks: {
        onOwnerChange: ({ notice }) => {
          if (notice) ownerNotices.push(notice);
        },
      },
    });
    await profileStore.start();
    const shell = createWorkspaceShell({
      win: createFakeBrowser().win,
      profileStore,
      ports: fakePorts.ports,
    });

    // Save once so storage is populated, then mutate storage as if another tab saved
    assert.deepEqual(await shell.dispatch('set-batch-size', { batch: '10' }), { handled: true });
    const otherTabData = JSON.parse(storage.getItem(GUEST_STORAGE_KEY));
    otherTabData.profiles[0].name = 'Other Tab';
    storage.setItem(GUEST_STORAGE_KEY, JSON.stringify(otherTabData));

    fakePorts.toasts.length = 0;
    assert.deepEqual(await shell.dispatch('rename', { value: 'This Tab' }), { handled: true });
    assert.deepEqual(fakePorts.toasts, [], 'stale settings save must not toast');
    assert.equal(ownerNotices.length, 1);
    assert.equal(profileStore.view().profile.name, 'Other Tab');
  }

  // 2. Real Profile Store with degraded storage -> ok with store notice toasts the store notice instead of default success toast
  {
    const failingStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => {},
    };
    const fakePorts = createFakePorts();
    const profileStore = createProfileStore({
      storage: failingStorage,
      events: null,
      newProfile,
    });
    await profileStore.start();
    const shell = createWorkspaceShell({
      win: createFakeBrowser().win,
      profileStore,
      ports: fakePorts.ports,
    });

    assert.deepEqual(await shell.dispatch('rename', { value: 'Sora' }), { handled: true });
    assert.equal(profileStore.view().profile.name, 'Sora');
    assert.equal(fakePorts.toasts.length, 1);
    assert.match(fakePorts.toasts[0], /Your browser could not save/);
  }

  // 3. Real Profile Store with fake cloud: busy during in-flight save rejects silently; unresolved cloud error toasts failure notice
  {
    const storage = createMemoryStorage();
    const fakePorts = createFakePorts();
    let resolveCloudSave;
    let cloudSaveCalls = 0;
    const cloudProfile = newProfile('Cloud Learner');
    const cloud = {
      isConfigured: true,
      getSession: () => ({ user: { id: 'u1', email: 'learner@example.com' } }),
      loadProfile: async () => ({ profile: structuredClone(cloudProfile), revision: 1 }),
      saveProfile: (next, revision) => {
        cloudSaveCalls++;
        return new Promise((resolve) => {
          resolveCloudSave = () => resolve({ profile: next, revision: revision + 1 });
        });
      },
    };
    const profileStore = createProfileStore({
      cloud,
      storage,
      events: null,
      newProfile,
    });
    await profileStore.start();
    const shell = createWorkspaceShell({
      win: createFakeBrowser().win,
      profileStore,
      ports: fakePorts.ports,
    });

    // Start an in-flight settings save so the real Profile Store is genuinely busy
    const pendingSave = shell.dispatch('rename', { value: 'First' });
    assert.ok(shell.busy(), 'shell must report busy while cloud save is in flight');

    // While busy, all settings commands are silently rejected without saving or toasting
    assert.deepEqual(await shell.dispatch('set-batch-size', { batch: '3' }), { handled: true, busy: true });
    assert.deepEqual(await shell.dispatch('set-daily-target', { dailyTarget: '10' }), { handled: true, busy: true });
    assert.deepEqual(await shell.dispatch('set-review-batch-size', { reviewBatch: '50' }), { handled: true, busy: true });
    assert.deepEqual(await shell.dispatch('rename', { value: 'Kai' }), { handled: true, busy: true });
    assert.deepEqual(await shell.dispatch('set-days-studied', { value: '12' }), { handled: true, busy: true });
    assert.equal(cloudSaveCalls, 1);
    assert.deepEqual(fakePorts.toasts, []);

    resolveCloudSave();
    await pendingSave;
    assert.equal(profileStore.view().profile.name, 'First');
    assert.deepEqual(fakePorts.toasts, ['Your name has been updated.']);
  }

  // 4. Real Profile Store with unresolved cloud sync error -> failure toasts store's blocked notice
  {
    const storage = createMemoryStorage();
    const fakePorts = createFakePorts();
    const cloud = {
      isConfigured: true,
      getSession: () => ({ user: { id: 'u1', email: 'learner@example.com' } }),
      loadProfile: async () => { throw new Error('Network offline'); },
      saveProfile: async () => { throw new Error('Should not save while unresolved'); },
    };
    const profileStore = createProfileStore({
      cloud,
      storage,
      events: null,
      newProfile,
    });
    await profileStore.start();
    const shell = createWorkspaceShell({
      win: createFakeBrowser().win,
      profileStore,
      ports: fakePorts.ports,
    });

    assert.deepEqual(await shell.dispatch('set-batch-size', { batch: '10' }), { handled: true });
    assert.equal(fakePorts.toasts.length, 1);
    assert.match(fakePorts.toasts[0], /Resolve cloud sync first/);
  }
});

test('dispatch export serializes a parseable Progress Backup, calls download with filename, and toasts', async () => {
  const { shell, profile, fakePorts, flushRender } = await createRealWorkspaceHarness({
    subjects: [
      { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    ],
    progress: { r1: { stage: 2, availableAt: 1_500_000 } },
  });

  await shell.dispatch('rename', { value: 'Aoi Tanaka!' });
  await shell.dispatch('set-batch-size', { batch: '10' });
  await flushRender();
  fakePorts.toasts.length = 0;

  assert.deepEqual(await shell.dispatch('export'), { handled: true });
  assert.equal(fakePorts.downloads.length, 1);

  const { filename, text } = fakePorts.downloads[0];
  const expectedDate = new Date(fakePorts.ports.clock.now()).toISOString().slice(0, 10);
  assert.equal(filename, `komorebi-Aoi-Tanaka--${expectedDate}.json`);

  const parsedDoc = JSON.parse(text);
  const restored = parseBackupDocument(parsedDoc);
  assert.deepEqual(restored, profile());
  assert.deepEqual(fakePorts.toasts, ['Your progress backup is ready.']);
});

test('dispatch reload-page leaves active session through the shell before calling reloadPage', async () => {
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
  ];
  const { shell, studySession, fakePorts, flushRender } = await createRealWorkspaceHarness({ subjects });

  // 1. Idle -> reloads directly without confirmation
  assert.deepEqual(await shell.dispatch('reload-page'), { handled: true });
  assert.deepEqual(fakePorts.confirms, []);
  assert.equal(fakePorts.reloads, 1);

  // 2. Active unfinished Lesson + declined confirmation -> keeps session and does not reload
  await shell.dispatch('lessons');
  await flushRender();
  assert.equal(studySession.view().active, true);

  fakePorts.setConfirm(false);
  assert.deepEqual(await shell.dispatch('reload-page'), { handled: true });
  assert.equal(fakePorts.confirms.length, 1);
  assert.equal(studySession.view().active, true);
  assert.equal(fakePorts.reloads, 1);

  // 3. Active unfinished Lesson + confirmed leave -> leaves session before calling reloadPage
  fakePorts.setConfirm(true);
  assert.deepEqual(await shell.dispatch('reload-page'), { handled: true });
  assert.equal(studySession.view().active, false);
  assert.equal(fakePorts.reloads, 2);
});

test('dispatch handles Cloud Account recovery commands: retry-cloud, reload-cloud, upload-guest', async () => {
  const browser = createFakeBrowser();
  const fakePorts = createFakePorts();
  let retryOutcome = { ok: false, needsAuth: true, notice: 'Sign in again.' };
  let reloadOutcome = { ok: true, notice: null };
  let uploadOutcome = { ok: true, notice: 'Your guest progress is now saved to your account.' };
  let retryCalls = 0;
  let reloadCalls = 0;
  let uploadCalls = 0;

  const profileStore = createFakeProfileStore({
    cloud: { hasPending: false },
  });
  profileStore.retry = async () => {
    retryCalls++;
    return retryOutcome;
  };
  profileStore.reload = async () => {
    reloadCalls++;
    return reloadOutcome;
  };
  profileStore.transferGuestToCloud = async () => {
    uploadCalls++;
    return uploadOutcome;
  };

  const shell = createWorkspaceShell({
    win: browser.win,
    profileStore,
    ports: fakePorts.ports,
  });

  // retry-cloud with needsAuth opens the account modal instead of toasting
  assert.deepEqual(await shell.dispatch('retry-cloud'), { handled: true });
  assert.equal(retryCalls, 1);
  assert.deepEqual(fakePorts.modals, [{ name: 'account', payload: undefined }]);
  assert.deepEqual(fakePorts.toasts, []);

  // retry-cloud without needsAuth toasts the notice when present
  retryOutcome = { ok: false, needsAuth: false, notice: 'Could not reach cloud.' };
  assert.deepEqual(await shell.dispatch('retry-cloud'), { handled: true });
  assert.equal(retryCalls, 2);
  assert.equal(fakePorts.modals.length, 1);
  assert.deepEqual(fakePorts.toasts, ['Could not reach cloud.']);

  // retry-cloud with no notice neither opens modal nor toasts
  retryOutcome = { ok: true, needsAuth: false, notice: null };
  assert.deepEqual(await shell.dispatch('retry-cloud'), { handled: true });
  assert.equal(retryCalls, 3);
  assert.equal(fakePorts.modals.length, 1);
  assert.equal(fakePorts.toasts.length, 1);

  // reload-cloud without pending changes skips confirmation, reloads, and toasts notice
  reloadOutcome = { ok: false, notice: 'Cloud reload failed.' };
  assert.deepEqual(await shell.dispatch('reload-cloud'), { handled: true });
  assert.deepEqual(fakePorts.confirms, []);
  assert.equal(reloadCalls, 1);
  assert.equal(fakePorts.toasts.at(-1), 'Cloud reload failed.');

  // reload-cloud with pending changes and declined confirmation does not reload or toast
  profileStore.setView({ cloud: { hasPending: true } });
  fakePorts.setConfirm(false);
  const toastsBeforeDecline = fakePorts.toasts.length;
  assert.deepEqual(await shell.dispatch('reload-cloud'), { handled: true });
  assert.equal(fakePorts.confirms.length, 1);
  assert.match(fakePorts.confirms[0], /discard this device’s unsynced changes/);
  assert.equal(reloadCalls, 1);
  assert.equal(fakePorts.toasts.length, toastsBeforeDecline);

  // reload-cloud with pending changes and accepted confirmation reloads and toasts notice
  fakePorts.setConfirm(true);
  reloadOutcome = { ok: true, notice: 'Cloud copy loaded.' };
  assert.deepEqual(await shell.dispatch('reload-cloud'), { handled: true });
  assert.equal(fakePorts.confirms.length, 2);
  assert.equal(reloadCalls, 2);
  assert.equal(fakePorts.toasts.at(-1), 'Cloud copy loaded.');

  // upload-guest calls transferGuestToCloud and toasts notice
  assert.deepEqual(await shell.dispatch('upload-guest'), { handled: true });
  assert.equal(uploadCalls, 1);
  assert.equal(fakePorts.toasts.at(-1), 'Your guest progress is now saved to your account.');
});

test('dispatch routes modal commands through the openModal port: account, change-password, profiles, view-subject', async () => {
  const browser = createFakeBrowser();
  const fakePorts = createFakePorts();

  const shell = createWorkspaceShell({
    win: browser.win,
    ports: fakePorts.ports,
  });

  assert.deepEqual(await shell.dispatch('account'), { handled: true });
  assert.deepEqual(await shell.dispatch('change-password'), { handled: true });
  assert.deepEqual(await shell.dispatch('profiles'), { handled: true });
  assert.deepEqual(await shell.dispatch('view-subject', { item: 'r-ground' }), { handled: true });
  // Empty or missing subject id is ignored
  assert.deepEqual(await shell.dispatch('view-subject', {}), { handled: true });
  assert.deepEqual(await shell.dispatch('view-subject', { item: '' }), { handled: true });

  assert.deepEqual(fakePorts.modals, [
    { name: 'account', payload: undefined },
    { name: 'account', payload: { mode: 'new-password' } },
    { name: 'profiles', payload: undefined },
    { name: 'subject', payload: { id: 'r-ground' } },
  ]);
});

test('dispatch routes Review Reminder commands to reviewReminder.toggle() and refresh()', async () => {
  const browser = createFakeBrowser();
  const profileStore = createFakeProfileStore();
  const fakePorts = createFakePorts();
  const calls = [];
  const reviewReminder = {
    async toggle() { calls.push('toggle'); },
    async refresh() { calls.push('refresh'); },
  };

  const shell = createWorkspaceShell({
    win: browser.win,
    profileStore,
    reviewReminder,
    ports: fakePorts.ports,
  });

  assert.deepEqual(await shell.dispatch('toggle-reminders'), { handled: true });
  assert.deepEqual(await shell.dispatch('refresh-reminders'), { handled: true });
  assert.deepEqual(calls, ['toggle', 'refresh']);

  // While busy, reminder commands are silently rejected
  profileStore.setView({ busy: true, busyMessage: 'Syncing…' });
  assert.deepEqual(await shell.dispatch('toggle-reminders'), { handled: true, busy: true });
  assert.deepEqual(await shell.dispatch('refresh-reminders'), { handled: true, busy: true });
  assert.deepEqual(calls, ['toggle', 'refresh']);
});

test('dispatch handles prev-dashboard-level and next-dashboard-level within learner bounds', async () => {
  const subjects = [
    { id: 'k1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'] },
    { id: 'k2', type: 'kanji', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
    { id: 'k3', type: 'kanji', level: 3, character: '三', meaning: 'Three', meanings: ['Three'] },
  ];
  // Learner has passed level 1 and level 2 kanji -> learnerLevel is 3
  const curriculum = createCurriculum({ subjects, availableLevels: [1, 2, 3], loadedLevels: [1, 2, 3] });
  const profileStore = createFakeProfileStore({
    profile: {
      progress: {
        k1: { stage: 5 },
        k2: { stage: 5 },
      },
    },
  });
  let renders = 0;

  const shell = createWorkspaceShell({
    win: createFakeBrowser().win,
    profileStore,
    getCurriculum: () => curriculum,
    onRender: () => { renders++; },
  });

  // Starts at default (null -> learnerLevel 3); next-dashboard-level is a no-op
  assert.deepEqual(await shell.dispatch('next-dashboard-level'), { handled: true });
  assert.equal(shell.state().dashboardLevel, null);
  assert.equal(renders, 0);

  // Step down from 3 -> 2 -> 1, then stop at minLevel (1)
  assert.deepEqual(await shell.dispatch('prev-dashboard-level'), { handled: true });
  assert.equal(shell.state().dashboardLevel, 2);
  assert.equal(renders, 1);

  assert.deepEqual(await shell.dispatch('prev-dashboard-level'), { handled: true });
  assert.equal(shell.state().dashboardLevel, 1);
  assert.equal(renders, 2);

  assert.deepEqual(await shell.dispatch('prev-dashboard-level'), { handled: true });
  assert.equal(shell.state().dashboardLevel, 1);
  assert.equal(renders, 2);

  // Step back up 1 -> 2 -> 3, then stop at learnerLevel (3)
  assert.deepEqual(await shell.dispatch('next-dashboard-level'), { handled: true });
  assert.equal(shell.state().dashboardLevel, 2);
  assert.equal(renders, 3);

  assert.deepEqual(await shell.dispatch('next-dashboard-level'), { handled: true });
  assert.equal(shell.state().dashboardLevel, 3);
  assert.equal(renders, 4);

  assert.deepEqual(await shell.dispatch('next-dashboard-level'), { handled: true });
  assert.equal(shell.state().dashboardLevel, 3);
  assert.equal(renders, 4);
});

test('dispatch handles dashboard-level within learner bounds and steps from clamped value', async () => {
  const subjects = [
    { id: 'k1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'] },
    { id: 'k2', type: 'kanji', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
    { id: 'k3', type: 'kanji', level: 3, character: '三', meaning: 'Three', meanings: ['Three'] },
  ];
  const curriculum = createCurriculum({ subjects, availableLevels: [1, 2, 3], loadedLevels: [1, 2, 3] });
  const profileStore = createFakeProfileStore({
    profile: { progress: { k1: { stage: 5 } } }, // learnerLevel is 2
  });
  let renders = 0;

  const shell = createWorkspaceShell({
    win: createFakeBrowser().win,
    profileStore,
    getCurriculum: () => curriculum,
    onRender: () => { renders++; },
  });

  // Valid level within [1, 2]
  assert.deepEqual(await shell.dispatch('dashboard-level', { value: '1' }), { handled: true });
  assert.equal(shell.state().dashboardLevel, 1);
  assert.equal(renders, 1);

  // Above learnerLevel clamps to learnerLevel (2)
  assert.deepEqual(await shell.dispatch('dashboard-level', { value: '3' }), { handled: true });
  assert.equal(shell.state().dashboardLevel, 2);
  assert.equal(renders, 2);

  // Below minLevel clamps to minLevel (1)
  assert.deepEqual(await shell.dispatch('dashboard-level', { value: '0' }), { handled: true });
  assert.equal(shell.state().dashboardLevel, 1);
  assert.equal(renders, 3);

  // Invalid payload is ignored
  assert.deepEqual(await shell.dispatch('dashboard-level', { value: 'abc' }), { handled: true });
  assert.equal(shell.state().dashboardLevel, 1);
  assert.equal(renders, 3);

  // Stepping from an out-of-range raw dashboardLevel uses the clamped value
  shell.setDashboardLevel(0, { silent: true });
  assert.deepEqual(await shell.dispatch('next-dashboard-level'), { handled: true });
  assert.equal(shell.state().dashboardLevel, 2);

  shell.setDashboardLevel(5, { silent: true });
  assert.deepEqual(await shell.dispatch('prev-dashboard-level'), { handled: true });
  assert.equal(shell.state().dashboardLevel, 1);
});

test('shell.snapshot returns plain data without store or session handles and feeds projectWorkspace', () => {
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'k1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'], readings: ['いち'] },
  ];
  const curriculum = createCurriculum({ subjects, availableLevels: [1], loadedLevels: [1] });
  const profile = newProfile('Aki');
  const profileStore = createFakeProfileStore({ mode: 'guest', profile });
  const studySession = createFakeSession({ active: false, resumableReview: { remainingCount: 2 } });
  const contextCatalog = { totalPacks: 1, completedCount: 0, packs: [{ id: 'p1', title: 'Pack 1', label: 'L1' }] };
  const contextPractice = {
    ...createFakeSession({ active: false }),
    catalog: () => contextCatalog,
  };

  const reminderView = {
    message: 'Reminders are on for this device.',
    canEnable: true,
    enabled: true,
    pending: false,
    error: null,
  };
  const reviewReminder = {
    view: () => ({ ...reminderView }),
    refresh: () => {},
    toggle: () => {},
  };

  const shell = createWorkspaceShell({
    win: createFakeBrowser().win,
    profileStore,
    studySession,
    contextPractice,
    reviewReminder,
    getCurriculum: () => curriculum,
    libraryPageSize: 24,
  });

  const snap = shell.snapshot({ now, draftAnswer: 'いち' });
  assert.equal(snap.curriculum, curriculum);
  assert.deepEqual(snap.profileView, profileStore.view());
  assert.equal(typeof snap.profileView.setView, 'undefined');
  assert.equal(typeof snap.studySession.start, 'undefined');
  assert.equal(typeof snap.studySession.view, 'undefined');
  assert.equal(typeof snap.contextPractice.open, 'undefined');
  assert.equal(typeof snap.contextPractice.catalog, 'undefined');
  assert.equal(typeof snap.reviewReminder.toggle, 'undefined');
  assert.deepEqual(snap.studySession, { active: false, resumableReview: { remainingCount: 2 } });
  assert.deepEqual(snap.contextPractice, { active: false });
  assert.deepEqual(snap.contextCatalog, contextCatalog);
  assert.deepEqual(snap.reviewReminder, reminderView);
  assert.equal(snap.busy, null);
  assert.equal(snap.shell.view, 'dashboard');
  assert.equal(snap.shell.libraryPageSize, 24);
  assert.equal(snap.now, now);
  assert.equal(snap.draftAnswer, 'いち');

  studySession.setView({ active: true, busy: true });
  assert.deepEqual(shell.snapshot({ now }).busy, { message: 'Saving your progress…' });

  const projected = projectWorkspace(snap);
  assert.equal(projected.screen, 'dashboard');
  assert.equal(projected.props.selectedLevel, 1);
  assert.deepEqual(projected.props.resumableReview, { remainingCount: 2 });
  assert.deepEqual(projected.props.contextCatalog, contextCatalog);
});

test('dispatch import-backup delegates to profileStore and toasts failures or cloud success without double-toasting guest success', async () => {
  let mode = 'guest';
  let nextOutcome = { ok: true, notice: 'Imported guest profile.' };
  const importedFiles = [];
  const { ports, toasts } = createFakePorts();
  const profileStore = {
    view: () => ({ mode, profile: newProfile('Aki'), busy: false, capabilities: { canSave: true } }),
    async importBackup(file) {
      importedFiles.push(file);
      return nextOutcome;
    },
  };
  const shell = createWorkspaceShell({
    win: createFakeBrowser().win,
    profileStore,
    ports,
  });

  // Missing file is a no-op
  assert.deepEqual(await shell.dispatch('import-backup', { file: null }), { handled: true });
  assert.equal(importedFiles.length, 0);

  // Guest success does not toast (owner-change hook announces it)
  const fileA = { name: 'backup.json' };
  assert.deepEqual(await shell.dispatch('import-backup', { file: fileA }), { handled: true });
  assert.deepEqual(importedFiles, [fileA]);
  assert.deepEqual(toasts, []);

  // Guest failure toasts the error notice
  nextOutcome = { ok: false, notice: 'Invalid backup file.' };
  assert.deepEqual(await shell.dispatch('import-backup', { file: fileA }), { handled: true });
  assert.deepEqual(toasts, ['Invalid backup file.']);

  // Cloud success toasts the confirmation notice
  mode = 'cloud';
  nextOutcome = { ok: true, notice: 'Imported into your cloud account.' };
  assert.deepEqual(await shell.dispatch('import-backup', { file: fileA }), { handled: true });
  assert.deepEqual(toasts, ['Invalid backup file.', 'Imported into your cloud account.']);
});

test('Workspace Shell refreshes Review Reminder on owner change only when on Settings, and refreshes on later Settings entry', () => {
  let refreshes = 0;
  const reviewReminder = { refresh() { refreshes++; } };
  const studySession = createFakeSession({ active: true, mode: 'lesson', phase: 'learn' });
  const contextPractice = createFakeSession();
  const shell = createWorkspaceShell({
    win: createFakeBrowser({ hash: '#dashboard' }).win,
    studySession,
    contextPractice,
    reviewReminder,
  });

  shell.init();
  assert.equal(refreshes, 0);

  // Owner change on Dashboard tears down sessions but does not refresh Review Reminder
  shell.handleOwnerChange();
  assert.equal(studySession.view().active, false);
  assert.equal(refreshes, 0);

  // Owner change on Library also does not refresh
  shell.go('library');
  shell.handleOwnerChange();
  assert.equal(refreshes, 0);

  // Entering Settings afterwards refreshes Review Reminder
  shell.go('settings');
  assert.equal(refreshes, 1);

  // Owner change while on Settings refreshes Review Reminder
  shell.handleOwnerChange();
  assert.equal(refreshes, 2);
});

test('Owner change while not on Settings makes no service-worker call through real Review Reminder', async () => {
  let registerCalls = 0;
  let getRegistrationCalls = 0;
  const reg = {
    active: {},
    pushManager: {
      async getSubscription() { return null; },
    },
  };
  const fakeWin = {
    isSecureContext: true,
    PushManager: function PushManager() {},
    Notification: { permission: 'default' },
  };
  const fakeNav = {
    serviceWorker: {
      async register() { registerCalls++; return reg; },
      async getRegistration() { getRegistrationCalls++; return reg; },
      ready: Promise.resolve(reg),
    },
  };
  const fakeCloud = {
    getSession: () => ({ user: { id: 'user-1' } }),
    listPushSubscriptions: async () => [],
  };

  const reviewReminder = createReviewNotifications({
    cloud: fakeCloud,
    publicKey: 'BMRlYAei4SQEIt6y5WAxmmyNzHVvl-rhnCtpErI8unJefvSiNnd_JZ1vNhwO8CDhLyZFMZZkFQY6vBKF5mkD8kI',
    win: fakeWin,
    nav: fakeNav,
  });

  const shell = createWorkspaceShell({
    win: createFakeBrowser({ hash: '#dashboard' }).win,
    reviewReminder,
  });

  shell.init();
  shell.handleOwnerChange();
  await Promise.resolve();
  assert.equal(registerCalls, 0);
  assert.equal(getRegistrationCalls, 0);

  // Entering Settings afterwards refreshes and registers the service worker
  shell.go('settings');
  await Promise.resolve();
  assert.equal(registerCalls, 1);
});
