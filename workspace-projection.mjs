/**
 * Pure, DOM-free Workspace Projection.
 * Turns a plain-data snapshot assembled by the Workspace Shell (`shell.snapshot`)
 * into screen props, workspace chrome, body classes, and busy-cover state.
 * Holds no module handles and never mutates its input snapshot.
 */

import {
  stats,
  matchesSearch,
  levelProgress,
  dailyLessonPacing,
  srsTiers,
  reviewForecast,
  studyHabitMilestones,
  daysStudiedOf,
} from './engine.mjs';
import {
  batchSizeOf,
  dailyLessonTargetOf,
  reviewBatchSizeOf,
  unknownProgressIds,
} from './profile.mjs';

const EMPTY_GRAMMAR_PACK_CATALOG = Object.freeze({ totalPacks: 0, completedCount: 0, packs: [] });

function clampDashboardLevel(requestedLevel, curriculum, learnerLevel) {
  const availableLevels = (curriculum.availableLevels.length ? curriculum.availableLevels : [learnerLevel])
    .filter((level) => level <= learnerLevel);
  const minLevel = availableLevels[0] || 1;
  const selectedLevel = requestedLevel == null || !Number.isFinite(requestedLevel)
    ? learnerLevel
    : Math.min(learnerLevel, Math.max(minLevel, requestedLevel));
  return { availableLevels, minLevel, selectedLevel };
}

function projectStudySession(snapshot, activeStudy) {
  const { curriculum, now } = snapshot;
  const profile = snapshot.profileView?.profile;
  const preserveDraft = !activeStudy.feedback || Boolean(activeStudy.feedback.retry);
  const draftAnswer = preserveDraft ? String(snapshot.draftAnswer ?? '') : '';
  const canMarkKnown = activeStudy.phase === 'learn' && activeStudy.item
    ? !curriculum.statusOf(activeStudy.item, profile, now).passed
    : false;
  const nextGrammarPack = activeStudy.phase === 'done' && activeStudy.mode === 'review'
    ? (snapshot.grammarPackCatalog?.nextPack ?? null)
    : null;
  return {
    screen: 'study-session',
    props: {
      studyView: activeStudy,
      draftAnswer,
      canMarkKnown,
      nextGrammarPack,
    },
  };
}

function projectDashboard(snapshot, learnerLevel, summaryStats) {
  const { curriculum, now } = snapshot;
  const profile = snapshot.profileView?.profile;
  const shellState = snapshot.shell || {};
  const { availableLevels, minLevel, selectedLevel } = clampDashboardLevel(
    shellState.dashboardLevel,
    curriculum,
    learnerLevel,
  );
  const prevDashboardLevel = selectedLevel > minLevel ? selectedLevel - 1 : null;
  const nextDashboardLevel = selectedLevel < learnerLevel ? selectedLevel + 1 : null;
  const filter = shellState.filter === 'all' ? 'radical' : (shellState.filter || 'radical');
  const subjects = curriculum.subjects
    .filter((subject) => subject.level === selectedLevel && subject.type === filter)
    .map((subject) => ({ subject, status: curriculum.statusOf(subject, profile, now) }));

  return {
    screen: 'dashboard',
    props: {
      selectedLevel,
      learnerLevel,
      availableLevels,
      prevDashboardLevel,
      nextDashboardLevel,
      nextLevel: curriculum.nextLevelAfter(selectedLevel) ?? null,
      failedLevels: curriculum.failedLevels,
      filter,
      stats: summaryStats,
      levelProgress: levelProgress(curriculum.subjects, profile, selectedLevel),
      dailyPacing: dailyLessonPacing(profile, summaryStats, now),
      srsTiers: srsTiers(summaryStats),
      forecast: reviewForecast(profile, now),
      milestones: studyHabitMilestones(profile, now),
      subjects,
      resumableReview: snapshot.studySession?.resumableReview ?? null,
      contextCatalog: snapshot.grammarPackCatalog || EMPTY_GRAMMAR_PACK_CATALOG,
      grammarStatus: snapshot.grammarStatus ?? null,
      now,
    },
  };
}

