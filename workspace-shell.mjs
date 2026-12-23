import {
  BATCH_SIZES,
  DAILY_LESSON_TARGETS,
  REVIEW_BATCH_SIZES,
  serializeBackup,
} from './profile.mjs';
import { clampDashboardLevel } from './workspace-projection.mjs';

/**
 * DOM-free Workspace Shell coordinator.
 * Owns:
 * - routing and view state (URL hash, view, filter, search, dashboard/library level, pagination);
 * - the leave guard (session mutual exclusion, leave confirmation, beforeunload);
 * - the mobile quiz viewport;
 * - coalesced render scheduling;
 * - busy aggregation;
 * - the `dispatch` command table (Study Session, Practice in Context, settings,
 *   Progress Backup export and import, Cloud Account recovery, modal requests,
 *   and Review Reminder);
 * - injected browser ports;
 * - `snapshot()` for Workspace Projection.
 */

export const VIEWS = Object.freeze(['dashboard', 'library', 'guide', 'settings']);

export const LEAVE_MESSAGE = 'Leave this session? Completed review items are saved. An unfinished lesson batch or review item will need to be repeated.';
export const REVIEW_LEAVE_CONFIRM = 'Leave this review session? Your progress is saved and you can resume anytime from the dashboard.';
export const REVIEW_LEAVE_TOAST = 'Review session saved. Tap Resume on your dashboard whenever you’re ready.';

