import { createReviewNotifications } from './notifications.mjs';
import { PUSH_PUBLIC_KEY } from './push-config.mjs';
import { installQuizViewport } from './viewport.mjs';
installQuizViewport();
import { newProfile, statusFor, stats, toHiragana, matchesSearch, viewFromHash, learnerLevel, levelProgress, hasPassed, daysStudiedOf, recordStudyDay, localDateKey, reviewForecast, studyHabitMilestones, dailyLessonPacing, srsTiers } from './engine.mjs';
import { createProfileStore, batchSizeOf, reviewBatchSizeOf, dailyLessonTargetOf, unknownProgressIds, serializeBackup } from './profile.mjs';
import { loadCurriculum, sanitizeSvg, svgDataUrl } from './curriculum.mjs';
import { createStudySession } from './study-session.mjs';
import {
  esc,
  safeHref,
  charLenClass,
  glyphLength,
  renderSubjectDetails,
} from './subject-view.mjs';
import { createContextPractice } from './context.mjs';
import { icon, glyph as renderSubjectGlyph, renderContextSession, renderStudySession, renderDashboard, renderStudyLibrary } from './app-view.mjs';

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
      resetAllSessions();
      dashboardLevel = null;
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
let items = [], itemsById = new Map(), curriculum = null, ready = false, view = 'dashboard', filter = 'radical', search = '', toastTimer;
let dashboardLevel = null;
let libraryLevel = null, libraryPage = 0;
const LIBRARY_PAGE_SIZE = 48;
const images = new Map(); // sanitized radical SVGs: path -> data URL (null when unavailable)
const profile = () => profileStore.view().profile;
const getItem = id => itemsById.get(id);
const levelOptions = () => ({ levels: curriculum?.availableLevels || [], loadedLevels: curriculum?.loadedLevels || [] });
const currentLevel = (p = profile()) => learnerLevel(items, p, levelOptions());
const ctx = (p = profile()) => ({ maxLevel: currentLevel(p) });
const statusOf = (item, p = profile()) => statusFor(item, p, Date.now(), ctx(p));
const levelOf = id => getItem(id)?.level;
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
const activeStudyView = () => {
  const v = studySession.view();
  return v.active ? v : null;
};
const activeContextView = () => {
  const v = contextPractice.view();
  return v.active ? v : null;
};
let milestoneTimer = null;
function clearMilestoneTimer() {
  if (milestoneTimer) {
    clearTimeout(milestoneTimer);
    milestoneTimer = null;
  }
}
function teardownStudySession() {
  clearMilestoneTimer();
  studySession.leave({ force: true });
}
function teardownAllSessions() {
  teardownStudySession();
  contextPractice.leave({ force: true });
}
function resetAllSessions() {
  teardownStudySession();
  contextPractice.reset();
}
function notifyLevelUnlocked(level) {
  if (level) {
    setTimeout(() => toast(`Level ${level} is unlocked. New lessons are ready to grow.`), 0);
  }
}
const pad2 = n => String(n).padStart(2, '0');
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
  let mainContent = '';
  if (sv) {
    mainContent = renderStudySession(sv, { draftAnswer, nextGrammarPack, resolveSubject: getItem, resolveImage, canMarkKnown: sv.phase === 'learn' ? !hasPassed(p.progress[sv.item.id]) : false });
  } else if (cv) {
    mainContent = renderContextSession(cv, { resolveImage });
  } else if (view === 'dashboard') {
    const userLevel = currentLevel(p);
    const availableLevels = (curriculum?.availableLevels || [userLevel]).filter((l) => l <= userLevel);
    const minLevel = availableLevels[0] || 1;
    if (dashboardLevel == null || dashboardLevel > userLevel || dashboardLevel < minLevel) {
      dashboardLevel = userLevel;
    }
    const selectedLevel = dashboardLevel;
    const filteredSubjects = items.filter((subject) => subject.level === selectedLevel && subject.type === filter);
    mainContent = renderDashboard({
      selectedLevel,
      userLevel,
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
      now,
    }, {
      resolveImage,
      resolveStatus: (subject) => statusOf(subject, p),
    });
  } else if (view === 'library') {
    mainContent = library();
  } else if (view === 'guide') {
    mainContent = guide();
  } else {
    mainContent = settings();
  }
 $('#app').innerHTML=`
 <a class="skip-link" href="#main">Skip to main content</a>
 <aside class="sidebar">
  <a class="brand" href="#dashboard" aria-label="Komorebi dashboard"><span class="brand-mark">木</span><span>komorebi<small>YOUR DAILY JAPANESE</small></span></a>
  <div class="workspace-label">YOUR STUDY SPACE</div>
  <nav aria-label="Main navigation">
   ${[['dashboard','home','Dashboard'],['library','book','Study library'],['guide','leaf','How it works'],['settings','settings','Settings']].map(([id,i,label])=>`<button class="nav-link ${view===id?'active':''}" data-nav="${id}" ${view===id?'aria-current="page"':''}>${icon(i)}<span>${label}</span>${id==='dashboard'&&s.reviews?`<span class="nav-count">${s.reviews}</span>`:''}</button>`).join('')}
  </nav>
  <div class="sidebar-bottom"><div class="small-sprout">${icon('leaf')}</div><h3>A little, every day.</h3><p>A few quiet minutes can take you a long way.</p><div class="sidebar-line"></div><span class="local-indicator"></span> ${pv.mode==='cloud'?(pv.cloud.error?'Cloud sync needs attention':'Synced to your account'):pv.guest.storageOK?'Guest progress on this device':'Saving unavailable'}</div>
 </aside>
 <div class="main-shell">
  <header class="topbar"><span class="breadcrumb">My learning <span>/</span> <strong>${sv ? (sv.mode==='lesson'?'Lessons':sv.mode==='review'?'Reviews':sv.mode==='placement'?'Placement':'Practice') : cv ? 'Practice in context' : {dashboard:'Dashboard',library:'Study library',guide:'How it works',settings:'Settings'}[view]}</strong></span><div class="header-actions"><span class="level-pill" aria-label="Your level: ${currentLevel(p)}">LEVEL <b>${pad2(currentLevel(p))}</b></span><button class="profile-button" data-action="profiles" aria-label="Your learner account"><span class="avatar">${esc(Array.from(p.name)[0].toUpperCase())}</span><span class="profile-name">${esc(p.name)}</span><span class="down-chevron">⌄</span></button></div></header>
  <main id="main" tabindex="-1">${accountBanner()}${dataBanner()}${!pv.guest.storageOK?'<div class="storage-warning">Your browser could not load or save progress. You can study, but export a backup before closing. Existing saved data has not been overwritten.</div>':''}${mainContent}</main>
  <footer><span>木漏れ日 <span class="footer-dot">·</span> Sunlight through the leaves.</span><span>Inspired by WaniKani <span class="footer-dot">·</span> Made for a little daily growth</span></footer>
 </div>`;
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
 const lvl=libraryLevel??currentLevel();
 return items.filter(i=>(lvl==='all'||i.level===lvl));
}
function library() {
 const currentProfile = profile();
 const learner = currentLevel(currentProfile);
 const availableLevels = curriculum?.availableLevels || [];
 if (libraryLevel !== null && libraryLevel !== 'all' && availableLevels.length && !availableLevels.includes(libraryLevel)) {
  libraryLevel = learner;
 }
 const selectedLevel = libraryLevel ?? learner;
 const filtered = libraryItems().filter((subject) => (filter === 'all' || subject.type === filter) && matchesSearch(subject, search));
 const pages = Math.max(1, Math.ceil(filtered.length / LIBRARY_PAGE_SIZE));
 if (libraryPage >= pages) libraryPage = pages - 1;
 if (libraryPage < 0) libraryPage = 0;
 const start = libraryPage * LIBRARY_PAGE_SIZE;
 const shown = filtered.slice(start, start + LIBRARY_PAGE_SIZE);
 return renderStudyLibrary({
  page: libraryPage,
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
function guide() {
 return `<section class="page-intro"><div><div class="eyebrow">FAMILIAR RHYTHM, YOUR OWN PACE</div><h1>A little practice goes a long way.</h1><p>A learning loop inspired by the WaniKani process you know.</p></div></section><div class="guide-grid"><section class="panel guide-section"><span class="number-label">01</span><h2>Learn the little pieces</h2><p>Start with a small batch of radicals. Read the memory story, then prove you remember with a short quiz. Radicals only need a meaning; kanji and vocabulary need both a meaning and a reading.</p></section><section class="panel guide-section"><span class="number-label">02</span><h2>Give your memory some space</h2><p>After you finish a lesson quiz, the item enters Apprentice. Your first review appears in 2 hours on Levels 1–2 and in 4 hours from Level 3. Correct reviews gradually increase the time before you see it again. Misses lower the stage and bring it back sooner.</p></section><section class="panel guide-section"><span class="number-label">03</span><h2>Build on what you remember</h2><p>When a radical reaches Guru, it can unlock kanji that use it. Guru kanji unlock vocabulary. When 90% of a level’s kanji have reached Guru, the next level opens. Earned unlocks stay earned even if a stage later drops.</p></section><section class="panel guide-section"><span class="number-label">04</span><h2>Make it a family habit</h2><p>Each learner has separate progress. Sign in with your email and password to save progress to your account and continue on another device. Guest profiles stay in this browser. Export a backup from Settings whenever you want an extra copy.</p></section></div><section class="panel schedule-panel"><h2>The review rhythm</h2><p>Each label shows the wait at that stage. Levels 1–2 use WaniKani’s faster Apprentice timing; Level 3 onward uses the standard timing.</p>${[['Levels 1–2',['2 hours','4 hours','8 hours','23 hours']],['Level 3 and up',['4 hours','8 hours','23 hours','47 hours']]].map(([label,early])=>`<h3 class="schedule-label">${label}</h3><div class="schedule-flow">${[...early.map((d,n)=>`Apprentice ${n+1}|${d}`),'Guru 1|6 days 23 hours','Guru 2|13 days 23 hours','Master|29 days 23 hours','Enlightened|119 days 23 hours','Burned|Remembered'].map(t=>{const [n,d]=t.split('|');return `<div><strong>${n}</strong><span>${d}</span></div>`}).join('')}</div>`).join('')}<p class="page-note">This is an independent study app, not an official WaniKani client. Review times are kept exactly as scheduled when the app is updated.</p><a class="text-button" href="https://knowledge.wanikani.com/wanikani/srs-stages/" target="_blank" rel="noopener noreferrer">WaniKani’s SRS stages ${icon('arrow')}</a></section>`;
}
function settings() {
 const pv=profileStore.view(), p=pv.profile, inCloud=pv.mode==='cloud', unknown=curriculum?unknownProgressIds(p,curriculum.knownIds).length:0, c=curriculum?.counts||{radical:0,kanji:0,vocabulary:0}, lv=curriculum?.loadedLevels||[];
 return `<section class="page-intro"><div><div class="eyebrow">MAKE YOURSELF AT HOME</div><h1>Your study space</h1><p>A pace that fits you, and progress that stays yours.</p></div></section><div class="settings-grid"><section class="panel settings-section"><h2>Learner profile</h2><p>${inCloud?'Your account keeps your lessons and reviews in sync.':'Guest profiles have separate progress on this browser.'}</p><label class="field-label" for="profile-name">Your name</label><form id="rename-form" class="inline-form"><input id="profile-name" required maxlength="40" value="${esc(p.name)}"><button class="button secondary">Save name</button></form><label class="field-label" for="days-studied-input">Total days studied</label><form id="days-studied-form" class="inline-form"><input id="days-studied-input" type="number" min="0" max="99999" value="${daysStudiedOf(p)}" required><button class="button secondary">Save days</button></form><button class="text-button" data-action="profiles">${icon('people')} ${inCloud?'Manage account':'Manage guest learners'}</button><hr><h2>Lesson size</h2><p>Choose how many new subjects to learn in one sitting.</p><div class="batch-options">${[3,5,10].map(n=>`<button class="${batchSizeOf(p)===n?'selected':''}" data-batch="${n}" aria-pressed="${batchSizeOf(p)===n}">${n}<small>subjects</small></button>`).join('')}</div><hr><h2>Daily lesson target</h2><p>Pace your new lessons per day like WaniKani to prevent review avalanches.</p><div class="batch-options">${[5,10,15,20,0].map(n=>`<button class="${dailyLessonTargetOf(p)===n?'selected':''}" data-daily-target="${n}" aria-pressed="${dailyLessonTargetOf(p)===n}">${n===0?'Off':n}<small>${n===0?'unlimited':'per day'}</small></button>`).join('')}</div><hr><h2>Review batch size</h2><p>Choose how many due reviews to tackle in one sitting.</p><div class="batch-options">${[10,20,50,0].map(n=>`<button class="${reviewBatchSizeOf(p)===n?'selected':''}" data-review-batch="${n}" aria-pressed="${reviewBatchSizeOf(p)===n}">${n===0?'All':n}<small>${n===0?'due reviews':'subjects'}</small></button>`).join('')}</div></section><section class="panel settings-section"><h2>Keep your progress safe</h2><p>${inCloud?'Your progress is saved to your cloud account after each completed lesson batch or review item. A backup gives you an extra copy.':'You’re using a guest profile. Progress lives in this browser until you sign in and transfer it to an empty account.'}</p>${inCloud?`<div class="cloud-account">${icon('check')}<span><strong>${esc(pv.cloud.email||'Your account')}</strong><small>${pv.cloud.error?'Sync needs attention':'Cloud progress connected'}</small></span></div><button class="text-button" data-action="change-password">${icon('lock')} Change password</button>`:`<button class="button secondary full-width" data-action="account">${icon('people')} Sign in to sync progress</button>`}<button class="button primary full-width" data-action="export">${icon('download')} Export my progress</button><label class="button secondary full-width import-label">Import a backup<input id="import-file" type="file" accept=".json,application/json" class="sr-only"></label>${unknown?`<p class="small-note">${unknown} saved subject${unknown===1?'':'s'} belong to levels that aren’t loaded in this version. They are kept safely in your progress and backups.</p>`:''}<p class="small-note">${inCloud?'Import is available for an empty cloud account. Existing cloud progress is never replaced by an import.':'Importing adds a new guest profile. Sign in to an empty account to transfer your guest progress to the cloud.'}</p><hr><h2>Review reminders</h2><div id="notification-settings" aria-live="polite">Checking notification support…</div><hr><h2>Already know Japanese?</h2><p>Run a placement check on your current level (and earlier ones). Strong scores mark items Guru I—dependents unlock, early 2-hour waits are skipped, and later reviews stay light.</p><button class="button secondary full-width" data-action="placement">Start placement check</button><hr><h2>About this little space</h2><p>Komorebi (木漏れ日) means sunlight filtering through leaves. This version includes ${c.radical.toLocaleString('en')} radicals, ${c.kanji.toLocaleString('en')} kanji, and ${c.vocabulary.toLocaleString('en')} vocabulary words${lv.length?` across Level${lv.length===1?` ${lv[0]}`:`s ${lv[0]}–${lv[lv.length-1]}`}`:''}.</p><p class="small-note">Study explanations are from your supplied WaniKani export. WaniKani is a trademark of Tofugu LLC. This app is independent and unaffiliated.</p></section></div>`;
}
function subjectDetails(item, context='detail') {
  return renderSubjectDetails(item, {
    context,
    status: context === 'detail' ? statusOf(item) : null,
    canMarkKnown: !hasPassed(profile().progress[item.id]) && !activeContextView(),
    resolveSubject: getItem,
    glyph,
    esc,
    safeHref,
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
 const modal=$('#modal');modal.className='profiles-dialog';modal.innerHTML=`<button class="modal-close" data-close aria-label="Close profiles">${icon('close')}</button><span class="eyebrow">YOUR FAMILY’S STUDY SPACE</span><h2 id="modal-title">Who’s learning today?</h2><p>Separate progress for every learner on this browser.</p><div class="profile-list">${pv.guest.profiles.map(p=>`<button data-profile="${esc(p.id)}"><span class="avatar">${esc(Array.from(p.name)[0].toUpperCase())}</span><span><strong>${esc(p.name)}</strong><small>${Object.keys(p.progress).length} subjects learned</small></span>${p.id===pv.guest.activeId?icon('check'):icon('chevron')}</button>`).join('')}</div><form id="add-profile"><label class="field-label" for="new-name">Add a learner</label><div class="inline-form"><input id="new-name" placeholder="Your brother’s name" required maxlength="40"><button class="button primary">${icon('plus')} Add</button></div></form><p class="small-note">These are guest profiles on this browser. For accounts that sync across devices, sign in.</p><button class="button secondary full-width" id="guest-signin">Sign in to your account</button>`;modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();
 $('#guest-signin').onclick=()=>{modal.close();openAccount();};
 modal.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>{if(!leaveSession())return;const out=profileStore.selectGuest(b.dataset.profile);if(out.ok){modal.close();}else if(out.notice){toast(out.notice);}});
 $('#add-profile',modal).onsubmit=e=>{e.preventDefault();if(!leaveSession())return;const name=$('#new-name').value.trim();if(!name)return;const out=profileStore.createGuest(name);if(out.ok){modal.close();toast(out.notice||`Welcome, ${name}. Your journey starts here.`);}else if(out.notice){toast(out.notice);}};
}
const LEAVE_MESSAGE='Leave this session? Completed review items are saved. An unfinished lesson batch or review item will need to be repeated.';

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
    go('dashboard');
    if (outcome.notice) toast(outcome.notice);
    return;
  }
  if ($('#modal').open && $('#modal').classList.contains('subject-dialog')) $('#modal').close();
  render();
  if (outcome.notice) toast(outcome.notice);
}

function beginPlacement() {
  const sv = activeStudyView();
  const cv = activeContextView();
  if ((sv && sv.phase !== 'done') || (cv && cv.phase !== 'done')) {
    if (!window.confirm(LEAVE_MESSAGE)) return;
  }
  startStudySession({ mode: 'placement' });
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

async function beginContextPractice(packId) {
  if (!canStartSession()) return;
  const sv = activeStudyView();
  const cv = activeContextView();
  if (((sv && sv.phase !== 'done') || (cv && cv.phase !== 'done')) && !leaveSession()) return;
  teardownStudySession();
  const outcome = await contextPractice.open(packId);
  if (outcome.stale) return;
  if (!outcome.ok) {
    if (outcome.notice) toast(outcome.notice);
    return;
  }
  if (history.state?.session) historyCall('replaceState', { view, session: true }, urlForView(view));
  else historyCall('pushState', { view, session: true }, urlForView(view));
  render();
  window.scrollTo(0, 0);
}

function leaveSession(){
 const sv = activeStudyView();
 if (sv) {
  if (sv.phase === 'done') return true;
  if (sv.mode === 'review') {
   studySession.checkpoint();
   const ok = window.confirm(`Leave this review session? Your progress is saved and you can resume anytime from the dashboard.`);
   if (ok) {
    toast('Review session saved. Tap Resume on your dashboard whenever you’re ready.');
   }
   return ok;
  }
  return window.confirm(LEAVE_MESSAGE);
 }
 const cv = activeContextView();
 if (!cv || cv.phase === 'done') return true;
 return window.confirm(LEAVE_MESSAGE);
}
// Browser history: each view has an entry (#library, #guide, #settings; the dashboard has no hash).
// A lesson/review/practice session gets its own entry, so Back asks before leaving it.
const urlForView=v=>`${location.pathname}${location.search}${v==='dashboard'?'':'#'+v}`;
function historyCall(method,data,url){try{history[method](data,'',url);}catch{}}
function setView(next){if(view==='library'&&next!=='library'){search='';libraryPage=0;}view=next;if(view==='dashboard'&&filter==='all')filter='radical';}
function go(next){
 if(!leaveSession())return false;
 const fromSession=Boolean(history.state?.session);teardownAllSessions();
 if(fromSession)historyCall('replaceState',{view:next},urlForView(next));
 else if(next!==view)historyCall('pushState',{view:next},urlForView(next));
 setView(next);render();window.scrollTo(0,0);return true;
}
window.addEventListener('popstate',e=>{
 if(!ready)return;
 const target=e.state?.view||viewFromHash(location.hash)||'dashboard';
 const sv=activeStudyView();
 const cv=activeContextView();
 const hasActive=Boolean((sv&&sv.phase!=='done')||(cv&&cv.phase!=='done'));
 // Stay put while a save is running, or when the learner cancels leaving an active session.
 if(isBusy()||(hasActive&&!window.confirm(LEAVE_MESSAGE))){historyCall('pushState',(sv||cv)?{view,session:true}:{view},urlForView(view));return;}
 teardownAllSessions();if($('#modal').open)$('#modal').close();setView(target);render();window.scrollTo(0,0);
});
function startStudySession(startOptions) {
 if (!canStartSession()) return;
 clearMilestoneTimer();
 contextPractice.leave({ force: true });
 const outcome = studySession.start(startOptions);
 if (outcome.notice) toast(outcome.notice);
 if (!outcome.ok) return;
 if (history.state?.session) historyCall('replaceState', { view, session: true }, urlForView(view));
 else historyCall('pushState', { view, session: true }, urlForView(view));
 render();
 window.scrollTo(0, 0);
}
function beginFreePractice() {
 startStudySession({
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
function renderPreservingAnswer(){
 const input=$('#answer');
 const draft=input&&!input.disabled?{value:input.value,start:input.selectionStart,end:input.selectionEnd}:null;
 render();
 const next=$('#answer');
 if(draft&&next&&!next.disabled){
  next.value=draft.value;
  next.focus({preventScroll:true});
  try{next.setSelectionRange(draft.start,draft.end);}catch{}
 }
}
function bind(){
 document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>go(b.dataset.nav));
 $('.brand').onclick=e=>{e.preventDefault();go('dashboard');};
 $('.skip-link').onclick=e=>{e.preventDefault();const main=$('#main');main.focus();main.scrollIntoView({block:'start'});};
 document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;libraryPage=0;render();});
 document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{libraryPage+=b.dataset.page==='next'?1:-1;if(libraryPage<0)libraryPage=0;render();$('.library-count')?.scrollIntoView({block:'nearest'});$(`[data-page="${b.dataset.page}"]`)?.focus();});
 if($('#library-level'))$('#library-level').onchange=e=>{libraryLevel=e.target.value==='all'?'all':Number(e.target.value);libraryPage=0;render();$('#library-level').focus();};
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
     renderPreservingAnswer();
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
  if(action==='lessons'){startStudySession({mode:'lesson'});return;}
  if(action==='resume-reviews'||action==='reviews'){startStudySession({mode:'review'});return;}
  if(action==='view-subject'){
   const id=b.dataset.item;
   if(id)openSubject(id);
   return;
  }
  if(action==='practice'){beginFreePractice();return;}
  if(action==='placement')beginPlacement();
  if(action==='context-practice'){await beginContextPractice(b.dataset.pack);return;}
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
  if(action==='reload-page'&&leaveSession())location.reload();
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
   const cur=dashboardLevel||userLvl;
   if(cur>minLvl){dashboardLevel=cur-1;render();}
   return;
  }
  if(action==='next-dashboard-level'){
   const userLvl=currentLevel(profile());
   const cur=dashboardLevel||userLvl;
   if(cur<userLvl){dashboardLevel=cur+1;render();}
   return;
  }
  if(action==='finish'||action==='exit-session'){if(action==='exit-session'&&!leaveSession())return;teardownAllSessions();go('dashboard');}
 });
 if($('#dashboard-level-select'))$('#dashboard-level-select').onchange=e=>{
  const val=Number(e.target.value);
  if(!Number.isNaN(val)){dashboardLevel=val;render();}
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
 if($('#search'))$('#search').oninput=e=>{const pos=e.target.selectionStart;search=e.target.value;libraryPage=0;render();$('#search').focus();try{$('#search').setSelectionRange(pos,pos);}catch{}};
 if($('#rename-form'))$('#rename-form').onsubmit=async e=>{e.preventDefault();const name=$('#profile-name').value.trim();if(name)await saveSettingsUpdate(p=>({...p,name}),'Your name has been updated.');};
 if($('#days-studied-form'))$('#days-studied-form').onsubmit=async e=>{e.preventDefault();const days=parseInt($('#days-studied-input').value,10);if(!isNaN(days)&&days>=0)await saveSettingsUpdate(p=>({...p,daysStudied:days}),'Total days studied has been updated.');};
 if($('#import-file'))$('#import-file').onchange=e=>importProgress(e.target.files[0]);
}
window.addEventListener('beforeunload', () => {
  const sv = activeStudyView();
  if (sv?.mode === 'review' && sv.phase === 'quiz') {
    studySession.checkpoint();
  }
});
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
function accountBanner(){
 const pv = profileStore.view();
 if(pv.mode==='cloud'&&pv.cloud.error)return `<div class="cloud-banner error" role="alert"><span>${esc(pv.cloud.error)} ${pv.cloud.hasPending?'Your unsynced progress is kept on this device.':''}</span><div class="auth-links"><button class="text-button" data-action="retry-cloud">${pv.cloud.errorCode==='AUTH_REQUIRED'?'Sign in again':'Retry'}</button>${pv.cloud.hasPending?'<button class="text-button" data-action="export">Export backup</button><button class="text-button" data-action="reload-cloud">Load cloud copy</button>':''}</div></div>`;
 if(pv.mode==='cloud'){return pv.capabilities.canTransferGuest?`<div class="cloud-banner"><span>You have ${pv.guest.activeSubjectCount} subjects in your guest profile. Bring them into this empty account.</span><button class="text-button" data-action="upload-guest">Transfer guest progress ${icon('arrow')}</button></div>`:'';}
 return `<div class="cloud-banner"><span>${pv.cloud.configured?'Guest mode · Sign in to keep your progress in sync across devices.':'Guest preview · Cloud accounts haven’t been connected yet.'}</span><button class="text-button" data-action="account">${pv.cloud.configured?'Sign in':'About accounts'} ${icon('arrow')}</button></div>`;
}
function dataBanner(){
 if(!curriculum?.failedLevels.length)return '';
 const f=curriculum.failedLevels;
 return `<div class="storage-warning" role="status">Study data for Level${f.length===1?'':'s'} ${esc(f.join(', '))} could not be loaded. Your saved progress for ${f.length===1?'it':'them'} is kept and nothing has been removed. <button class="text-button" data-action="reload-page">Reload</button></div>`;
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
  modal.innerHTML=`<button class="modal-close" data-close aria-label="Close accounts">${icon('close')}</button><span class="eyebrow">YOUR PROGRESS, WHEREVER YOU ARE</span><h2 id="modal-title">One account. Your own journey.</h2><p>Email/password accounts will keep each learner’s progress separate and let you continue on another device.</p><div class="auth-note">Cloud accounts are waiting for the app owner to connect the backend. You can try the full learning flow with a guest profile today.</div><button class="button primary full-width" id="continue-guest">Continue as a guest ${icon('arrow')}</button>`;
  modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();$('#continue-guest').onclick=()=>modal.close();return;
 }
 if((mode==='new-password'||mode==='recovery')&&!pv.cloud.signedIn){toast('Sign in to change your password.');mode='signin';}
 if(pv.cloud.signedIn&&mode!=='new-password'&&mode!=='recovery'){
  modal.innerHTML=`<button class="modal-close" data-close aria-label="Close account">${icon('close')}</button><span class="eyebrow">YOUR OWN STUDY SPACE</span><h2 id="modal-title">${esc(pv.profile.name)}</h2><p>${esc(pv.cloud.email||'')}</p><div class="auth-note">${pv.cloud.error?esc(pv.cloud.error):'Your completed lessons and reviews are saved to this account. Sign in with the same email on another device to continue.'}</div><button class="button secondary full-width" id="refresh-cloud">Refresh from cloud</button><button class="button secondary full-width" id="cloud-export">Export progress backup</button><button class="button secondary full-width" id="change-password">${icon('lock')} Change password</button><button class="button primary full-width" id="signout">Sign out on this device</button><p id="auth-error" class="auth-error" role="alert"></p>`;
  modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();$('#cloud-export').onclick=exportProgress;$('#change-password').onclick=()=>openAccount('new-password');$('#refresh-cloud').onclick=async()=>{if(!leaveSession())return;modal.close();await confirmAndReloadCloud();};
  $('#signout').onclick=async()=>{if(!leaveSession())return;$('#signout').disabled=true;const out=await profileStore.signOut();if(!out.ok){$('#auth-error').textContent=out.notice||out.error||'Sign-out failed.';$('#signout').disabled=false;return;}modal.close();};return;
 }
 // 'new-password' = signed-in change (current password required, no email). 'recovery' = arriving from a
 // Supabase recovery link (no current password known). 'reset' sends a reset email; its UI is hidden while
 // the project has no SMTP, but the code path is kept.
 const signup=mode==='signup',reset=mode==='reset',recovery=mode==='recovery',change=mode==='new-password'||recovery;
 modal.innerHTML=`<button class="modal-close" data-close aria-label="Close sign in">${icon('close')}</button><span class="eyebrow">A LITTLE GROWTH, EVERYWHERE</span><h2 id="modal-title">${recovery?'Set a new password':change?'Change your password':reset?'Reset your password':signup?'Start your own journey':'Welcome back.'}</h2><p>${recovery?`Choose a new password of at least ${MIN_PASSWORD_LENGTH} characters for ${esc(pv.cloud.email||'your account')}.`:change?`Enter your current password, then choose a new one of at least ${MIN_PASSWORD_LENGTH} characters for ${esc(pv.cloud.email||'your account')}.`:reset?'We’ll send a password reset link to your email.':'Keep your lessons and reviews in sync on every device.'}</p><form class="auth-form" id="auth-form">${change?'':`<label class="field-label" for="auth-email">Email address</label><input id="auth-email" type="email" autocomplete="email" required placeholder="you@example.com">`}${change&&!recovery?`<label class="field-label" for="auth-current-password">Current password</label><input id="auth-current-password" type="password" autocomplete="current-password" required placeholder="Your current password">`:''}${reset?'':`<label class="field-label" for="auth-password">${change?'New password':'Password'}</label><input id="auth-password" type="password" autocomplete="${signup||change?'new-password':'current-password'}" ${signup||change?'minlength="8"':''} required placeholder="${signup||change?'At least 8 characters':'Your password'}">${change?`<label class="field-label" for="auth-password-confirm">Confirm new password</label><input id="auth-password-confirm" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD_LENGTH}" required placeholder="Type it again">`:''}`}<p id="auth-error" class="auth-error" role="alert"></p><button class="button primary full-width" id="auth-submit">${change?'Save new password':reset?'Send reset link':signup?'Create account':'Sign in'} ${icon('arrow')}</button></form><div class="auth-links">${change?'':`<button class="text-button" id="toggle-auth">${signup||reset?'Back to sign in':'Create an account'}</button>`}</div>${!change&&!signup&&!reset?'<p class="small-note forgot-note">Forgot your password? Ask the family admin to reset it.</p>':''}`;
 modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();$('#toggle-auth')?.addEventListener('click',()=>openAccount(signup||reset?'signin':'signup'));$('#reset-auth')?.addEventListener('click',()=>openAccount('reset'));
 $('#auth-form').onsubmit=async e=>{
  e.preventDefault();if(!leaveSession())return;const submit=$('#auth-submit');submit.disabled=true;$('#auth-error').textContent='';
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
window.addEventListener('beforeunload',e=>{const sv=activeStudyView();const cv=activeContextView();if((sv&&sv.phase!=='done')||(cv&&cv.phase!=='done')){e.preventDefault();e.returnValue='';}});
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
setInterval(()=>{if(ready && !activeStudyView() && !activeContextView() && view==='dashboard'&&!$('#modal').open)render();},60000);
try {
 curriculum=await loadCurriculum();
 items=curriculum.items;itemsById=new Map(items.map(i=>[i.id,i]));
 await loadImages(curriculum.imagePaths);
 const startPromise = profileStore.start();
 ready=true;
 // Restore the view from #library/#guide/#settings. Supabase auth fragments are left for initializeFromUrl().
 const startView=viewFromHash(location.hash);if(startView)view=startView;
 historyCall('replaceState',{view},startView||!location.hash?urlForView(view):location.href);
 render();
 const startOutcome = await startPromise;
 if(!startOutcome.ok){if(startOutcome.notice)toast(startOutcome.notice);}
 else if(startOutcome.recovery){openAccount('recovery');}
} catch(error) {$('#app').innerHTML=`<div class="loading"><span class="brand-mark">木</span><h1>Let’s get your study space ready.</h1><p>${esc(error.message)}</p><p>Run this app through its local server or a web host, then reload.</p><button class="button primary" id="reload">Try again</button></div>`;$('#reload').onclick=()=>location.reload();}
