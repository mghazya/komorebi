import { createReviewNotifications } from './notifications.mjs';
import { PUSH_PUBLIC_KEY } from './push-config.mjs';
import { newProfile, statusFor, stats, toHiragana, matchesSearch, learnerLevel, levelProgress, hasPassed, daysStudiedOf, reviewForecast, studyHabitMilestones, dailyLessonPacing, srsTiers } from './engine.mjs';
import { createWorkspaceShell, installQuizViewport, renderPreservingAnswer } from './workspace-shell.mjs';
import { createProfileStore, batchSizeOf, reviewBatchSizeOf, dailyLessonTargetOf, unknownProgressIds, serializeBackup } from './profile.mjs';
import { loadCurriculum, sanitizeSvg, svgDataUrl } from './curriculum.mjs';
import { createStudySession } from './study-session.mjs';
import {
  esc,
  renderSubjectDetails,
} from './subject-view.mjs';
import { createContextPractice } from './context.mjs';
import { emptyGrammar, summarizeGrammarStatus } from './grammar.mjs';
import { icon, glyph as renderSubjectGlyph, renderContextSession, renderStudySession, renderDashboard, renderStudyLibrary, renderGuide, renderSettings, renderWorkspaceShell, renderGuestProfilesModal, renderCloudAccountModal } from './app-view.mjs';

import { createCloudClient, MIN_PASSWORD_LENGTH } from './cloud.mjs';
import { CLOUD_CONFIG } from './config.js';
const cloud = createCloudClient(CLOUD_CONFIG);
const reviewNotifications = createReviewNotifications({cloud,publicKey:PUSH_PUBLIC_KEY});
let notificationPanelEpoch = 0;
const profileStore = createProfileStore({
  cloud,
  storage: typeof localStorage !== 'undefined' ? localStorage : undefined,
  events: typeof window !== 'undefined' ? window : undefined,
  cleanupNotifications: () => (PUSH_PUBLIC_KEY ? reviewNotifications.cleanupForSignOut() : { ok: true }),
  newProfile,
  canBackgroundRefresh: () => !activeStudyView() && !activeContextView(),
  redirectTo: () => (typeof location !== 'undefined' ? location.origin + location.pathname : ''),
  hooks: {
    onChange: () => {
      syncBusyCover();
      if (ready) render();
    },
    onOwnerChange: ({ reason, notice }) => {
      shell.resetAllSessions();
      if (reason === 'external-auth' || reason === 'external-guest') {
        const modal = $('#modal');
        if (modal?.open) modal.close();
      }
      if (ready) render();
      if (notice) toast(notice);
    },
  },
});
const $ = (s, root = document) => root.querySelector(s);
let items = [], itemsById = new Map(), curriculum = null, ready = false, toastTimer;
const LIBRARY_PAGE_SIZE = 48;
const images = new Map(); // sanitized radical SVGs: path -> data URL (null when unavailable)
const profile = () => profileStore.view().profile;
const getItem = id => itemsById.get(id);
const levelOptions = () => ({ levels: curriculum?.availableLevels || [], loadedLevels: curriculum?.loadedLevels || [] });
const currentLevel = (p = profile()) => learnerLevel(items, p, levelOptions());
const ctx = (p = profile()) => ({ maxLevel: currentLevel(p) });
const statusOf = (item, p = profile()) => statusFor(item, p, Date.now(), ctx(p));
const nextLevelAfter = level => (curriculum?.availableLevels || []).find(l => l > level);
const studySession = createStudySession({
  getItems: () => items,
  getItem: (id) => getItem(id),
  getProfile: () => profile(),
  saveProfile: profileStore.save,
  getLevelOptions: () => levelOptions(),
  reviewStore: typeof localStorage !== 'undefined' ? localStorage : undefined,
  onChange: () => { syncBusyCover(); if (ready) render(); },
  now: () => Date.now(),
  random: () => Math.random(),
});
const contextPractice = createContextPractice({
  getProfile: () => profile(),
  saveProfile: profileStore.save,
  getItem: (id) => getItem(id),
  onChange: () => { if (ready) render(); },
  onBusy: () => syncBusyCover(),
  now: () => Date.now(),
});
let milestoneTimer = null;
function clearMilestoneTimer() {
  if (milestoneTimer) {
    clearTimeout(milestoneTimer);
    milestoneTimer = null;
  }
}
const shell = createWorkspaceShell({
  win: typeof window !== 'undefined' ? window : null,
  studySession,
  contextPractice,
  isBusy: () => isBusy(),
  canStartSession: () => canStartSession(),
  isReady: () => ready,
  onRender: () => render(),
  onToast: (message) => toast(message),
  onCloseModal: () => {
    const modal = $('#modal');
    if (modal?.open) modal.close();
  },
  onTeardownStudy: () => clearMilestoneTimer(),
  libraryPageSize: LIBRARY_PAGE_SIZE,
});
const activeStudyView = () => shell.activeStudyView();
const activeContextView = () => shell.activeContextView();
function notifyLevelUnlocked(level) {
  if (level) {
    setTimeout(() => toast(`Level ${level} is unlocked. New lessons are ready to grow.`), 0);
  }
}
const resolveImage = (path) => images.get(path) ?? null;
const glyph = (item, alt = 'radical image') => renderSubjectGlyph(item, alt, { resolveImage });
const prettyDate = timestamp => new Date(timestamp).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
function toast(message) { $('#toast').textContent = message; $('#toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4500); }
const isBusy = () => profileStore.view().busy || Boolean(activeStudyView()?.busy) || Boolean(activeContextView()?.busy);
const busyMessageOf = () => profileStore.view().busyMessage || activeContextView()?.busyMessage || 'Saving your progress…';
function syncBusyCover() {
  if (typeof document === 'undefined') return;
  const active = isBusy();
  document.querySelector('.busy-cover')?.remove();
  if (active) {
    const el = document.createElement('div');
    el.className = 'busy-cover';
    el.setAttribute('role', 'status');
    el.innerHTML = `<span>${esc(busyMessageOf())}</span>`;
    document.body.appendChild(el);
  }
}
async function saveSettingsUpdate(updater, successMessage) {
  const out = await profileStore.save(updater);
  if (out.ok) {
    render();
    if (out.notice) toast(out.notice);
    else if (successMessage) toast(successMessage);
  } else if (out.notice) {
    toast(out.notice);
  }
}
function readLocalGrammarStatus(pv, p, now) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const userId = pv?.mode === 'cloud' ? cloud.getSession()?.user?.id : null;
    const owner = userId ? `account:${userId}` : `guest:${p?.id || 'grammar-pilot'}`;
    const raw = localStorage.getItem(`komorebi.grammar.v1:${owner}`);
    if (!raw) return summarizeGrammarStatus(emptyGrammar(), now);
    const parsed = JSON.parse(raw);
    return summarizeGrammarStatus(parsed, now);
  } catch {
    return null;
  }
}