export function viewFromHash(hash = '') {
  const name = String(hash || '').replace(/^#\/?/, '');
  return VIEWS.includes(name) ? name : null;
}

/**
 * Keep the quiz inside the visible area when a phone keyboard opens.
 * Clamps height to >= 160px and top offset to >= 0px.
 */
export function quizViewport(viewport, windowHeight) {
  return {
    height: Math.max(160, viewport?.height || windowHeight || 0),
    top: Math.max(0, viewport?.offsetTop || 0),
  };
}

export function installQuizViewport(win = globalThis.window, doc = globalThis.document) {
  let frame;
  const apply = () => {
    const box = quizViewport(win?.visualViewport, win?.innerHeight);
    const root = doc?.documentElement?.style;
    root?.setProperty('--quiz-viewport-height', `${box.height}px`);
    root?.setProperty('--quiz-viewport-top', `${box.top}px`);
  };
  const update = () => {
    apply();
    win?.cancelAnimationFrame?.(frame);
    frame = win?.requestAnimationFrame?.(apply);
  };
  win?.visualViewport?.addEventListener?.('resize', update);
  win?.visualViewport?.addEventListener?.('scroll', update);
  win?.addEventListener?.('resize', update);
  doc?.addEventListener?.('focusin', update);
  doc?.addEventListener?.('focusout', update);
  update();

  const dispose = () => {
    win?.cancelAnimationFrame?.(frame);
    win?.visualViewport?.removeEventListener?.('resize', update);
    win?.visualViewport?.removeEventListener?.('scroll', update);
    win?.removeEventListener?.('resize', update);
    doc?.removeEventListener?.('focusin', update);
    doc?.removeEventListener?.('focusout', update);
  };

  return { update, dispose };
}

/**
 * Coalesces any number of render notifications in one tick into a single
 * microtask render, and runs registered afterRender callbacks after it.
 */
export function createRenderScheduler(render) {
  let scheduled = false;
  let afterCallbacks = [];

  function flush() {
    scheduled = false;
    const callbacks = afterCallbacks;
    afterCallbacks = [];
    render?.();
    for (const fn of callbacks) {
      fn();
    }
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
  }

  function afterRender(fn) {
    if (typeof fn !== 'function') return;
    if (scheduled) {
      afterCallbacks.push(fn);
    } else {
      fn();
    }
  }

  return { schedule, afterRender };
}

const DEFAULT_BUSY_MESSAGE = 'Saving your progress…';
const MILESTONE_DISMISS_MS = 3000;

const DEFAULT_CLOCK = Object.freeze({
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout?.(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout?.(id),
});

export function createWorkspaceShell({
  win = null,
  profileStore = null,
  studySession = null,
  contextPractice = null,
  reviewReminder = null,
  curriculum = null,
  getCurriculum = null,
  ports = {},
  isReady = () => true,
  onRender = () => {},
  afterRender = (fn) => fn?.(),
  libraryPageSize = 48,
} = {}) {
  const history = win?.history || null;
  const location = win?.location || { pathname: '/', search: '', hash: '', href: '/' };
  const toast = ports?.toast || (() => {});
  const confirm = ports?.confirm || (() => true);
  const focus = ports?.focus || (() => {});
  const showRetry = ports?.showRetry || (() => {});
  const dismissRetry = ports?.dismissRetry || (() => {});
  const scrollTop = ports?.scrollTop || (() => {});
  const openModal = ports?.openModal || (() => {});
  const closeModal = ports?.closeModal || (() => {});
  const download = ports?.download || (() => {});
  const reloadPage = ports?.reloadPage || (() => {});
  const clock = {
    now: ports?.clock?.now || DEFAULT_CLOCK.now,
    setTimeout: ports?.clock?.setTimeout || DEFAULT_CLOCK.setTimeout,
    clearTimeout: ports?.clock?.clearTimeout || DEFAULT_CLOCK.clearTimeout,
  };
  const currentCurriculum = () => (typeof getCurriculum === 'function' ? getCurriculum() : curriculum);
  const requestFocus = (selector, options) => afterRender(() => focus(selector, options));
  const requestScrollTop = () => afterRender(() => scrollTop());
  let milestoneTimer = null;
  let view = 'dashboard';
  let filter = 'radical';
  let search = '';
  let dashboardLevel = null;
  let libraryLevel = null;
  let libraryPage = 0;

  const urlForView = (v) => `${location?.pathname || '/'}${location?.search || ''}${v === 'dashboard' ? '' : `#${v}`}`;

  function historyCall(method, data, url) {
    try {
      history?.[method]?.(data, '', url);
    } catch {}
  }

  function activeStudyView() {
    const v = studySession?.view?.();
    return v?.active ? v : null;
  }

  function activeContextView() {
    const v = contextPractice?.view?.();
    return v?.active ? v : null;
  }

  function busy() {
    const pv = profileStore?.view?.();
    const sv = activeStudyView();
    const cv = activeContextView();
    if (!pv?.busy && !sv?.busy && !cv?.busy) return null;
    const message = (pv?.busy && pv.busyMessage)
      || (cv?.busy && cv.busyMessage)
      || DEFAULT_BUSY_MESSAGE;
    return { message };
  }

  function clearMilestoneTimer() {
    if (milestoneTimer !== null) {
      clock.clearTimeout(milestoneTimer);
      milestoneTimer = null;
    }
  }

  function notifyLevelUnlocked(level) {
    if (level) {
      toast(`Level ${level} is unlocked. New lessons are ready to grow.`);
    }
  }

  function teardownStudySession() {
    clearMilestoneTimer();
    studySession?.leave?.({ force: true });
  }

  function teardownAllSessions() {
    teardownStudySession();
    contextPractice?.leave?.({ force: true });
  }

  function handleOwnerChange() {
    teardownAllSessions();
    dashboardLevel = null;
    if (view === 'settings') {
      reviewReminder?.refresh?.();
    }
  }

  function hasUnfinishedSession() {
    const sv = activeStudyView();
    const cv = activeContextView();
    return Boolean((sv && sv.phase !== 'done') || (cv && cv.phase !== 'done'));
  }

  function leaveSession() {
    if (busy()) return false;
    const sv = activeStudyView();
    if (sv) {
      if (sv.phase === 'done') return true;
      if (sv.mode === 'review') {
        studySession?.checkpoint?.();
        const ok = Boolean(confirm(REVIEW_LEAVE_CONFIRM));
        if (ok) toast(REVIEW_LEAVE_TOAST);
        return ok;
      }
      return Boolean(confirm(LEAVE_MESSAGE));
    }
    const cv = activeContextView();
    if (!cv || cv.phase === 'done') return true;
    return Boolean(confirm(LEAVE_MESSAGE));
  }

  function pushSessionHistory() {
    if (history?.state?.session) historyCall('replaceState', { view, session: true }, urlForView(view));
    else historyCall('pushState', { view, session: true }, urlForView(view));
  }

  function state() {
    return { view, filter, search, dashboardLevel, libraryLevel, libraryPage };
  }

  function snapshot({ now = clock.now(), draftAnswer = '' } = {}) {
    const profileView = profileStore?.view?.() || null;
    const profile = profileView?.profile || null;
    return {
      curriculum: currentCurriculum(),
      profileView,
      shell: { ...state(), libraryPageSize },
      studySession: studySession?.view?.() || null,
      contextPractice: contextPractice?.view?.() || null,
      contextCatalog: profile && contextPractice?.catalog ? contextPractice.catalog(profile) : null,
      reviewReminder: reviewReminder?.view?.() || null,
      busy: busy(),
      now,
      draftAnswer: String(draftAnswer ?? ''),
    };
  }

  function init() {
    const startView = viewFromHash(location?.hash);
    view = startView || 'dashboard';
    const url = startView || !location?.hash ? urlForView(view) : (location?.href || urlForView(view));
    historyCall('replaceState', { view }, url);
    if (view === 'settings') reviewReminder?.refresh?.();
    return state();
  }

  function setView(next, { fromSession = false } = {}) {
    const prevView = view;
    const target = VIEWS.includes(next) ? next : 'dashboard';
    if (view === 'library' && target !== 'library') {
      search = '';
      libraryPage = 0;
    }
    view = target;
    if (view === 'dashboard' && filter === 'all') {
      filter = 'radical';
    }
    if (view === 'settings' && (prevView !== 'settings' || fromSession)) {
      reviewReminder?.refresh?.();
    }
    return state();
  }

  function setFilter(nextFilter) {
    filter = nextFilter;
    libraryPage = 0;
    onRender();
    return state();
  }

  function setSearch(nextSearch) {
    search = String(nextSearch ?? '');
    libraryPage = 0;
    onRender();
    return state();
  }

  function setDashboardLevel(level, { silent = false } = {}) {
    dashboardLevel = level;
    if (!silent) onRender();
    return state();
  }

  function setLibraryLevel(level, { silent = false } = {}) {
    libraryLevel = level;
    libraryPage = 0;
    if (!silent) onRender();
    return state();
  }

  function clampLibraryPage(totalSubjects) {
    const pages = Math.max(1, Math.ceil((Number(totalSubjects) || 0) / libraryPageSize));
    if (libraryPage >= pages) libraryPage = pages - 1;
    if (libraryPage < 0) libraryPage = 0;
    return { page: libraryPage, pages };
  }

  function setLibraryPage(page, totalSubjects) {
    libraryPage = Math.max(0, Number(page) || 0);
    if (totalSubjects !== undefined) clampLibraryPage(totalSubjects);
    onRender();
    return libraryPage;
  }

  function stepLibraryPage(delta, totalSubjects) {
    return setLibraryPage(libraryPage + (Number(delta) || 0), totalSubjects);
  }

  function go(next) {
    const target = VIEWS.includes(next) ? next : 'dashboard';
    if (!leaveSession()) return false;
    const fromSession = Boolean(history?.state?.session);
    teardownAllSessions();
    if (fromSession) historyCall('replaceState', { view: target }, urlForView(target));
    else if (target !== view) historyCall('pushState', { view: target }, urlForView(target));
    setView(target, { fromSession });
    onRender();
    requestScrollTop();
    return true;
  }

  function canBeginSession() {
    if (busy()) return false;
    const caps = profileStore?.view?.()?.capabilities;
    if (caps && caps.canSave === false) {
      if (caps.saveBlockedNotice) toast(caps.saveBlockedNotice);
      return false;
    }
    return true;
  }

  function finishSessionStart(outcome) {
    pushSessionHistory();
    onRender();
    requestScrollTop();
    return outcome;
  }

  function restoreViewAfterFailedStart(hadActiveSession) {
    if (!hadActiveSession) return;
    if (history?.state?.session) historyCall('replaceState', { view }, urlForView(view));
    onRender();
  }

  function startStudySession(startOptions) {
    if (!canBeginSession()) return { ok: false, blocked: true };
    if (startOptions?.mode === 'placement' && !leaveSession()) {
      return { ok: false, cancelled: true };
    }
    const hadActiveSession = Boolean(activeStudyView() || activeContextView());
    teardownAllSessions();
    const outcome = studySession?.start?.(startOptions);
    if (outcome?.notice) toast(outcome.notice);
    if (!outcome?.ok) {
      restoreViewAfterFailedStart(hadActiveSession);
      return outcome || { ok: false };
    }
    return finishSessionStart(outcome);
  }

  async function startContextPractice(packId) {
    if (!canBeginSession()) return { ok: false, blocked: true };
    if (hasUnfinishedSession() && !leaveSession()) {
      return { ok: false, cancelled: true };
    }
    const hadActiveSession = Boolean(activeStudyView() || activeContextView());
    teardownStudySession();
    const outcome = await contextPractice?.open?.(packId);
    if (outcome?.stale) return outcome;
    if (!outcome?.ok) {
      if (outcome?.notice) toast(outcome.notice);
      restoreViewAfterFailedStart(hadActiveSession);
      return outcome || { ok: false };
    }
    return finishSessionStart(outcome);
  }

  function handlePopState(event) {
    if (!isReady()) return false;
    const stateView = VIEWS.includes(event?.state?.view) ? event.state.view : null;
    const target = stateView || viewFromHash(location?.hash) || 'dashboard';
    const sv = activeStudyView();
    const cv = activeContextView();
    if (busy() || !leaveSession()) {
      historyCall('pushState', (sv || cv) ? { view, session: true } : { view }, urlForView(view));
      return false;
    }
    const fromSession = Boolean(sv || cv);
    teardownAllSessions();
    closeModal();
    setView(target, { fromSession });
    onRender();
    requestScrollTop();
    return true;
  }

  function handleBeforeUnload(event) {
    const sv = activeStudyView();
    if (sv?.mode === 'review' && sv.phase !== 'done') {
      studySession?.checkpoint?.();
    }
    if (hasUnfinishedSession()) {
      event?.preventDefault?.();
      if (event && typeof event === 'object') event.returnValue = '';
      return true;
    }
    return false;
  }

  function install() {
    win?.addEventListener?.('popstate', handlePopState);
    win?.addEventListener?.('beforeunload', handleBeforeUnload);
    return function dispose() {
      win?.removeEventListener?.('popstate', handlePopState);
      win?.removeEventListener?.('beforeunload', handleBeforeUnload);
    };
  }

  function librarySubjects() {
    const curr = currentCurriculum();
    if (!curr) return [];
    const p = profileStore?.view?.()?.profile;
    const lvl = libraryLevel ?? (p ? curr.learnerLevel(p) : null);
    return curr.subjects.filter((subject) => lvl === 'all' || lvl == null || subject.level === lvl);
  }

  function stepLesson(target) {
    if (activeStudyView() && studySession?.stepLesson?.(target)?.ok) {
      requestScrollTop();
    }
  }

  function dashboardBoundsFor(requestedLevel = dashboardLevel) {
    const activeCurriculum = currentCurriculum();
    const profile = profileStore?.view?.()?.profile;
    if (!activeCurriculum || !profile) return null;
    const learnerLevel = activeCurriculum.learnerLevel(profile);
    return { learnerLevel, ...clampDashboardLevel(requestedLevel, activeCurriculum, learnerLevel) };
  }

  function stepDashboardLevel(delta) {
    const bounds = dashboardBoundsFor();
    if (!bounds) return;
    const nextLevel = bounds.selectedLevel + delta;
    if (nextLevel >= bounds.minLevel && nextLevel <= bounds.learnerLevel) {
      setDashboardLevel(nextLevel);
    }
  }

  function parseNumberPayload(payload, key = 'value') {
    const raw = payload?.[key];
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'string' && raw.trim() !== '') return Number(raw);
    return NaN;
  }

  async function saveSettingsUpdate(updater, successMessage) {
    const out = await profileStore?.save?.(updater);
    if (!out || out.stale) return;
    if (out.ok) {
      if (out.notice) toast(out.notice);
      else if (successMessage) toast(successMessage);
    } else if (out.notice) {
      toast(out.notice);
    }
  }

  async function setAllowedSetting(payload, key, allowed, field) {
    const value = parseNumberPayload(payload, key);
    if (!allowed.includes(value)) return;
    await saveSettingsUpdate((p) => ({ ...p, settings: { ...p.settings, [field]: value } }));
  }

  async function submitStudyAnswer({ answer = '', unknown = false } = {}) {
    dismissRetry();
    clearMilestoneTimer();
    const sv = activeStudyView();
    if (!sv || sv.phase !== 'quiz' || (sv.feedback && !sv.feedback.retry)) return;
    const trimmed = String(answer ?? '').trim();
    const outcome = await studySession?.submitAnswer?.({ answer: trimmed, unknown });
    if (!outcome) return;
    if (outcome.retry) {
      const message = outcome.view?.feedback?.message || outcome.notice || 'Try again.';
      afterRender(() => showRetry(message));
      return;
    }
    if (!outcome.ok) {
      if (outcome.notice) toast(outcome.notice);
      return;
    }
    notifyLevelUnlocked(outcome.levelUnlocked);
    if (outcome.milestone || outcome.view?.milestone) {
      milestoneTimer = clock.setTimeout(() => {
        milestoneTimer = null;
        if (activeStudyView()?.milestone) {
          studySession?.dismissMilestone?.();
        }
      }, MILESTONE_DISMISS_MS);
    }
    requestFocus('[data-action="continue-answer"]');
  }

  const returnToDashboard = () => {
    go('dashboard');
  };
  const startReviews = () => {
    startStudySession({ mode: 'review' });
  };

  /**
   * Command -> payload table (one payload shape per command):
   * - Markup actions and data-* click bindings receive the element's dataset object:
   *   nav: { nav }
   *   set-filter: { filter }
   *   library-page: { page }
   *   context-practice: { pack }
   *   lesson-jump: { lessonJump }
   *   mark-known: { item }
   *   view-subject: { item }
   *   context-choice: { contextChoice }
   *   context-word-help: { wordIndex }
   *   set-batch-size: { batch }
   *   set-daily-target: { dailyTarget }
   *   set-review-batch-size: { reviewBatch }
   * - Form and input bindings receive { value }:
   *   search, library-level, dashboard-level, submit-answer, rename, set-days-studied
   * - File import receives { file }:
   *   import-backup
   * - All other commands take no payload.
   */
  const commands = {
    nav(payload) {
      go(payload?.nav);
    },
    'set-filter'(payload) {
      setFilter(payload?.filter);
    },
    search(payload) {
      setSearch(payload?.value ?? '');
      requestFocus('#search');
    },
    'library-page'(payload) {
      const dir = payload?.page;
      const delta = dir === 'next' ? 1 : dir === 'prev' ? -1 : 0;
      if (!delta) return;
      stepLibraryPage(delta);
      requestFocus(`[data-page="${dir}"]`);
    },
    'library-level'(payload) {
      if (payload?.value === 'all') {
        setLibraryLevel('all');
        requestFocus('#library-level');
        return;
      }
      const level = parseNumberPayload(payload, 'value');
      if (Number.isInteger(level) && level >= 1) {
        setLibraryLevel(level);
        requestFocus('#library-level');
      }
    },
    lessons() {
      startStudySession({ mode: 'lesson' });
    },
    reviews: startReviews,
    'resume-reviews': startReviews,
    placement() {
      startStudySession({ mode: 'placement' });
    },
    practice() {
      startStudySession({
        mode: 'practice',
        subjects: librarySubjects(),
        filter,
        query: search,
        limit: 10,
      });
    },
    async 'context-practice'(payload) {
      await startContextPractice(payload?.pack);
    },
    finish: returnToDashboard,
    'exit-session': returnToDashboard,
    'toggle-wrapup'() {
      if (activeStudyView()?.mode !== 'review') return;
      const out = studySession?.toggleWrapUp?.();
      if (out?.ok && out.notice) toast(out.notice);
    },
    'next-lesson'() {
      stepLesson('next');
    },
    'previous-lesson'() {
      stepLesson('prev');
    },
    'lesson-jump'(payload) {
      const idx = parseNumberPayload(payload, 'lessonJump');
      if (!Number.isNaN(idx)) stepLesson(idx);
    },
    'toggle-info'() {
      if (activeStudyView()) studySession?.toggleInfo?.();
    },
    async 'submit-answer'(payload) {
      await submitStudyAnswer({ answer: payload?.value ?? '', unknown: false });
    },
    async 'dont-know'() {
      await submitStudyAnswer({ answer: '', unknown: true });
    },
    async 'continue-answer'() {
      if (!activeStudyView()) return;
      clearMilestoneTimer();
      const out = await studySession?.continueAnswer?.();
      if (!out) return;
      notifyLevelUnlocked(out.levelUnlocked);
      if (!out.ok && out.notice) toast(out.notice);
    },
    'dismiss-levelup'() {
      clearMilestoneTimer();
      if (activeStudyView()) studySession?.dismissMilestone?.();
    },
    async 'mark-known'(payload) {
      const subjectId = payload?.item;
      const curr = currentCurriculum();
      const subject = subjectId ? curr?.get?.(subjectId) : null;
      const p = profileStore?.view?.()?.profile;
      if (!subject || !p) return;
      if (curr.statusOf(subject, p, clock.now()).passed) {
        toast('Already at Guru or higher.');
        return;
      }
      const ok = confirm(`Mark “${subject.meaning}” as Guru I? You’ll skip early Apprentice waits. Dependents can unlock. Later reviews stay on the light schedule (not burned).`);
      if (!ok) return;
      const outcome = await studySession?.markKnown?.(subjectId);
      if (!outcome || outcome.stale) return;
      if (!outcome.ok) {
        if (outcome.notice) toast(outcome.notice);
        return;
      }
      if (outcome.sessionEmptied) {
        closeModal();
        go('dashboard');
      } else {
        closeModal('subject');
      }
      if (outcome.notice) toast(outcome.notice);
      notifyLevelUnlocked(outcome.levelUnlocked);
    },
    async 'graduate-level'() {
      const sv = activeStudyView();
      const candidates = sv?.completion?.graduateCandidates;
      const level = sv?.completion?.graduateLevel;
      if (!candidates?.length) return;
      const ok = confirm(`Also mark ${candidates.length} more unlocked subject${candidates.length === 1 ? '' : 's'} on Level ${level} as Guru I?`);
      if (!ok) return;
      const out = await studySession?.graduatePlacement?.();
      if (!out || out.stale) return;
      if (out.notice) toast(out.notice);
      notifyLevelUnlocked(out.levelUnlocked);
    },
    'context-choice'(payload) {
      const choiceId = payload?.contextChoice;
      if (!choiceId) return;
      const out = contextPractice?.choose?.(choiceId);
      if (out?.ok) {
        const cv = activeContextView();
        if (cv?.canAdvance) {
          requestFocus('[data-action="next-context-question"]', { preventScroll: true });
        } else if (cv?.canStartFollowUp) {
          requestFocus('[data-action="start-context-followup"]', { preventScroll: true });
        }
      }
    },
    'start-context-followup'() {
      if (contextPractice?.startFollowUp?.()?.ok) {
        requestScrollTop();
      }
    },
    'toggle-context-reading'() {
      contextPractice?.toggleReading?.();
    },
    'context-word-help'(payload) {
      const idx = parseNumberPayload(payload, 'wordIndex');
      if (!Number.isNaN(idx)) contextPractice?.setWordHelp?.(idx);
    },
    'close-context-word-help'() {
      contextPractice?.setWordHelp?.(null);
    },
    async 'next-context-question'() {
      const out = await contextPractice?.next?.();
      if (!out || out.stale) return;
      if (out.notice) toast(out.notice);
      if (out.advanced || out.completed) requestScrollTop();
    },
    async 'set-batch-size'(payload) {
      await setAllowedSetting(payload, 'batch', BATCH_SIZES, 'batchSize');
    },
    async 'set-daily-target'(payload) {
      await setAllowedSetting(payload, 'dailyTarget', DAILY_LESSON_TARGETS, 'dailyLessonTarget');
    },
    async 'set-review-batch-size'(payload) {
      await setAllowedSetting(payload, 'reviewBatch', REVIEW_BATCH_SIZES, 'reviewBatchSize');
    },
    async rename(payload) {
      const name = typeof payload?.value === 'string' ? payload.value.trim() : '';
      if (!name) return;
      await saveSettingsUpdate((p) => ({ ...p, name }), 'Your name has been updated.');
    },
    async 'set-days-studied'(payload) {
      const days = parseNumberPayload(payload, 'value');
      if (!Number.isInteger(days) || days < 0) return;
      await saveSettingsUpdate((p) => ({ ...p, daysStudied: days }), 'Total days studied has been updated.');
    },
    export() {
      const p = profileStore?.view?.()?.profile;
      if (!p) return;
      const exportedAt = new Date(clock.now()).toISOString();
      const safeName = String(p.name || 'learner').replace(/[^a-z0-9_-]/gi, '-');
      download(`komorebi-${safeName}-${exportedAt.slice(0, 10)}.json`, serializeBackup(p, { exportedAt }));
      toast('Your progress backup is ready.');
    },
    async 'import-backup'(payload) {
      const file = payload?.file;
      if (!file) return;
      const out = await profileStore?.importBackup?.(file);
      if (!out) return;
      if (out.notice && (!out.ok || profileStore?.view?.()?.mode === 'cloud')) {
        toast(out.notice);
      }
    },
    'reload-page'() {
      if (!leaveSession()) return;
      teardownAllSessions();
      reloadPage();
    },
    async 'retry-cloud'() {
      const out = await profileStore?.retry?.();
      if (!out) return;
      if (out.needsAuth) openModal('account');
      else if (out.notice) toast(out.notice);
    },
    async 'reload-cloud'() {
      const hasPending = Boolean(profileStore?.view?.()?.cloud?.hasPending);
      if (hasPending && !confirm('Load the latest cloud copy and discard this device’s unsynced changes? Export a backup first if you want to keep both.')) {
        return;
      }
      const out = await profileStore?.reload?.();
      if (out?.notice) toast(out.notice);
    },
    async 'upload-guest'() {
      const out = await profileStore?.transferGuestToCloud?.();
      if (out?.notice) toast(out.notice);
    },
    account() {
      openModal('account');
    },
    'change-password'() {
      openModal('account', { mode: 'new-password' });
    },
    profiles() {
      openModal('profiles');
    },
    'view-subject'(payload) {
      const id = payload?.item;
      if (id) openModal('subject', { id });
    },
    async 'toggle-reminders'() {
      await reviewReminder?.toggle?.();
    },
    async 'refresh-reminders'() {
      await reviewReminder?.refresh?.();
    },
    'prev-dashboard-level'() {
      stepDashboardLevel(-1);
    },
    'next-dashboard-level'() {
      stepDashboardLevel(1);
    },
    'dashboard-level'(payload) {
      const requested = parseNumberPayload(payload, 'value');
      if (!Number.isInteger(requested)) return;
      const bounds = dashboardBoundsFor(requested);
      if (bounds) setDashboardLevel(bounds.selectedLevel);
    },
  };

  const BUSY_EXEMPT_COMMANDS = new Set(['search']);

  async function dispatch(command, payload) {
    const handler = Object.prototype.hasOwnProperty.call(commands, command) ? commands[command] : null;
    if (!handler) return { handled: false };
    if (busy() && !BUSY_EXEMPT_COMMANDS.has(command)) return { handled: true, busy: true };
    await handler(payload);
    return { handled: true };
  }

  return {
    state,
    snapshot,
    busy,
    dispatch,
    init,
    setFilter,
    setSearch,
    setDashboardLevel,
    setLibraryLevel,
    clampLibraryPage,
    setLibraryPage,
    stepLibraryPage,
    activeStudyView,
    activeContextView,
    handleOwnerChange,
    leaveSession,
    go,
    startStudySession,
    startContextPractice,
    handlePopState,
    install,
  };
}