function projectStudyLibrary(snapshot, learnerLevel) {
  const { curriculum, now } = snapshot;
  const profile = snapshot.profileView?.profile;
  const shellState = snapshot.shell || {};
  const availableLevels = curriculum.availableLevels;
  const requestedLevel = shellState.libraryLevel;
  let selectedLevel = requestedLevel ?? learnerLevel;
  if (
    requestedLevel != null
    && requestedLevel !== 'all'
    && availableLevels.length
    && !availableLevels.includes(requestedLevel)
  ) {
    selectedLevel = learnerLevel;
  }
  const filter = shellState.filter || 'radical';
  const search = String(shellState.search ?? '');
  const filtered = curriculum.subjects.filter((subject) => (
    (selectedLevel === 'all' || subject.level === selectedLevel)
    && (filter === 'all' || subject.type === filter)
    && matchesSearch(subject, search)
  ));
  const pageSize = Math.max(1, Math.trunc(shellState.libraryPageSize) || 1);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const rawPage = Number.isFinite(shellState.libraryPage) ? Math.trunc(shellState.libraryPage) : 0;
  const page = Math.min(pages - 1, Math.max(0, rawPage));
  const prevPage = page > 0 ? page - 1 : null;
  const nextPage = page < pages - 1 ? page + 1 : null;
  const start = page * pageSize;
  const shown = filtered.slice(start, start + pageSize);

  return {
    screen: 'library',
    props: {
      page,
      prevPage,
      nextPage,
      pageSize,
      totalSubjects: curriculum.counts.total,
      filteredCount: filtered.length,
      loadedLevelsCount: curriculum.loadedLevels.length || 1,
      availableLevels,
      failedLevels: curriculum.failedLevels,
      selectedLevel,
      learnerLevel,
      filter,
      search,
      subjects: shown.map((subject) => ({ subject, status: curriculum.statusOf(subject, profile, now) })),
    },
  };
}

function projectSettings(snapshot) {
  const { curriculum } = snapshot;
  const profileView = snapshot.profileView;
  const profile = profileView?.profile;
  return {
    screen: 'settings',
    props: {
      profileName: profile?.name || '',
      daysStudied: daysStudiedOf(profile),
      batchSize: batchSizeOf(profile),
      dailyLessonTarget: dailyLessonTargetOf(profile),
      reviewBatchSize: reviewBatchSizeOf(profile),
      inCloud: profileView?.mode === 'cloud',
      cloudEmail: profileView?.cloud?.email || '',
      cloudError: Boolean(profileView?.cloud?.error),
      unknownCount: unknownProgressIds(profile, curriculum.knownIds).length,
      counts: curriculum.counts,
      loadedLevels: curriculum.loadedLevels,
      reviewReminder: snapshot.reviewReminder ?? undefined,
    },
  };
}

export function projectWorkspace(snapshot) {
  const { curriculum, now } = snapshot;
  const profileView = snapshot.profileView;
  const profile = profileView?.profile;
  const view = snapshot?.shell?.view || 'dashboard';
  const activeStudy = snapshot?.studySession?.active ? snapshot.studySession : null;
  const activeContext = !activeStudy && snapshot?.contextPractice?.active ? snapshot.contextPractice : null;
  const learnerLevel = curriculum.learnerLevel(profile);
  const summaryStats = stats(curriculum.subjects, profile, now, { maxLevel: learnerLevel });

  let projected;
  if (activeStudy) {
    projected = projectStudySession(snapshot, activeStudy);
  } else if (activeContext) {
    projected = { screen: 'context-practice', props: { contextView: activeContext } };
  } else if (view === 'dashboard') {
    projected = projectDashboard(snapshot, learnerLevel, summaryStats);
  } else if (view === 'library') {
    projected = projectStudyLibrary(snapshot, learnerLevel);
  } else if (view === 'guide') {
    projected = { screen: 'guide', props: {} };
  } else {
    projected = projectSettings(snapshot);
  }

  return {
    ...projected,
    chrome: {
      view,
      studyMode: activeStudy?.mode || null,
      contextActive: Boolean(activeContext),
      dueReviews: summaryStats.reviews,
      level: learnerLevel,
      profileName: profile?.name || '',
      account: profileView || {},
      failedLevels: curriculum.failedLevels,
    },
    bodyClasses: {
      'quiz-active': Boolean(activeStudy && activeStudy.phase === 'quiz'),
      'review-active': Boolean(activeStudy && activeStudy.mode === 'review' && activeStudy.phase === 'quiz'),
      'lesson-active': Boolean(activeStudy && activeStudy.mode === 'lesson' && activeStudy.phase !== 'done'),
    },
    busy: snapshot?.busy ? { message: String(snapshot.busy.message ?? '') } : null,
  };
}