function render() {
  const sv = activeStudyView();
  const cv = activeContextView();
  const isReviewing = Boolean(sv && sv.mode === 'review' && sv.phase === 'quiz');
  const isLesson = Boolean(sv && sv.mode === 'lesson' && sv.phase !== 'done');
  document.body.classList.toggle('quiz-active', Boolean(sv && sv.phase === 'quiz'));
  document.body.classList.toggle('review-active', isReviewing);
  document.body.classList.toggle('lesson-active', isLesson);
  const now = Date.now();
  const pv=profileStore.view(), p=pv.profile, s=stats(items,p,now,ctx(p));
  const prevAns = typeof document !== 'undefined' ? document.getElementById('answer') : null;
  const activeQid = sv?.item?.id;
  const activeQkind = sv?.kind;
  const matchesActiveAnswer = Boolean(prevAns && activeQid && prevAns.dataset.qid === activeQid && prevAns.dataset.qkind === activeQkind);
  const prevPos = matchesActiveAnswer ? prevAns.selectionStart : null;
  const draftAnswer = matchesActiveAnswer && (!sv.feedback || sv.feedback.retry) ? (prevAns.value || '') : '';
  const nextGrammarPack = sv?.phase === 'done' && sv.mode === 'review' ? contextPractice.catalog(p).nextPack : null;
  const { view, filter, dashboardLevel } = shell.state();
  let mainContent = '';
  if (sv) {
    mainContent = renderStudySession(sv, { draftAnswer, nextGrammarPack, resolveSubject: getItem, resolveImage, canMarkKnown: sv.phase === 'learn' ? !hasPassed(p.progress[sv.item.id]) : false });
  } else if (cv) {
    mainContent = renderContextSession(cv, { resolveImage });
  } else if (view === 'dashboard') {
    const level = currentLevel(p);
    const availableLevels = (curriculum?.availableLevels || [level]).filter((l) => l <= level);
    const minLevel = availableLevels[0] || 1;
    let selectedLevel = dashboardLevel;
    if (selectedLevel == null || selectedLevel > level || selectedLevel < minLevel) {
      selectedLevel = level;
      shell.setDashboardLevel(level);
    }
    const filteredSubjects = items.filter((subject) => subject.level === selectedLevel && subject.type === filter);
    mainContent = renderDashboard({
      selectedLevel,
      learnerLevel: level,
      availableLevels,
      nextLevel: nextLevelAfter(selectedLevel),
      failedLevels: curriculum?.failedLevels || [],
      filter,
      stats: s,
      levelProgress: levelProgress(items, p, selectedLevel),
      dailyPacing: dailyLessonPacing(p, s, now),
      srsTiers: srsTiers(s),
      forecast: reviewForecast(p, now),
      milestones: studyHabitMilestones(p, now),
      subjects: filteredSubjects,
      resumableReview: studySession.view().resumableReview,
      contextCatalog: contextPractice.catalog(p),
      grammarStatus: readLocalGrammarStatus(pv, p, now),
      now,
    }, {
      resolveImage,
      resolveStatus: (subject) => statusOf(subject, p),
    });
  } else if (view === 'library') {
    mainContent = library();
  } else if (view === 'guide') {
    mainContent = renderGuide();
  } else {
    mainContent = renderSettings({
      profileName: p.name,
      daysStudied: daysStudiedOf(p),
      batchSize: batchSizeOf(p),
      dailyLessonTarget: dailyLessonTargetOf(p),
      reviewBatchSize: reviewBatchSizeOf(p),
      inCloud: pv.mode === 'cloud',
      cloudEmail: pv.cloud.email || '',
      cloudError: Boolean(pv.cloud.error),
      unknownCount: curriculum ? unknownProgressIds(p, curriculum.knownIds).length : 0,
      counts: curriculum?.counts || { radical: 0, kanji: 0, vocabulary: 0 },
      loadedLevels: curriculum?.loadedLevels || [],
    });
  }
 $('#app').innerHTML = renderWorkspaceShell({
   view,
   studyMode: sv?.mode || null,
   contextActive: Boolean(cv),
   dueReviews: s.reviews,
   level: currentLevel(p),
   profileName: p.name,
   account: pv,
   failedLevels: curriculum?.failedLevels || [],
   mainContent,
 });
 bind();
 if ($('#notification-settings')) mountNotificationSettings();
 if(sv?.phase==='quiz' && (!sv.feedback || sv.feedback.retry)) {
  requestAnimationFrame(()=>{
   const ans = $('#answer');
   if (ans) {
    ans.focus({preventScroll:true});
    if (prevPos !== null) {
      try { ans.setSelectionRange(prevPos, prevPos); } catch {}
    }
   }
  });
 }
}
function libraryItems() {
 const lvl=shell.state().libraryLevel??currentLevel();
 return items.filter(i=>(lvl==='all'||i.level===lvl));
}
function library() {
 const currentProfile = profile();
 const learner = currentLevel(currentProfile);
 const availableLevels = curriculum?.availableLevels || [];
 let { libraryLevel, filter, search } = shell.state();
 if (libraryLevel !== null && libraryLevel !== 'all' && availableLevels.length && !availableLevels.includes(libraryLevel)) {
  libraryLevel = learner;
  shell.setLibraryLevel(learner);
 }
 const selectedLevel = libraryLevel ?? learner;
 const filtered = libraryItems().filter((subject) => (filter === 'all' || subject.type === filter) && matchesSearch(subject, search));
 const { page } = shell.clampLibraryPage(filtered.length);
 const start = page * LIBRARY_PAGE_SIZE;
 const shown = filtered.slice(start, start + LIBRARY_PAGE_SIZE);
 return renderStudyLibrary({
  page,
  pageSize: LIBRARY_PAGE_SIZE,
  totalSubjects: curriculum?.counts.total ?? items.length,
  filteredCount: filtered.length,
  loadedLevelsCount: curriculum?.loadedLevels.length || 1,
  availableLevels,
  failedLevels: curriculum?.failedLevels || [],
  selectedLevel,
  learnerLevel: learner,
  filter,
  search,
  subjects: shown.map((subject) => ({ subject, status: statusOf(subject, currentProfile) })),
 }, { resolveImage });
}
function subjectDetails(item, context='detail') {
  return renderSubjectDetails(item, {
    context,
    status: context === 'detail' ? statusOf(item) : null,
    canMarkKnown: !hasPassed(profile().progress[item.id]) && !activeContextView(),
    resolveSubject: getItem,
    glyph,
    formatDate: prettyDate,
  });
}
function openSubject(id) {
  const item=getItem(id); if(!item)return;
  const modal=$('#modal');modal.className='subject-dialog';modal.innerHTML=`<button class="modal-close" data-close aria-label="Close subject">${icon('close')}</button><span id="modal-title" class="sr-only">${esc(item.meaning)} details</span>${subjectDetails(item)}`;modal.showModal(); $('[data-close]',modal).onclick=()=>modal.close();
  modal.querySelectorAll('[data-action="mark-known"]').forEach(b=>b.onclick=async()=>{const id=b.dataset.item;if(id)await markKnown(id);});
  modal.querySelectorAll('[data-action="view-subject"]').forEach(b=>b.onclick=()=>{const id=b.dataset.item;if(id)openSubject(id);});
}
function openProfiles() {
 const pv = profileStore.view();
 if (pv.mode === 'cloud' || pv.cloud.signedIn) { openAccount(); return; }
 const modal=$('#modal');modal.className='profiles-dialog';modal.innerHTML=renderGuestProfilesModal({profiles:pv.guest.profiles,activeId:pv.guest.activeId});modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();
 $('#guest-signin').onclick=()=>{modal.close();openAccount();};
 modal.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>{if(!shell.leaveSession())return;const out=profileStore.selectGuest(b.dataset.profile);if(out.ok){modal.close();}else if(out.notice){toast(out.notice);}});
 $('#add-profile',modal).onsubmit=e=>{e.preventDefault();if(!shell.leaveSession())return;const name=$('#new-name').value.trim();if(!name)return;const out=profileStore.createGuest(name);if(out.ok){modal.close();toast(out.notice||`Welcome, ${name}. Your journey starts here.`);}else if(out.notice){toast(out.notice);}};
}

