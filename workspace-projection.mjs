import {
  stats,
  matchesSearch,
  levelProgress,
  dailyLessonPacing,
  srsTiers,
  reviewForecast,
  studyHabitMilestones,
} from './engine.mjs';

const DEFAULT_LIBRARY_PAGE_SIZE = 48;
const EMPTY_CONTEXT_CATALOG = Object.freeze({ totalPacks: 0, completedCount: 0, packs: [] });

export function clampDashboardLevel(requestedLevel, curriculum, learnerLevel) {
  const availableLevels = (curriculum.availableLevels.length ? curriculum.availableLevels : [learnerLevel])
    .filter((level) => level <= learnerLevel);
  const minLevel = availableLevels[0] || 1;
  const selectedLevel = requestedLevel == null || !Number.isFinite(requestedLevel)
    ? learnerLevel
    : Math.min(learnerLevel, Math.max(minLevel, requestedLevel));
  return { availableLevels, minLevel, selectedLevel };
}

function projectDashboard(snapshot) {
  const { curriculum, now } = snapshot;
  const profile = snapshot.profileView?.profile;
  const shellState = snapshot.shell || {};
  const learnerLevel = curriculum.learnerLevel(profile);
  const { availableLevels, selectedLevel } = clampDashboardLevel(
    shellState.dashboardLevel,
    curriculum,
    learnerLevel,
  );
  const filter = shellState.filter === 'all' ? 'radical' : (shellState.filter || 'radical');
  const summaryStats = stats(curriculum.subjects, profile, now, { maxLevel: learnerLevel });
  const subjects = curriculum.subjects
    .filter((subject) => subject.level === selectedLevel && subject.type === filter)
    .map((subject) => ({ subject, status: curriculum.statusOf(subject, profile, now) }));

  return {
    screen: 'dashboard',
    props: {
      selectedLevel,
      learnerLevel,
      availableLevels,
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
      contextCatalog: snapshot.contextCatalog || EMPTY_CONTEXT_CATALOG,
      now,
    },
  };
}

function projectStudyLibrary(snapshot) {
  const { curriculum, now } = snapshot;
  const profile = snapshot.profileView?.profile;
  const shellState = snapshot.shell || {};
  const learnerLevel = curriculum.learnerLevel(profile);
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
  const rawPageSize = shellState.libraryPageSize ?? DEFAULT_LIBRARY_PAGE_SIZE;
  const pageSize = Number.isInteger(rawPageSize) && rawPageSize > 0 ? rawPageSize : DEFAULT_LIBRARY_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const rawPage = Number.isFinite(shellState.libraryPage) ? Math.trunc(shellState.libraryPage) : 0;
  const page = Math.min(pages - 1, Math.max(0, rawPage));
  const start = page * pageSize;
  const shown = filtered.slice(start, start + pageSize);

  return {
    screen: 'library',
    props: {
      page,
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

export function projectWorkspace(snapshot) {
  const view = snapshot?.shell?.view || 'dashboard';
  if (view === 'dashboard') {
    return projectDashboard(snapshot);
  }
  if (view === 'library') {
    return projectStudyLibrary(snapshot);
  }
  return { screen: view, props: null };
}