async function markKnown(itemId) {
  const item = getItem(itemId);
  if (!item) return;
  if (hasPassed(profile().progress[item.id])) { toast('Already at Guru or higher.'); return; }
  const ok = window.confirm(`Mark “${item.meaning}” as Guru I? You’ll skip early Apprentice waits. Dependents can unlock. Later reviews stay on the light schedule (not burned).`);
  if (!ok) return;
  const outcome = await studySession.markKnown(itemId);
  if (outcome.stale) return;
  if (!outcome.ok) {
    if (outcome.notice) toast(outcome.notice);
    return;
  }
  notifyLevelUnlocked(outcome.levelUnlocked);
  if (outcome.sessionEmptied) {
    if ($('#modal').open) $('#modal').close();
    shell.go('dashboard');
    if (outcome.notice) toast(outcome.notice);
    return;
  }
  if ($('#modal').open && $('#modal').classList.contains('subject-dialog')) $('#modal').close();
  render();
  if (outcome.notice) toast(outcome.notice);
}

async function graduatePlacementLevel() {
  const sv = activeStudyView();
  const candidates = sv?.completion?.graduateCandidates;
  const level = sv?.completion?.graduateLevel;
  if (!candidates?.length) return;
  if (!window.confirm(`Also mark ${candidates.length} more unlocked subject${candidates.length === 1 ? '' : 's'} on Level ${level} as Guru I?`)) return;
  const out = await studySession.graduatePlacement();
  notifyLevelUnlocked(out.levelUnlocked);
  if (out.ok) render();
  if (out.notice) toast(out.notice);
}

function canStartSession() {
  if (isBusy()) return false;
  const pv = profileStore.view();
  if (pv.mode === 'cloud' && (pv.cloud.error || pv.cloud.placeholder)) {
    toast('Resolve cloud sync first so your progress can be saved safely.');
    return false;
  }
  return true;
}

function beginFreePractice() {
 const { filter, search } = shell.state();
 shell.startStudySession({
  mode: 'practice',
  items: libraryItems(),
  filter,
  query: search,
  limit: 10,
 });
}
async function submitStudyAnswer(unknown = false) {
 dismissRetryTooltip();
 clearMilestoneTimer();
 const sv = activeStudyView();
 if (!sv || sv.phase !== 'quiz' || (sv.feedback && !sv.feedback.retry)) return;
 const inputEl = $('#answer');
 const answer = (inputEl ? inputEl.value : '').trim();
 const outcome = await studySession.submitAnswer({ answer, unknown });
 if (outcome.retry) {
  showRetryTooltip(outcome.view.feedback?.message || outcome.notice || 'Try again.');
  return;
 }
 if (!outcome.ok) {
  if (outcome.notice) toast(outcome.notice);
  return;
 }
 notifyLevelUnlocked(outcome.levelUnlocked);
 render();
 if (outcome.milestone || outcome.view.milestone) {
  milestoneTimer = setTimeout(() => {
   milestoneTimer = null;
   if (activeStudyView()?.milestone) {
    studySession.dismissMilestone();
    $('.levelup-tooltip')?.remove();
   }
  }, 3000);
 }
 requestAnimationFrame(() => $('[data-action="continue-answer"]')?.focus());
}

function showRetryTooltip(message) {
  const inputEl = $('#answer');
  if (!inputEl) return;
  $('#retry-tooltip')?.remove();
  inputEl.classList.remove('shake');
  void inputEl.offsetWidth;
  inputEl.classList.add('shake', 'is-retry');
  const tip = document.createElement('div');
  tip.id = 'retry-tooltip';
  tip.className = 'retry-tooltip';
  tip.setAttribute('role', 'status');
  tip.innerHTML = `<span>${esc(message)}</span>`;
  const parent = inputEl.closest('#answer-form') || inputEl.parentNode;
  const kanaPreview = $('#kana-preview');
  if (kanaPreview && kanaPreview.parentNode === parent) {
    kanaPreview.after(tip);
  } else {
    inputEl.after(tip);
  }
  inputEl.focus({ preventScroll: true });
}

function dismissRetryTooltip() {
  $('#retry-tooltip')?.remove();
  const inputEl = $('#answer');
  if (inputEl) {
    inputEl.classList.remove('shake', 'is-retry');
  }
}

function exportProgress(){const blob=new Blob([serializeBackup(profile())],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`komorebi-${profile().name.replace(/[^a-z0-9_-]/gi,'-')}-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Your progress backup is ready.');}
async function importProgress(file) {
  if (!file) return;
  const out = await profileStore.importBackup(file);
  if (out.notice && (!out.ok || profileStore.view().mode === 'cloud')) {
    toast(out.notice);
  }
}
function dismissLevelUp(){
 clearMilestoneTimer();
 if(activeStudyView()){studySession.dismissMilestone();}
 $('.levelup-tooltip')?.remove();
}
function bind(){
 document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>shell.go(b.dataset.nav));
 $('.brand').onclick=e=>{e.preventDefault();shell.go('dashboard');};
 $('.skip-link').onclick=e=>{e.preventDefault();const main=$('#main');main.focus();main.scrollIntoView({block:'start'});};
 document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{shell.setFilter(b.dataset.filter);render();});
 document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{shell.stepLibraryPage(b.dataset.page==='next'?1:-1);render();$('.library-count')?.scrollIntoView({block:'nearest'});$(`[data-page="${b.dataset.page}"]`)?.focus();});
 if($('#library-level'))$('#library-level').onchange=e=>{shell.setLibraryLevel(e.target.value==='all'?'all':Number(e.target.value));render();$('#library-level').focus();};
 document.querySelectorAll('[data-item]').forEach(b=>b.onclick=()=>openSubject(b.dataset.item));
 document.querySelectorAll('[data-batch]').forEach(b=>b.onclick=()=>saveSettingsUpdate(p=>({...p,settings:{...p.settings,batchSize:Number(b.dataset.batch)}})));
 document.querySelectorAll('[data-daily-target]').forEach(b=>b.onclick=()=>saveSettingsUpdate(p=>({...p,settings:{...p.settings,dailyLessonTarget:Number(b.dataset.dailyTarget)}})));
 document.querySelectorAll('[data-review-batch]').forEach(b=>b.onclick=()=>saveSettingsUpdate(p=>({...p,settings:{...p.settings,reviewBatchSize:Number(b.dataset.reviewBatch)}})));
 document.querySelectorAll('[data-action]').forEach(b=>b.onclick=async()=>{
  const action=b.dataset.action;
  const sv=activeStudyView();
  if(isBusy())return;
  if(action==='toggle-wrapup'){
   if(sv?.mode==='review'){
    const out=studySession.toggleWrapUp();
    if(out.ok){
     if(out.notice)toast(out.notice);
     renderPreservingAnswer(()=>$('#answer'),render);
    }
    return;
   }
  }
  if(action==='account')openAccount();
  if(action==='change-password')openAccount('new-password');
  if(action==='retry-cloud'){const out=await profileStore.retry();if(out.needsAuth)openAccount();else if(out.notice)toast(out.notice);}
  if(action==='reload-cloud')await confirmAndReloadCloud();
  if(action==='upload-guest'){const out=await profileStore.transferGuestToCloud();if(out.notice)toast(out.notice);}
  if(action==='profiles')openProfiles();
  if(action==='lessons'){shell.startStudySession({mode:'lesson'});return;}
  if(action==='resume-reviews'||action==='reviews'){shell.startStudySession({mode:'review'});return;}
  if(action==='view-subject'){
   const id=b.dataset.item;
   if(id)openSubject(id);
   return;
  }
  if(action==='practice'){beginFreePractice();return;}
  if(action==='placement'){shell.startStudySession({mode:'placement'});return;}
  if(action==='context-practice'){await shell.startContextPractice(b.dataset.pack);return;}
  if(action==='start-context-followup'){if(contextPractice.startFollowUp().ok)window.scrollTo(0,0);return;}
  if(action==='toggle-context-reading'){contextPractice.toggleReading();return;}
  if(action==='context-word-help'){
    const idx = Number(b.dataset.wordIndex);
    if (!Number.isNaN(idx)) contextPractice.setWordHelp(idx);
    return;
  }
  if(action==='close-context-word-help'){
    contextPractice.setWordHelp(null);
    return;
  }
  if(action==='next-context-question'){
    const out = await contextPractice.next();
    if (out.stale) return;
    if (out.notice) toast(out.notice);
    if (out.advanced || out.completed) window.scrollTo(0, 0);
    return;
  }
  if(action==='mark-known'){const id=b.dataset.item;if(id)await markKnown(id);}
  if(action==='graduate-level')await graduatePlacementLevel();
  if(action==='export')exportProgress();
  if(action==='reload-page'&&shell.leaveSession())location.reload();
  if(action==='next-lesson'){if(sv&&studySession.stepLesson('next').ok){render();window.scrollTo(0,0);}return;}
  if(action==='previous-lesson'){if(sv&&studySession.stepLesson('prev').ok){render();window.scrollTo(0,0);}return;}
  if(action==='toggle-info'){if(sv&&studySession.toggleInfo().ok)render();return;}
  if(action==='dismiss-levelup')dismissLevelUp();
  if(action==='continue-answer'){if(sv){clearMilestoneTimer();const out=await studySession.continueAnswer();notifyLevelUnlocked(out.levelUnlocked);if(out.ok)render();else if(out.notice)toast(out.notice);}return;}
  if(action==='dont-know'){if(sv)await submitStudyAnswer(true);return;}
  if(action==='prev-dashboard-level'){
   const userLvl=currentLevel(profile());
   const avail=(curriculum?.availableLevels||[userLvl]).filter(l=>l<=userLvl);
   const minLvl=avail[0]||1;
   const cur=shell.state().dashboardLevel||userLvl;
   if(cur>minLvl){shell.setDashboardLevel(cur-1);render();}
   return;
  }
  if(action==='next-dashboard-level'){
   const userLvl=currentLevel(profile());
   const cur=shell.state().dashboardLevel||userLvl;
   if(cur<userLvl){shell.setDashboardLevel(cur+1);render();}
   return;
  }
  if(action==='finish'||action==='exit-session'){shell.go('dashboard');}
 });
 if($('#dashboard-level-select'))$('#dashboard-level-select').onchange=e=>{
  const val=Number(e.target.value);
  if(!Number.isNaN(val)){shell.setDashboardLevel(val);render();}
 };
 document.querySelectorAll('[data-lesson-jump]').forEach(b=>{
  b.onclick=()=>{
   const idx=Number(b.dataset.lessonJump);
   if(!Number.isNaN(idx)&&studySession.stepLesson(idx).ok){
    render();window.scrollTo(0,0);
   }
  };
 });
 document.querySelectorAll('[data-context-choice]').forEach(b=>{
  b.onclick=()=>{
   const choiceId=b.dataset.contextChoice;
   if(!choiceId)return;
   const out=contextPractice.choose(choiceId);
   if(out.ok){
    requestAnimationFrame(()=>{
     const cv=activeContextView();
     if(cv?.canAdvance){
      $('[data-action="next-context-question"]')?.focus({preventScroll:true});
     }else if(cv?.canStartFollowUp){
      $('[data-action="start-context-followup"]')?.focus({preventScroll:true});
     }
    });
   }
  };
 });
 if($('#answer-form'))$('#answer-form').onsubmit=e=>{e.preventDefault();submitStudyAnswer();};
 if($('#answer'))$('#answer').addEventListener('input',dismissRetryTooltip);
 const activeKind = activeStudyView()?.kind;
 if($('#answer')&&activeKind==='reading'){
  const inputEl=$('#answer');
  const convertAndApply=(isFinal=false)=>{
   const raw=inputEl.value,cursor=inputEl.selectionStart??raw.length,prefix=raw.slice(0,cursor);
   const converted=toHiragana(raw,{incremental:!isFinal});
   if(converted!==raw){
    const newCursor=toHiragana(prefix,{incremental:!isFinal}).length;
    inputEl.value=converted;
    try{inputEl.setSelectionRange(newCursor,newCursor);}catch{}
   }
  };
  inputEl.addEventListener('input',()=>convertAndApply(false));
  inputEl.addEventListener('compositionupdate',()=>convertAndApply(false));
  inputEl.addEventListener('compositionend',()=>convertAndApply(false));
  inputEl.addEventListener('blur',()=>convertAndApply(true));
 }
 if($('#search'))$('#search').oninput=e=>{const pos=e.target.selectionStart;shell.setSearch(e.target.value);render();$('#search').focus();try{$('#search').setSelectionRange(pos,pos);}catch{}};
 if($('#rename-form'))$('#rename-form').onsubmit=async e=>{e.preventDefault();const name=$('#profile-name').value.trim();if(name)await saveSettingsUpdate(p=>({...p,name}),'Your name has been updated.');};
 if($('#days-studied-form'))$('#days-studied-form').onsubmit=async e=>{e.preventDefault();const days=parseInt($('#days-studied-input').value,10);if(!isNaN(days)&&days>=0)await saveSettingsUpdate(p=>({...p,daysStudied:days}),'Total days studied has been updated.');};
 if($('#import-file'))$('#import-file').onchange=e=>importProgress(e.target.files[0]);
}
async function mountNotificationSettings(){
 const epoch=++notificationPanelEpoch, panel=$('#notification-settings');
 if(!panel)return;
 try{
  const result=await reviewNotifications.status();
  if(epoch!==notificationPanelEpoch||!panel.isConnected)return;
  panel.innerHTML=`<p>${esc(result.message)}</p>${result.canEnable?`<button class="button secondary full-width" id="toggle-notifications">${result.enabled?'Turn off on this device':'Enable on this device'}</button>`:''}`;
  const button=$('#toggle-notifications');
  if(button)button.onclick=async()=>{button.disabled=true;try{await reviewNotifications[result.enabled?'disable':'enable']();await mountNotificationSettings();}catch(error){if(panel.isConnected)panel.innerHTML=`<p role="alert">${esc(error.message)}</p><button class="text-button" id="retry-notifications">Back to reminder settings</button>`;$('#retry-notifications')?.addEventListener('click',mountNotificationSettings);}};
 }catch{if(epoch===notificationPanelEpoch&&panel.isConnected)panel.textContent='Reminders could not connect. Your study progress is unchanged. Try opening Settings again.';}
}
async function confirmAndReloadCloud(){
 const c=profileStore.view().cloud;
 if(c.hasPending&&!window.confirm('Load the latest cloud copy and discard this device’s unsynced changes? Export a backup first if you want to keep both.'))return;
 const out=await profileStore.reload();
 if(out.notice)toast(out.notice);
}
function openAccount(mode='signin'){
 const modal=$('#modal');if(modal.open)modal.close();modal.className='auth-dialog';
 const pv=profileStore.view();
 if(!pv.cloud.configured){
  modal.innerHTML=renderCloudAccountModal({configured:false});
  modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();$('#continue-guest').onclick=()=>modal.close();return;
 }
 if((mode==='new-password'||mode==='recovery')&&!pv.cloud.signedIn){toast('Sign in to change your password.');mode='signin';}
 if(pv.cloud.signedIn&&mode!=='new-password'&&mode!=='recovery'){
  modal.innerHTML=renderCloudAccountModal({mode,configured:true,signedIn:true,profileName:pv.profile.name,email:pv.cloud.email||'',error:pv.cloud.error||''});
  modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();$('#cloud-export').onclick=exportProgress;$('#change-password').onclick=()=>openAccount('new-password');$('#refresh-cloud').onclick=async()=>{if(!shell.leaveSession())return;modal.close();await confirmAndReloadCloud();};
  $('#signout').onclick=async()=>{if(!shell.leaveSession())return;$('#signout').disabled=true;const out=await profileStore.signOut();if(!out.ok){$('#auth-error').textContent=out.notice||out.error||'Sign-out failed.';$('#signout').disabled=false;return;}modal.close();};return;
 }
 // 'new-password' = signed-in change (current password required, no email). 'recovery' = arriving from a
 // Supabase recovery link (no current password known). 'reset' sends a reset email; its UI is hidden while
 // the project has no SMTP, but the code path is kept.
 const signup=mode==='signup',reset=mode==='reset',recovery=mode==='recovery',change=mode==='new-password'||recovery;
 modal.innerHTML=renderCloudAccountModal({mode,configured:true,signedIn:pv.cloud.signedIn,email:pv.cloud.email||'',minPasswordLength:MIN_PASSWORD_LENGTH});
 modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();$('#toggle-auth')?.addEventListener('click',()=>openAccount(signup||reset?'signin':'signup'));$('#reset-auth')?.addEventListener('click',()=>openAccount('reset'));
 $('#auth-form').onsubmit=async e=>{
  e.preventDefault();if(!shell.leaveSession())return;const submit=$('#auth-submit');submit.disabled=true;$('#auth-error').textContent='';
  const email=$('#auth-email')?.value.trim(),password=$('#auth-password')?.value;
  if(reset){
   const out=await profileStore.requestPasswordReset(email);
   $('#auth-error').textContent=out.notice||out.error||'';submit.disabled=false;return;
  }
  if(change){
   const current=$('#auth-current-password')?.value,confirmation=$('#auth-password-confirm')?.value;
   const out=await profileStore.setPassword({password,confirmation,...(recovery?{}:{currentPassword:current})});
   if(!out.ok){
    if(out.invalidField==='current'){$('#auth-error').textContent=out.error||'Current password is incorrect.';submit.disabled=false;$('#auth-current-password').value='';$('#auth-current-password').focus();return;}
    if(out.authRequired){render();toast('Your session has expired. Sign in again, then change your password.');openAccount('signin');if(!profileStore.view().cloud.signedIn)$('#auth-error').textContent='Your session has expired. Sign in again to change your password.';return;}
    $('#auth-error').textContent=out.error||out.notice||'Could not update password.';submit.disabled=false;if(out.code!=='INVALID_PASSWORD')toast(out.error||out.notice);return;
   }
   modal.close();toast(out.notice||'Your password has been updated.');return;
  }
  if(signup){
   const out=await profileStore.signUp(email,password);
   if(!out.ok){$('#auth-error').textContent=out.error||out.notice||'Could not create account.';submit.disabled=false;return;}
   if(out.requiresEmailConfirmation){$('#auth-error').textContent=out.notice;$('#auth-password').value='';submit.disabled=false;return;}
   modal.close();return;
  }
  const out=await profileStore.signIn(email,password);
  if(!out.ok){$('#auth-error').textContent=out.error||out.notice||'Sign-in failed.';submit.disabled=false;return;}
  modal.close();
 };
}
async function loadImages(paths){
 await Promise.all(paths.map(async path=>{try{const r=await fetch(path);const svg=r.ok?sanitizeSvg(await r.text()):null;images.set(path,svg?svgDataUrl(svg):null);}catch{images.set(path,null);}}));
}
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
window.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.isComposing)return;
 const tag = e.target?.tagName?.toLowerCase();
 if(tag === 'input' || tag === 'textarea') return;
 const cv = activeContextView();
 if(e.key === 'Escape' && cv && cv.activeWordHelp !== null) {
  e.preventDefault();
  contextPractice.setWordHelp(null);
  return;
 }
 const sv = activeStudyView();
 if((e.key === 'f' || e.key === 'F') && sv && sv.phase === 'quiz' && sv.feedback && !sv.feedback.retry) {
  e.preventDefault();
  if (studySession.toggleInfo().ok) render();
 }
});
setInterval(()=>{if(ready && !activeStudyView() && !activeContextView() && shell.state().view==='dashboard'&&!$('#modal').open)render();},60000);
try {
 installQuizViewport();
 shell.install();
 curriculum=await loadCurriculum();
 items=curriculum.items;itemsById=new Map(items.map(i=>[i.id,i]));
 await loadImages(curriculum.imagePaths);
 const startPromise = profileStore.start();
 ready=true;
 // Restore the view from #library/#guide/#settings. Supabase auth fragments are left for initializeFromUrl().
 shell.init();
 render();
 const startOutcome = await startPromise;
 if(!startOutcome.ok){if(startOutcome.notice)toast(startOutcome.notice);}
 else if(startOutcome.recovery){openAccount('recovery');}
} catch(error) {$('#app').innerHTML=`<div class="loading"><span class="brand-mark">木</span><h1>Let’s get your study space ready.</h1><p>${esc(error.message)}</p><p>Run this app through its local server or a web host, then reload.</p><button class="button primary" id="reload">Try again</button></div>`;$('#reload').onclick=()=>location.reload();}
