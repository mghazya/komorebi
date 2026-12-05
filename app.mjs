import { createReviewNotifications } from './notifications.mjs?v=20261028-reading-prompts';
import { PUSH_PUBLIC_KEY } from './push-config.mjs?v=20261028-reading-prompts';
import { installQuizViewport } from './viewport.mjs?v=20261028-reading-prompts';
installQuizViewport();
import { STAGE_NAMES, newProfile, availableLessons, dueReviews, startLearning, completeReview, statusFor, stats, toHiragana, checkAnswer, subjectKindLabel, meaningPrompt, meaningSubtext, answerInputLabel, readingPrompt, readingSubtext, readingTypeLabel, matchesSearch, practicePool, viewFromHash, intervalFor, learnerLevel, levelProgress, recordLevelUnlock, hasPassed, markAsGuru, markAsGuruMany, selectPlacementSample, scorePlacement, graduateLevelCandidates, GURU_STAGE, PLACEMENT_SAMPLE_SIZE, placementShouldFinish, lessonsStartedToday, daysStudiedOf, hasStudiedToday, recordStudyDay, localDateKey } from './engine.mjs?v=20261105-reading-categories';
import { validateProfile as checkProfile, batchSizeOf, reviewBatchSizeOf, dailyLessonTargetOf, unknownProgressIds, serializeBackup } from './profile.mjs?v=20261109-packs-8-10-dialogue';
import { loadCurriculum, sanitizeSvg, svgDataUrl, isSafeImagePath } from './curriculum.mjs?v=20261028-reading-prompts';
import { buildQuizQueue, feedbackSummary, hintBanners, ACTIVE_REVIEW_POOL_SIZE, questionsForItem, shuffle, toggleReviewWrapUp } from './quiz.mjs?v=20261105-reading-categories';
import { createStudySession } from './study-session.mjs?v=20261205-study-session';
import { createCloudSync } from './sync.mjs?v=20261028-reading-prompts';
import { KANJI_READINGS } from './kanji-readings.mjs?v=20261105-reading-categories';
import { CONTEXT_PACK_META, CONTEXT_PACKS, getContextPackMeta, loadContextPack, createContextSession, selectContextChoice, startContextFollowUp, setContextWordHelp, scoreContextSession, recordContextCompletion } from './context.mjs?v=20261109-packs-8-10-dialogue';

import { createCloudClient, AUTH_STORAGE_KEY, validateNewPassword, validatePasswordChange, MIN_PASSWORD_LENGTH } from './cloud.mjs?v=20261028-reading-prompts';
import { CLOUD_CONFIG } from './config.js?v=20261028-reading-prompts';
const cloud = createCloudClient(CLOUD_CONFIG);
const reviewNotifications = createReviewNotifications({cloud,publicKey:PUSH_PUBLIC_KEY});
let notificationPanelEpoch = 0;
let busy = false;
// Account-scoped cloud state lives in the sync controller (REVIEW P1): it resets on every account change.
const sync = createCloudSync({ cloud, validate: (value) => validateProfile(value), emptyProfile: (user) => newProfile(user.email?.split('@')[0] || 'Learner', user.id), hooks: {
 setBusy: (value, message) => setBusy(value, message), isBusy: () => busy, onChange: () => {
  if (state) render();
 },
 onSaveError: () => { session = null; studySession.reset(); render(); toast('Progress needs your attention before you continue.'); },
 onDraftError: () => toast('Unsynced progress could not be backed up on this device. Export it before closing.'),
} });
const $ = (s, root = document) => root.querySelector(s);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeHref = url => {
 if (!url || typeof url !== 'string') return '';
 try {
  const p = new URL(url, window.location.origin);
  return (p.protocol === 'http:' || p.protocol === 'https:') ? p.href : '';
 } catch { return ''; }
};
const KEY = 'komorebi.study.v1';
const TYPES = { radical: 'Radicals', kanji: 'Kanji', vocabulary: 'Vocabulary' };
const icons = {
 home:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
 book:'<path d="M12 5C8 2 4 3 2 4v15c4-2 7-1 10 1 3-2 6-3 10-1V4c-2-1-6-2-10 1Zm0 0v15"/>',
 leaf:'<path d="M19 3C7 1 2 8 5 15s16 7 14-12ZM5 21 16 8M9 16l-1-6m5 2 5 1"/>',
 settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>', clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 check:'<path d="m5 12 4 4L19 6"/>', lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
 chevron:'<path d="m8 5 7 7-7 7"/>', close:'<path d="m6 6 12 12M6 18 18 6"/>', download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
 spark:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>', back:'<path d="M20 12H4m6-6-6 6 6 6"/>', play:'<path d="m8 4 12 8-12 8Z"/>', people:'<circle cx="9" cy="7" r="3"/><path d="M3 21v-4a6 6 0 0 1 12 0v4M17 4a3 3 0 0 1 0 6m2 11v-4a6 6 0 0 0-2-4"/>', plus:'<path d="M12 4v16M4 12h16"/>',
 homeDoor:'<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
 inbox:'<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
 eye:'<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
 eyeOff:'<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/>'
};
const icon = (name, extra='') => `<svg class="icon ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.leaf}</svg>`;
let items = [], itemsById = new Map(), curriculum = null, state, savedRaw = null, storageOK = true, view = 'dashboard', filter = 'radical', search = '', session = null, toastTimer;
let dashboardLevel = null;
let libraryLevel = null, libraryPage = 0;
const LIBRARY_PAGE_SIZE = 48;
const images = new Map(); // sanitized radical SVGs: path -> data URL (null when unavailable)
const guestProfile = () => state.profiles.find(p => p.id === state.activeProfileId) || state.profiles[0];
const profile = () => sync.state.profile || guestProfile();
const getItem = id => itemsById.get(id);
const levelOptions = () => ({ levels: curriculum?.availableLevels || [], loadedLevels: curriculum?.loadedLevels || [] });
const currentLevel = (p = profile()) => learnerLevel(items, p, levelOptions());
const ctx = (p = profile()) => ({ maxLevel: currentLevel(p) });
const statusOf = (item, p = profile()) => statusFor(item, p, Date.now(), ctx(p));
const levelOf = id => getItem(id)?.level;
const nextLevelAfter = level => (curriculum?.availableLevels || []).find(l => l > level);
const readingsOf = item => item.readings || [];
const studySession = createStudySession({
  getItems: () => items,
  getItem: (id) => getItem(id),
  getProfile: () => profile(),
  saveProfile: (next) => updateProfile(next),
  getLevelOptions: () => levelOptions(),
  reviewStore: typeof localStorage !== 'undefined' ? localStorage : undefined,
  onChange: () => { if (state) render(); },
  now: () => Date.now(),
  random: () => Math.random(),
});
const activeStudyView = () => {
  const v = studySession.view();
  return v.active ? v : null;
};
function renderKanjiReadings(item) {
  if (item.type !== 'kanji') return '';
  const data = KANJI_READINGS[item.character];
  const onyomi = data?.onyomi || [];
  const kunyomi = data?.kunyomi || [];
  const nanori = data?.nanori || [];
  const primaryType = data?.primaryType || (kunyomi.includes(item.readings?.[0]) ? 'kunyomi' : nanori.includes(item.readings?.[0]) ? 'nanori' : 'onyomi');

  return `<div class="kanji-readings-grid">
    <div class="reading-column ${primaryType === 'onyomi' ? 'is-primary' : ''}">
      <span class="reading-column-title">On’yomi</span>
      <p class="reading-column-items ${!onyomi.length ? 'is-none' : ''}" lang="ja">${onyomi.length ? esc(onyomi.join(', ')) : 'None'}</p>
    </div>
    <div class="reading-column ${primaryType === 'kunyomi' ? 'is-primary' : ''}">
      <span class="reading-column-title">Kun’yomi</span>
      <p class="reading-column-items ${!kunyomi.length ? 'is-none' : ''}" lang="ja">${kunyomi.length ? esc(kunyomi.join(', ')) : 'None'}</p>
    </div>
    <div class="reading-column ${primaryType === 'nanori' ? 'is-primary' : ''}">
      <span class="reading-column-title">Nanori</span>
      <p class="reading-column-items ${!nanori.length ? 'is-none' : ''}" lang="ja">${nanori.length ? esc(nanori.join(', ')) : 'None'}</p>
    </div>
  </div>`;
}
const pad2 = n => String(n).padStart(2, '0');
const hoursText = ms => ms >= 864e5 ? `${ms/864e5} day${ms===864e5?'':'s'}` : `${ms/36e5} hours`;
/** Glyph markup: the real character, or a sanitized local SVG for image-only radicals. Never a guessed substitute. */
function glyph(item, alt = 'radical image') {
 if (item?.character) return `<span lang="ja">${esc(item.character)}</span>`;
 const url = isSafeImagePath(item?.characterImage) ? images.get(item.characterImage) : null;
 if (url) return `<img class="glyph-img" src="${esc(url)}" alt="${esc(alt)}">`;
 return `<span class="glyph-missing">${esc(alt === '' ? '' : 'image unavailable')}</span>`;
}
const glyphLength = item => Math.min(4, Math.max(1, Array.from(item?.character || '').length || 1));
const charLenClass = item => `char-len-${glyphLength(item)}`;
const glyphLabel = item => item?.character || 'image radical';
const timeUntil = timestamp => {
 if (!timestamp) return 'After your first lesson';
 const mins = Math.ceil((timestamp-Date.now())/60000);
 if (mins <= 0) return 'Ready now';
 if (mins < 60) return `in ${mins} min`;
 const hours = Math.floor(mins/60), rest = mins%60;
 if (hours < 24) return `in ${hours}h${rest ? ` ${rest}m` : ''}`;
 return `in ${Math.ceil(hours/24)} days`;
};
const prettyDate = timestamp => new Date(timestamp).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
function toast(message) { $('#toast').textContent = message; $('#toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4500); }
function readState() {
 try {
  savedRaw = localStorage.getItem(KEY);
  if (savedRaw) {
   const data=JSON.parse(savedRaw);
   if(data.version!==1 || !Array.isArray(data.profiles) || !data.profiles.length) throw Error('Invalid saved data');
   data.profiles = data.profiles.map(validateProfile);
   if(!data.profiles.some(p=>p.id===data.activeProfileId)) data.activeProfileId=data.profiles[0].id;
   return data;
  }
 } catch(error) { storageOK=false; }
 const p=newProfile('Learner 1');
 return {version:1,activeProfileId:p.id,profiles:[p]};
}
// Lossless: unknown/future subject IDs and extra fields are kept; nothing is filled in or dropped.
function validateProfile(value) { return checkProfile(value); }
function persist(next) {
 if(!storageOK) { toast('Saving is unavailable. Export a backup before you close this tab.'); state=next; return true; }
 try {
  const current=localStorage.getItem(KEY);
  if(current!==savedRaw) { state=readState(); session=null; studySession.reset(); render(); toast('Progress changed in another tab. Your latest saved progress has been loaded. Please retry.'); return false; }
  const raw=JSON.stringify(next); localStorage.setItem(KEY,raw); savedRaw=raw; state=next; return true;
 } catch { storageOK=false; state=next; toast('Your browser could not save. Export a backup before closing.'); return true; }
}
async function updateProfile(p) {
 if (!sync.state.profile && !cloud.getSession()) return persist({...state,profiles:state.profiles.map(x=>x.id===p.id?p:x)});
 const result = await sync.update(p);
 if (result === 'blocked') { toast('Resolve the cloud connection before making more changes.'); return false; }
 return result;
}
function render() {
  const sv = activeStudyView();
  const isReviewing = Boolean((sv && sv.mode === 'review' && sv.phase === 'quiz') || (session && session.mode === 'review' && session.phase === 'quiz'));
  const isLesson = Boolean((sv && sv.mode === 'lesson' && sv.phase !== 'done') || (session && session.mode === 'lesson' && session.phase !== 'done'));
  document.body.classList.toggle('quiz-active', Boolean((sv && sv.phase === 'quiz') || (session && session.phase === 'quiz' && session.mode !== 'context')));
  document.body.classList.toggle('review-active', isReviewing);
  document.body.classList.toggle('lesson-active', isLesson);
  const p=profile(), s=stats(items,p,Date.now(),ctx(p));
  const prevAns = typeof document !== 'undefined' ? document.getElementById('answer') : null;
  const activeQid = sv?.item?.id ?? session?.queue?.[0]?.id;
  const activeQkind = sv ? sv.kind : session?.queue?.[0]?.kind;
  const prevPos = (prevAns && activeQid && prevAns.dataset.qid === activeQid && prevAns.dataset.qkind === activeQkind)
    ? prevAns.selectionStart
    : null;
 $('#app').innerHTML=`
 <a class="skip-link" href="#main">Skip to main content</a>
 <aside class="sidebar">
  <a class="brand" href="#dashboard" aria-label="Komorebi dashboard"><span class="brand-mark">木</span><span>komorebi<small>YOUR DAILY JAPANESE</small></span></a>
  <div class="workspace-label">YOUR STUDY SPACE</div>
  <nav aria-label="Main navigation">
   ${[['dashboard','home','Dashboard'],['library','book','Study library'],['guide','leaf','How it works'],['settings','settings','Settings']].map(([id,i,label])=>`<button class="nav-link ${view===id?'active':''}" data-nav="${id}" ${view===id?'aria-current="page"':''}>${icon(i)}<span>${label}</span>${id==='dashboard'&&s.reviews?`<span class="nav-count">${s.reviews}</span>`:''}</button>`).join('')}
  </nav>
  <div class="sidebar-bottom"><div class="small-sprout">${icon('leaf')}</div><h3>A little, every day.</h3><p>A few quiet minutes can take you a long way.</p><div class="sidebar-line"></div><span class="local-indicator"></span> ${sync.state.profile?(sync.state.error?'Cloud sync needs attention':'Synced to your account'):storageOK?'Guest progress on this device':'Saving unavailable'}</div>
 </aside>
 <div class="main-shell">
  <header class="topbar"><span class="breadcrumb">My learning <span>/</span> <strong>${sv ? (sv.mode==='lesson'?'Lessons':sv.mode==='review'?'Reviews':sv.mode==='placement'?'Placement':'Practice') : session ? (session.mode==='lesson'?'Lessons':session.mode==='review'?'Reviews':session.mode==='placement'?'Placement':session.mode==='context'?'Practice in context':'Practice') : {dashboard:'Dashboard',library:'Study library',guide:'How it works',settings:'Settings'}[view]}</strong></span><div class="header-actions"><span class="level-pill" aria-label="Your level: ${currentLevel(p)}">LEVEL <b>${pad2(currentLevel(p))}</b></span><button class="profile-button" data-action="profiles" aria-label="Your learner account"><span class="avatar">${esc(Array.from(p.name)[0].toUpperCase())}</span><span class="profile-name">${esc(p.name)}</span><span class="down-chevron">⌄</span></button></div></header>
  <main id="main" tabindex="-1">${accountBanner()}${dataBanner()}${!storageOK?'<div class="storage-warning">Your browser could not load or save progress. You can study, but export a backup before closing. Existing saved data has not been overwritten.</div>':''}${sv?renderStudySession(sv):session?renderSession():view==='dashboard'?dashboard(s):view==='library'?library():view==='guide'?guide():settings()}</main>
  <footer><span>木漏れ日 <span class="footer-dot">·</span> Sunlight through the leaves.</span><span>Inspired by WaniKani <span class="footer-dot">·</span> Made for a little daily growth</span></footer>
 </div>`;
 bind();
 if ($('#notification-settings')) mountNotificationSettings();
 if((sv?.phase==='quiz' && (!sv.feedback || sv.feedback.retry)) || (session?.phase==='quiz' && !session.feedback)) {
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
function dashboard(s) {
 const p=profile(), userLevel=currentLevel(p);
 const availableLevels=(curriculum?.availableLevels||[userLevel]).filter(l=>l<=userLevel);
 const minLevel=availableLevels[0]||1;
 if (dashboardLevel==null || dashboardLevel>userLevel || dashboardLevel<minLevel) {
  dashboardLevel = userLevel;
 }
 const selectedLevel = dashboardLevel;
 const lp = levelProgress(items, p, selectedLevel);
 const nextLevel = nextLevelAfter(selectedLevel);
 const levelItems = items.filter(i => i.level === selectedLevel);
 const learnedInLevel = levelItems.filter(i => p.progress[i.id]?.stage > 0).length;
 const nextFailed = nextLevel != null && curriculum?.failedLevels.includes(nextLevel);

 const canPrev = selectedLevel > minLevel;
 const canNext = selectedLevel < userLevel;

 const radPct = lp.radicalTotal ? Math.min(100, Math.round(lp.radicalPassed / lp.radicalTotal * 100)) : 0;
 const kanjiPct = lp.kanjiTotal ? Math.min(100, Math.round(lp.kanjiPassed / lp.kanjiTotal * 100)) : 0;
 const vocabPct = lp.vocabularyTotal ? Math.min(100, Math.round(lp.vocabularyPassed / lp.vocabularyTotal * 100)) : 0;

 const totalItemsInLevel = lp.radicalTotal + lp.kanjiTotal + lp.vocabularyTotal;
 const totalPassedInLevel = lp.radicalPassed + lp.kanjiPassed + lp.vocabularyPassed;
 const itemsLeftInLevel = totalItemsInLevel - totalPassedInLevel;

 let statusIcon = 'check';
 let statusText = '';
 let statusClass = 'passed-incomplete';

 if (selectedLevel < userLevel) {
  if (itemsLeftInLevel === 0) {
   statusClass = 'completed';
   statusText = `You’ve Guru’d all items in Level ${selectedLevel}!`;
  } else {
   statusClass = 'passed-incomplete';
   statusText = `You've passed this level, but there are items you haven't Guru'd yet.`;
  }
 } else if (selectedLevel === userLevel) {
  if (nextLevel == null) {
   statusClass = 'final-level';
   statusIcon = 'spark';
   statusText = 'You’ve reached the last level available in this app. Keep reviewing to grow every subject to Burned.';
  } else if (lp.kanjiPassed >= lp.required) {
   statusClass = 'unlocked';
   statusText = `Level ${nextLevel} is unlocked! (${lp.kanjiPassed} of ${lp.kanjiTotal} kanji Guru’d). Keep reviewing to finish remaining items.`;
  } else {
   statusClass = 'in-progress';
   statusIcon = 'leaf';
   statusText = `${lp.required - lp.kanjiPassed} more kanji at Guru unlock Level ${nextLevel} (${lp.required} of ${lp.kanjiTotal} needed).${nextFailed ? ' Its study data could not be loaded yet.' : ''}`;
  }
 }

 const filteredItems = levelItems.filter(i => i.type === filter);
 const passedInFilter = filter === 'radical' ? lp.radicalPassed : filter === 'kanji' ? lp.kanjiPassed : lp.vocabularyPassed;

 const next = s.nextReviewAt;
 const dailyTarget = dailyLessonTargetOf(p);
 const doneToday = lessonsStartedToday(p);
 const targetMet = dailyTarget > 0 && doneToday >= dailyTarget;
 const remainingToday = dailyTarget > 0 ? Math.max(0, dailyTarget - doneToday) : s.lessons;
 const displayLessons = dailyTarget > 0 ? Math.min(remainingToday, s.lessons) : s.lessons;
 const batchSize = batchSizeOf(p);
 const heroBtnText = targetMet
  ? 'Study extra lessons'
  : (s.learned ? 'Continue learning' : 'Let’s learn something');
 const heroCaptionText = s.lessons === 0
  ? 'Your next lessons unlock as you review.'
  : targetMet
    ? `Daily target reached (${doneToday}/${dailyTarget}). ${s.lessons} more in reserve.`
    : dailyTarget > 0
      ? `${Math.min(batchSize, displayLessons)} small lessons now. ${remainingToday} left of daily goal (${s.lessons} in reserve).`
      : `${Math.min(batchSize, s.lessons)} small lessons. A little progress.`;

  const savedReview = loadReviewSession(p.id);
  const savedRemaining = savedReview ? ((savedReview.unstarted?.length || 0) + new Set(savedReview.queue.map(q => q.id)).size) : 0;
  const reviewCardHtml = (savedReview && savedRemaining > 0)
   ? `<button class="action-card reviews-card is-resume" data-action="resume-reviews"><div class="action-icon">${icon('clock')}</div><div class="action-text"><span>In-progress review</span><strong>${savedRemaining}<small>subjects left · tap to resume</small></strong></div><span class="round-arrow">${icon('arrow')}</span></button>`
   : `<button class="action-card reviews-card" data-action="reviews" ${s.reviews?'':'disabled'}><div class="action-icon">${icon('clock')}</div><div class="action-text"><span>Your reviews</span><strong>${s.reviews}<small>${s.reviews?'ready to remember':next?`next ${timeUntil(next)}`:'start with a lesson'}</small></strong></div><span class="round-arrow">${icon('arrow')}</span></button>`;
  const contextRecord = p.contextPractice?.[CONTEXT_PACK_META.id] || null;
  const packCatalog = typeof CONTEXT_PACKS !== 'undefined' && Array.isArray(CONTEXT_PACKS) ? CONTEXT_PACKS : [CONTEXT_PACK_META];
  const contextCardsHtml = packCatalog.map((meta) => {
   const rec = p.contextPractice?.[meta.id] || null;
   return `<div class="context-pack-card ${rec ? 'is-completed' : ''}"><div class="context-pack-card-head"><div><strong>${esc(meta.title)}</strong>${meta.subtitle ? `<small>${esc(meta.subtitle)}</small>` : ''}</div><span class="context-pack-badge">${esc(meta.label)}</span></div>${meta.patternsSummary ? `<p class="context-pack-patterns" lang="ja">${esc(meta.patternsSummary)}</p>` : ''}${rec ? `<div class="context-pack-status"><span class="context-status-pill is-done">${icon('check')} Completed · ${rec.lastScore.correct}/${rec.lastScore.total} first try${rec.followUp?.attempted ? ` · ${rec.followUp.correct}/${rec.followUp.attempted} follow-up` : ''}</span></div>` : ''}<button class="button secondary full-width" type="button" data-action="context-practice" data-pack="${esc(meta.id)}">${rec ? `Practice ${esc(meta.title)} again` : `Open ${esc(meta.title)}`} · ${esc(meta.label)} ${icon('arrow')}</button></div>`;
  }).join('');

 return `<section class="page-intro"><div><div class="eyebrow">THE EVERYDAY PRACTICE</div><h1>Your Japanese journey</h1><p>One character at a time. One step closer.</p></div><span class="date-label">${new Date().toLocaleDateString('en',{weekday:'short',month:'short',day:'numeric'})}</span></section>
 <section class="hero"><div class="hero-copy"><span class="hero-tag"><span></span> A GOOD DAY TO BEGIN</span><h2>Small steps.<br><em>Lasting knowledge.</em></h2><p>Build your foundation with radicals, bring kanji<br class="desktop-br"> to life, and make new words your own.</p><button class="button primary" data-action="lessons" ${s.lessons?'':'disabled'}>${heroBtnText} ${icon('arrow')}</button><span class="hero-caption">${heroCaptionText}</span></div><div class="hero-art" aria-hidden="true"><div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><div class="orbit orbit-three"></div><span class="art-word word-one">日</span><span class="art-word word-two">山</span><span class="art-word word-three">人</span><span class="tree-tile">木</span><svg class="botanical" viewBox="0 0 180 220"><path d="M88 215C111 161 78 92 114 19"/><path d="M96 172C34 168 37 124 88 130C103 151 96 172 96 172Z"/><path d="M98 130C162 128 158 84 114 91C97 110 98 130 98 130Z"/><path d="M97 85C58 77 65 40 102 54C109 71 97 85 97 85Z"/><path d="M113 41C155 36 146 9 122 15C113 26 113 41 113 41Z"/></svg><span class="vertical-japanese">毎日、少しずつ。</span><span class="art-note">a little growth, every day</span></div></section>
 <section class="action-grid" aria-label="Study actions"><button class="action-card lessons-card" data-action="lessons" ${s.lessons?'':'disabled'}><div class="action-icon">${icon('book')}</div><div class="action-text"><span>Today’s lessons</span><strong>${dailyTarget > 0 ? (targetMet ? `${doneToday}/${dailyTarget}` : `${displayLessons}`) : s.lessons}<small>${dailyTarget > 0 ? (targetMet ? 'goal met · study more' : `left today · ${s.lessons} in reserve`) : 'ready to discover'}</small></strong></div><span class="round-arrow">${icon('arrow')}</span></button>${reviewCardHtml}</section>
 <section class="panel context-panel"><div class="panel-heading"><div><span class="eyebrow">PRACTICE IN CONTEXT · PREVIEW</span><h2>Beginner Grammar Packs</h2></div><div class="context-panel-badges"><span class="context-pack-badge">${esc(CONTEXT_PACK_META.label)}</span>${contextRecord ? `<span class="context-status-pill is-done">${icon('check')} Completed · ${contextRecord.lastScore.correct}/${contextRecord.lastScore.total} first try${contextRecord.followUp?.attempted ? ` · ${contextRecord.followUp.correct}/${contextRecord.followUp.attempted} follow-up` : ''}</span>` : ''}</div></div><p>Use familiar Level 1 words in everyday sentences across four progressive packs. Loaded on demand and separate from spaced reviews—never changes your kanji stages or review dates.</p><div class="context-pack-grid">${contextCardsHtml}</div></section>
 <section class="panel placement-panel"><div class="panel-heading"><div><span class="eyebrow">ALREADY KNOW JAPANESE?</span><h2>Placement check</h2></div></div><p>A short meaning (and reading) quiz. Score ≥90% or a strong streak marks those subjects Guru I so you skip the early waits—without burning them.</p><button class="button secondary" data-action="placement">Start placement ${icon('arrow')}</button></section>
 <div class="dashboard-grid"><div class="dashboard-primary"><section class="panel level-panel">
  <div class="panel-heading">
   <div>
    <span class="eyebrow">BUILDING YOUR FOUNDATION</span>
    <h2>Level Progress</h2>
   </div>
   <div class="level-nav" role="navigation" aria-label="Select level">
    <button type="button" class="level-nav-arrow" data-action="prev-dashboard-level" ${canPrev?'':'disabled'} aria-label="Previous level">
     ${icon('back')}
    </button>
    <label class="level-nav-label" title="Jump to level">
     <select class="level-nav-select" id="dashboard-level-select" aria-label="Current viewed level">
      ${availableLevels.map(l=>`<option value="${l}" ${l===selectedLevel?'selected':''}>Level ${l}${l===userLevel?' · Current':''}</option>`).join('')}
     </select>
     <span class="level-nav-text">Level ${selectedLevel} <span class="nav-caret">▾</span></span>
    </label>
    <button type="button" class="level-nav-arrow" data-action="next-dashboard-level" ${canNext?'':'disabled'} aria-label="Next level">
     ${icon('arrow')}
    </button>
   </div>
  </div>
  <p class="level-progress-sub">Number of items <strong>Guru’d</strong> in this level.</p>

  <div class="level-progress-cards" role="tablist" aria-label="Subject progress by category">
   <button type="button" class="progress-card radical ${filter==='radical'?'selected':''}" data-filter="radical" role="tab" aria-selected="${filter==='radical'}">
    <div class="progress-card-head">
     <span class="progress-card-badge radical">部</span>
     <span class="progress-card-name">Radicals</span>
    </div>
    <div class="progress-card-track" role="progressbar" aria-valuenow="${lp.radicalPassed}" aria-valuemin="0" aria-valuemax="${lp.radicalTotal}">
     <span class="progress-card-fill radical" style="width:${radPct}%"></span>
    </div>
    <div class="progress-card-foot">
     <strong>${lp.radicalPassed}/${lp.radicalTotal}</strong>
     <span class="see-all">See All <i>›</i></span>
    </div>
   </button>

   <button type="button" class="progress-card kanji ${filter==='kanji'?'selected':''}" data-filter="kanji" role="tab" aria-selected="${filter==='kanji'}">
    <div class="progress-card-head">
     <span class="progress-card-badge kanji">字</span>
     <span class="progress-card-name">Kanji</span>
    </div>
    <div class="progress-card-track" role="progressbar" aria-valuenow="${lp.kanjiPassed}" aria-valuemin="0" aria-valuemax="${lp.kanjiTotal}">
     <span class="progress-card-fill kanji" style="width:${kanjiPct}%"></span>
     ${selectedLevel===userLevel && nextLevel!=null && lp.kanjiTotal ? `<i class="unlock-mark" style="left:${lp.required/lp.kanjiTotal*100}%" title="90% threshold to unlock Level ${nextLevel}"></i>` : ''}
    </div>
    <div class="progress-card-foot">
     <strong>${lp.kanjiPassed}/${lp.kanjiTotal}</strong>
     <span class="see-all">See All <i>›</i></span>
    </div>
   </button>

   <button type="button" class="progress-card vocabulary ${filter==='vocabulary'?'selected':''}" data-filter="vocabulary" role="tab" aria-selected="${filter==='vocabulary'}">
    <div class="progress-card-head">
     <span class="progress-card-badge vocabulary">語</span>
     <span class="progress-card-name">Vocabulary</span>
    </div>
    <div class="progress-card-track" role="progressbar" aria-valuenow="${lp.vocabularyPassed}" aria-valuemin="0" aria-valuemax="${lp.vocabularyTotal}">
     <span class="progress-card-fill vocabulary" style="width:${vocabPct}%"></span>
    </div>
    <div class="progress-card-foot">
     <strong>${lp.vocabularyPassed}/${lp.vocabularyTotal}</strong>
     <span class="see-all">See All <i>›</i></span>
    </div>
   </button>
  </div>

  <div class="level-status-banner ${statusClass}">
   <span class="status-banner-icon">${icon(statusIcon)}</span>
   <p>${esc(statusText)}</p>
  </div>

  <div class="level-grid-head">
   <span class="level-grid-title">${TYPES[filter]} <small>· Level ${selectedLevel}</small></span>
   <span class="level-grid-count">${passedInFilter} / ${filteredItems.length} items Guru’d</span>
  </div>

  <div class="subject-grid ${filter==='vocabulary'?'is-vocabulary':''}">
   ${filteredItems.map(i=>tile(i)).join('')}
  </div>

  <div class="panel-foot">
   <div class="legend">
    <span class="legend-srs-item"><i class="legend-srs-guru"></i> Guru+</span>
    <span class="legend-srs-item"><i class="legend-srs-apprentice"></i> Apprentice</span>
    <span class="legend-dot locked"></span> Locked
   </div>
   <button class="text-button" data-nav="library">Explore all subjects ${icon('arrow')}</button>
  </div>
 </section>
 <section class="panel growth-panel"><div class="panel-heading"><h2>Your growing knowledge</h2>${icon('leaf')}</div><div class="srs-grid">${[{name:'Apprentice',start:1,end:4},{name:'Guru',start:5,end:6},{name:'Master',start:7,end:7},{name:'Enlightened',start:8,end:8},{name:'Burned',start:9,end:9}].map((g,n)=>`<div class="srs-stat srs-${n}"><span class="srs-dot"></span><strong>${Object.values(p.progress).filter(x=>x&&x.stage>=g.start&&x.stage<=g.end).length}</strong><span>${g.name}</span></div>`).join('')}</div></section></div>
 <aside class="dashboard-secondary"><section class="panel upcoming-panel"><div class="panel-heading"><h2>Coming up</h2>${icon('clock')}</div><span class="eyebrow">NEXT 24 HOURS</span>${upcoming(p)}<div class="quiet-note">${icon('leaf')}<span>${next?'A little space helps a memory take root.':'Finish your first lessons and your review schedule will grow here.'}</span></div></section>${daysStudiedCard(p)}</aside></div>`;
}
function daysStudiedCard(p) {
 const count = daysStudiedOf(p);
 const studiedToday = hasStudiedToday(p);
 const milestones = [10, 20, 30, 40, 50, 75, 100, 150, 200, 250, 300, 365, 500, 1000];
 const nextMilestone = milestones.find(m => m > count) || (Math.floor(count / 50) + 1) * 50;
 const prevMilestone = [...milestones].reverse().find(m => m <= count) || 0;
 const milestoneRange = Math.max(1, nextMilestone - prevMilestone);
 const progressInMilestone = Math.max(0, count - prevMilestone);
 const milestonePct = Math.min(100, Math.round((progressInMilestone / milestoneRange) * 100));
 const daysLeft = nextMilestone - count;
 return `<section class="panel days-card"><div class="panel-heading"><div><span class="eyebrow">STUDY HABIT</span><h2>Consistency</h2></div>${icon('leaf')}</div><div class="days-stat-container"><div class="days-stat-number">${count}</div><div class="days-stat-meta"><span class="days-stat-label">total days studied</span><span class="days-badge ${studiedToday ? 'is-today' : ''}">${studiedToday ? `${icon('check')} Studied today` : 'Ready for today'}</span></div></div><div class="days-milestone"><div class="days-milestone-header"><span>Next milestone: <strong>${nextMilestone} days</strong></span><small>${daysLeft} day${daysLeft === 1 ? '' : 's'} to go</small></div><div class="progress-track" aria-label="Progress towards ${nextMilestone} days"><span style="width:${milestonePct}%"></span></div></div><p class="days-card-quote">“Small steps every day build lasting knowledge.”</p><button class="text-button" data-nav="guide">How spaced practice works ${icon('arrow')}</button></section>`;
}
function tile(item) {
 const st=statusOf(item);
 const cl=charLenClass(item);
 const srsIndicator = st.stage >= 5
  ? `<span class="tile-srs-bar is-guru" title="${esc(st.stageName)}"></span>`
  : st.stage > 0
  ? `<span class="tile-srs-bar is-apprentice" title="${esc(st.stageName)}"><i class="${st.stage>=1?'on':''}"></i><i class="${st.stage>=2?'on':''}"></i><i class="${st.stage>=3?'on':''}"></i><i class="${st.stage>=4?'on':''}"></i></span>`
  : '';
 return `<button class="subject-tile ${item.type} ${cl} ${st.state==='locked'?'is-locked':''} ${st.stage>=5?'is-guru':''}" data-char-len="${glyphLength(item)}" data-item="${esc(item.id)}" title="${esc(item.meaning)} · ${esc(st.state==='locked'?'Locked':st.stageName)}" aria-label="${esc(glyphLabel(item))}, ${esc(item.meaning)}, ${esc(st.state==='locked'?'locked':st.stageName)}"><span class="tile-glyph">${glyph(item,'')}</span>${st.state==='locked'?icon('lock'):''}${srsIndicator}</button>`;
}
function upcoming(p) {
 const now=Date.now(), active=Object.values(p.progress).filter(x=>x&&x.stage<9).length||1, spans=[{label:'Now',min:-Infinity,max:0},{label:'In 4 hours',min:0,max:4},{label:'In 8 hours',min:4,max:8},{label:'Later today',min:8,max:24}];
 return `<div class="forecast">${spans.map((s,index)=>{const count=Object.values(p.progress).filter(x=>x&&x.stage<9 && (x.availableAt-now)/36e5>s.min && (x.availableAt-now)/36e5<=s.max).length;return `<div class="forecast-row"><span>${s.label}</span><div class="forecast-track"><span style="width:${count?Math.max(12,count/active*100):0}%"></span></div><strong>${count}</strong></div>`;}).join('')}</div>`;
}
function libraryItems() {
 const lvl=libraryLevel??currentLevel();
 return items.filter(i=>(lvl==='all'||i.level===lvl));
}
function library() {
 const p=profile(), learner=currentLevel(p), lvl=libraryLevel??learner;
 const filtered=libraryItems().filter(i=>(filter==='all'||i.type===filter) && matchesSearch(i,search));
 const pages=Math.max(1,Math.ceil(filtered.length/LIBRARY_PAGE_SIZE)); if(libraryPage>=pages)libraryPage=pages-1;
 const start=libraryPage*LIBRARY_PAGE_SIZE, shown=filtered.slice(start,start+LIBRARY_PAGE_SIZE);
 const failed=lvl!=='all'&&curriculum?.failedLevels.includes(lvl);
 const levelChoices=(curriculum?.availableLevels||[]).map(l=>`<option value="${l}" ${lvl===l?'selected':''}>Level ${l}${curriculum.failedLevels.includes(l)?' · not loaded':l>learner?' · locked':l===learner?' · your level':''}</option>`).join('');
 const total=curriculum?.counts.total??items.length, levelsCount=curriculum?.loadedLevels.length||1;
 return `<section class="page-intro"><div><div class="eyebrow">A PLACE TO EXPLORE</div><h1>Study library</h1><p>Browse all ${total.toLocaleString('en')} subjects across ${levelsCount} level${levelsCount===1?'':'s'}. Browsing never unlocks lessons.</p></div><button class="button secondary" data-action="practice">${icon('play')} Free practice</button></section><section class="panel library-panel"><div class="library-toolbar"><label class="level-select"><span>Level</span><select id="library-level" aria-label="Browse level"><option value="all" ${lvl==='all'?'selected':''}>All levels</option>${levelChoices}</select></label><div class="type-tabs">${[['all','All subjects'],...Object.entries(TYPES)].map(([t,l])=>`<button data-filter="${t}" class="${filter===t?'selected':''}">${l}</button>`).join('')}</div><label class="search-box"><span class="sr-only">Search subjects</span><input id="search" type="search" placeholder="Search characters, meanings or readings…" value="${esc(search)}"></label></div>${lvl!=='all'&&lvl>learner?`<p class="small-note library-note">Level ${lvl} is browse-only for now. Its lessons open when you reach Level ${lvl}.</p>`:''}<p class="library-count" aria-live="polite">${filtered.length?`Showing ${start+1}–${start+shown.length} of ${filtered.length.toLocaleString('en')}`:''}</p><div class="library-list">${shown.map(i=>{const st=statusOf(i,p);const cl=charLenClass(i);return `<button class="library-row" data-item="${esc(i.id)}" aria-label="${esc(glyphLabel(i))}, ${esc(i.meaning)}, Level ${esc(i.level)}, ${esc(st.state==='locked'?'Locked':st.state==='lesson'?'Ready to learn':st.stageName)}"><span class="library-character ${i.type} ${cl}">${glyph(i,'')}</span><span class="library-meaning"><strong>${esc(i.meaning)}</strong><small>${i.type==='radical'?'Radical · building block':esc(readingsOf(i).join(' / '))}</small></span><span class="subject-label ${i.type}">${i.type}</span><span class="status-label">L${esc(i.level)} · ${st.state==='locked'?'Locked':st.state==='lesson'?'Ready to learn':esc(st.stageName)}</span>${icon('chevron')}</button>`}).join('')||`<div class="empty-state">${failed?`Level ${lvl} could not be loaded. Your saved progress for it is kept. Reload to try again.`:'No subjects found. Try a character, meaning, or reading.'}</div>`}</div>${pages>1?`<nav class="pager" aria-label="Library pages"><button class="button secondary" data-page="prev" ${libraryPage===0?'disabled':''}>${icon('back')} Previous</button><span>Page ${libraryPage+1} of ${pages}</span><button class="button secondary" data-page="next" ${libraryPage>=pages-1?'disabled':''}>Next ${icon('arrow')}</button></nav>`:''}</section><p class="page-note">Free practice explores the visible list without changing your review schedule.</p>`;
}
function guide() {
 return `<section class="page-intro"><div><div class="eyebrow">FAMILIAR RHYTHM, YOUR OWN PACE</div><h1>A little practice goes a long way.</h1><p>A learning loop inspired by the WaniKani process you know.</p></div></section><div class="guide-grid"><section class="panel guide-section"><span class="number-label">01</span><h2>Learn the little pieces</h2><p>Start with a small batch of radicals. Read the memory story, then prove you remember with a short quiz. Radicals only need a meaning; kanji and vocabulary need both a meaning and a reading.</p></section><section class="panel guide-section"><span class="number-label">02</span><h2>Give your memory some space</h2><p>After you finish a lesson quiz, the item enters Apprentice. Your first review appears in 2 hours on Levels 1–2 and in 4 hours from Level 3. Correct reviews gradually increase the time before you see it again. Misses lower the stage and bring it back sooner.</p></section><section class="panel guide-section"><span class="number-label">03</span><h2>Build on what you remember</h2><p>When a radical reaches Guru, it can unlock kanji that use it. Guru kanji unlock vocabulary. When 90% of a level’s kanji have reached Guru, the next level opens. Earned unlocks stay earned even if a stage later drops.</p></section><section class="panel guide-section"><span class="number-label">04</span><h2>Make it a family habit</h2><p>Each learner has separate progress. Sign in with your email and password to save progress to your account and continue on another device. Guest profiles stay in this browser. Export a backup from Settings whenever you want an extra copy.</p></section></div><section class="panel schedule-panel"><h2>The review rhythm</h2><p>Each label shows the wait at that stage. Levels 1–2 use WaniKani’s faster Apprentice timing; Level 3 onward uses the standard timing.</p>${[['Levels 1–2',['2 hours','4 hours','8 hours','23 hours']],['Level 3 and up',['4 hours','8 hours','23 hours','47 hours']]].map(([label,early])=>`<h3 class="schedule-label">${label}</h3><div class="schedule-flow">${[...early.map((d,n)=>`Apprentice ${n+1}|${d}`),'Guru 1|6 days 23 hours','Guru 2|13 days 23 hours','Master|29 days 23 hours','Enlightened|119 days 23 hours','Burned|Remembered'].map(t=>{const [n,d]=t.split('|');return `<div><strong>${n}</strong><span>${d}</span></div>`}).join('')}</div>`).join('')}<p class="page-note">This is an independent study app, not an official WaniKani client. Review times are kept exactly as scheduled when the app is updated.</p><a class="text-button" href="https://knowledge.wanikani.com/wanikani/srs-stages/" target="_blank" rel="noopener noreferrer">WaniKani’s SRS stages ${icon('arrow')}</a></section>`;
}
function settings() {
 const p=profile(), unknown=curriculum?unknownProgressIds(p,curriculum.knownIds).length:0, c=curriculum?.counts||{radical:0,kanji:0,vocabulary:0}, lv=curriculum?.loadedLevels||[];
 return `<section class="page-intro"><div><div class="eyebrow">MAKE YOURSELF AT HOME</div><h1>Your study space</h1><p>A pace that fits you, and progress that stays yours.</p></div></section><div class="settings-grid"><section class="panel settings-section"><h2>Learner profile</h2><p>${sync.state.profile?'Your account keeps your lessons and reviews in sync.':'Guest profiles have separate progress on this browser.'}</p><label class="field-label" for="profile-name">Your name</label><form id="rename-form" class="inline-form"><input id="profile-name" required maxlength="40" value="${esc(p.name)}"><button class="button secondary">Save name</button></form><label class="field-label" for="days-studied-input">Total days studied</label><form id="days-studied-form" class="inline-form"><input id="days-studied-input" type="number" min="0" max="99999" value="${daysStudiedOf(p)}" required><button class="button secondary">Save days</button></form><button class="text-button" data-action="profiles">${icon('people')} ${sync.state.profile?'Manage account':'Manage guest learners'}</button><hr><h2>Lesson size</h2><p>Choose how many new subjects to learn in one sitting.</p><div class="batch-options">${[3,5,10].map(n=>`<button class="${batchSizeOf(p)===n?'selected':''}" data-batch="${n}" aria-pressed="${batchSizeOf(p)===n}">${n}<small>subjects</small></button>`).join('')}</div><hr><h2>Daily lesson target</h2><p>Pace your new lessons per day like WaniKani to prevent review avalanches.</p><div class="batch-options">${[5,10,15,20,0].map(n=>`<button class="${dailyLessonTargetOf(p)===n?'selected':''}" data-daily-target="${n}" aria-pressed="${dailyLessonTargetOf(p)===n}">${n===0?'Off':n}<small>${n===0?'unlimited':'per day'}</small></button>`).join('')}</div><hr><h2>Review batch size</h2><p>Choose how many due reviews to tackle in one sitting.</p><div class="batch-options">${[10,20,50,0].map(n=>`<button class="${reviewBatchSizeOf(p)===n?'selected':''}" data-review-batch="${n}" aria-pressed="${reviewBatchSizeOf(p)===n}">${n===0?'All':n}<small>${n===0?'due reviews':'subjects'}</small></button>`).join('')}</div></section><section class="panel settings-section"><h2>Keep your progress safe</h2><p>${sync.state.profile?'Your progress is saved to your cloud account after each completed lesson batch or review item. A backup gives you an extra copy.':'You’re using a guest profile. Progress lives in this browser until you sign in and transfer it to an empty account.'}</p>${sync.state.profile?`<div class="cloud-account">${icon('check')}<span><strong>${esc(cloud.getSession()?.user.email||'Your account')}</strong><small>${sync.state.error?'Sync needs attention':'Cloud progress connected'}</small></span></div><button class="text-button" data-action="change-password">${icon('lock')} Change password</button>`:`<button class="button secondary full-width" data-action="account">${icon('people')} Sign in to sync progress</button>`}<button class="button primary full-width" data-action="export">${icon('download')} Export my progress</button><label class="button secondary full-width import-label">Import a backup<input id="import-file" type="file" accept=".json,application/json" class="sr-only"></label>${unknown?`<p class="small-note">${unknown} saved subject${unknown===1?'':'s'} belong to levels that aren’t loaded in this version. They are kept safely in your progress and backups.</p>`:''}<p class="small-note">${sync.state.profile?'Import is available for an empty cloud account. Existing cloud progress is never replaced by an import.':'Importing adds a new guest profile. Sign in to an empty account to transfer your guest progress to the cloud.'}</p><hr><h2>Review reminders</h2><div id="notification-settings" aria-live="polite">Checking notification support…</div><hr><h2>Already know Japanese?</h2><p>Run a placement check on your current level (and earlier ones). Strong scores mark items Guru I—dependents unlock, early 2-hour waits are skipped, and later reviews stay light.</p><button class="button secondary full-width" data-action="placement">Start placement check</button><hr><h2>About this little space</h2><p>Komorebi (木漏れ日) means sunlight filtering through leaves. This version includes ${c.radical.toLocaleString('en')} radicals, ${c.kanji.toLocaleString('en')} kanji, and ${c.vocabulary.toLocaleString('en')} vocabulary words${lv.length?` across Level${lv.length===1?` ${lv[0]}`:`s ${lv[0]}–${lv[lv.length-1]}`}`:''}.</p><p class="small-note">Study explanations are from your supplied WaniKani export. WaniKani is a trademark of Tofugu LLC. This app is independent and unaffiliated.</p></section></div>`;
}
function renderComponents(item) {
  if (!item?.components?.length) return '';
  return `<section class="info-section">
    <span class="eyebrow info-eyebrow">BUILDING BLOCKS</span>
    <div class="component-list">
      ${item.components.map(c => {
        const comp = getItem(c.id);
        const compType = comp?.type || (c.id?.startsWith('radical:') ? 'radical' : 'kanji');
        const compGlyph = comp ? glyph(comp, '') : (c.character ? `<span lang="ja">${esc(c.character)}</span>` : '');
        const compName = esc(comp?.meaning || c.name || '');
        return `<button type="button" class="component-chip ${compType}" data-action="view-subject" data-item="${esc(c.id)}" title="${compName} (${compType})">
          <b>${compGlyph}</b>
          <span class="component-name">
            <strong>${compName}</strong>
            <small>${compType}</small>
          </span>
        </button>`;
      }).join('')}
    </div>
  </section>`;
}
function subjectDetails(item, context='detail') {
  const st=statusOf(item);
  const cl=charLenClass(item);
  return `<div class="subject-banner ${item.type} ${cl}"><span class="subject-kind">${item.type} <span>•</span> LEVEL ${esc(item.level)}</span><div class="big-character ${cl}">${glyph(item,`${item.meaning} radical`)}</div><h2>${esc(item.meaning)}</h2>${readingsOf(item).length?`<p class="banner-reading" lang="ja">${esc(readingsOf(item).join(' ・ '))}</p>`:''}</div><div class="subject-content"><section><span class="eyebrow">MEANING</span><h3>${esc((item.meanings||[item.meaning]).join(' · '))}</h3><p>${esc(item.meaningMnemonic)||'Look closely at the character and connect its shape with its meaning.'}</p></section>${item.type!=='radical'?`<section><span class="eyebrow">${item.type==='kanji'?'READINGS':'READING'}</span>${item.type==='kanji'&&KANJI_READINGS[item.character]?renderKanjiReadings(item):`<h3 lang="ja">${esc(readingsOf(item).join(' ・ '))}</h3>`}<p>${esc(item.readingMnemonic)}</p>${item.type!=='kanji'&&item.otherReadings?.length?`<p class="small-note">Other readings: <span lang="ja">${esc(item.otherReadings.join(' ・ '))}</span>.</p>`:''}</section>`:''}${renderComponents(item)}${item.sentences?.length?`<section><span class="eyebrow">IN CONTEXT</span>${item.sentences.map(s=>`<div class="sentence"><p lang="ja">${esc(s.japanese)}</p><small>${esc(s.english)}</small></div>`).join('')}</section>`:''}${context==='detail'?`<section class="subject-status"><strong>${st.state==='locked'?'Not unlocked yet':st.state==='lesson'?'Ready for your lessons':esc(st.stageName)}</strong><p>${st.state==='locked'?(st.unmetDependencies.length?`First reach Guru with: ${st.unmetDependencies.map(id=>esc(getItem(id)?`${getItem(id).meaning} (Level ${getItem(id).level})`:id)).join(', ')}.`:`Opens when you reach Level ${esc(item.level)}.`):st.availableAt?`Next review: ${prettyDate(st.availableAt)}`:'Every small step counts.'}</p></section>`:''}${!hasPassed(profile().progress[item.id])&&session?.mode!=='context'?`<div class="know-actions"><button class="button secondary full-width" type="button" data-action="mark-known" data-item="${esc(item.id)}">Already know this · mark Guru</button>${context==='lesson'?'':`<p class="small-note">Skips early Apprentice waits. Sets Guru I so dependents unlock; light reviews stay on the schedule.</p>`}</div>`:''}${item.sourceUrl && safeHref(item.sourceUrl) ? `<a class="source-link" href="${esc(safeHref(item.sourceUrl))}" target="_blank" rel="noopener noreferrer">View the original on WaniKani ↗</a>` : ''}</div>`;
}
function openSubject(id) {
  const item=getItem(id); if(!item)return;
  const modal=$('#modal');modal.className='subject-dialog';modal.innerHTML=`<button class="modal-close" data-close aria-label="Close subject">${icon('close')}</button><span id="modal-title" class="sr-only">${esc(item.meaning)} details</span>${subjectDetails(item)}`;modal.showModal(); $('[data-close]',modal).onclick=()=>modal.close();
  modal.querySelectorAll('[data-action="mark-known"]').forEach(b=>b.onclick=async()=>{const id=b.dataset.item;if(id)await markKnown(id);});
  modal.querySelectorAll('[data-action="view-subject"]').forEach(b=>b.onclick=()=>{const id=b.dataset.item;if(id)openSubject(id);});
}
function openProfiles() {
 if (cloud.getSession()) { openAccount(); return; }
 const modal=$('#modal');modal.className='profiles-dialog';modal.innerHTML=`<button class="modal-close" data-close aria-label="Close profiles">${icon('close')}</button><span class="eyebrow">YOUR FAMILY’S STUDY SPACE</span><h2 id="modal-title">Who’s learning today?</h2><p>Separate progress for every learner on this browser.</p><div class="profile-list">${state.profiles.map(p=>`<button data-profile="${esc(p.id)}"><span class="avatar">${esc(Array.from(p.name)[0].toUpperCase())}</span><span><strong>${esc(p.name)}</strong><small>${Object.keys(p.progress).length} subjects learned</small></span>${p.id===profile().id?icon('check'):icon('chevron')}</button>`).join('')}</div><form id="add-profile"><label class="field-label" for="new-name">Add a learner</label><div class="inline-form"><input id="new-name" placeholder="Your brother’s name" required maxlength="40"><button class="button primary">${icon('plus')} Add</button></div></form><p class="small-note">These are guest profiles on this browser. For accounts that sync across devices, sign in.</p><button class="button secondary full-width" id="guest-signin">Sign in to your account</button>`;modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();
 $('#guest-signin').onclick=()=>{modal.close();openAccount();};
 modal.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>{if(!leaveSession())return;if(persist({...state,activeProfileId:b.dataset.profile})){session=null;dashboardLevel=null;modal.close();render();}});
 $('#add-profile',modal).onsubmit=e=>{e.preventDefault();if(!leaveSession())return;const name=$('#new-name').value.trim();if(!name)return;const p=newProfile(name);if(persist({...state,activeProfileId:p.id,profiles:[...state.profiles,p]})){session=null;dashboardLevel=null;modal.close();render();toast(`Welcome, ${name}. Your journey starts here.`);}};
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
  if (outcome.levelUnlocked) {
    setTimeout(() => toast(`Level ${outcome.levelUnlocked} is unlocked. New lessons are ready to grow.`), 0);
  }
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
  if (busy || (sync.state.profile && sync.state.error)) { toast('Resolve cloud sync first so your progress can be saved safely.'); return; }
  if (session && session.phase !== 'done' && !window.confirm(LEAVE_MESSAGE)) return;
  // The level tested is fixed here; graduation offers and labels use it even if passing
  // the quiz unlocks the next level.
  const level = currentLevel(profile());
  const sample = selectPlacementSample(items, profile(), { maxLevel: level, size: PLACEMENT_SAMPLE_SIZE });
  if (!sample.length) { toast('Everything up to your level is already Guru or higher.'); return; }
  const queue = buildQuizQueue(sample);
  session = {
    mode: 'placement',
    phase: 'quiz',
    placementLevel: level,
    placementExpected: queue.map((q) => ({ ...q })),
    selected: sample,
    queue,
    position: 0,
    finished: [],
    mistakes: {},
    answers: 0,
    correct: 0,
    placementAnswers: [],
    feedback: null,
  };
  render();
  window.scrollTo(0, 0);
}

async function finishPlacement(from = session) {
  const s = from;
  // Only a running placement quiz can finish, so a second call while saving or done does nothing.
  if (!s || s.mode !== 'placement' || s.phase !== 'quiz') return;
  // Level captured at placement start (fallback: the level before this save, never after).
  const level = Number.isInteger(s.placementLevel) ? s.placementLevel : currentLevel(profile());
  const scored = scorePlacement(s.placementAnswers || [], { expected: s.placementExpected });
  const result = { placementScore: scored, graduateLevel: level, feedback: null };
  if (!scored.passed) {
    session = { ...s, ...result, phase: 'done', placementGranted: [] };
    render();
    return;
  }
  const owner = profile().id;
  let next = markAsGuruMany(profile(), scored.grantIds, levelOf, Date.now());
  next = withLevelRecord(next);
  // B1: an explicit saving state is installed before the save, so every render during it
  // (including the cloud sync's settle → onChange → render) is valid. No result is shown
  // until the save has resolved.
  const saving = { ...s, ...result, phase: 'saving', queue: [] };
  session = saving;
  render();
  const saved = await updateProfile(next);
  // Replaced during the save (save error, account change, another tab, or the learner left):
  // that owner of the screen decides what is shown.
  if (session !== saving) return;
  if (profile().id !== owner) { session = null; render(); return; }
  if (!saved) {
    // Not saved (e.g. sync blocked). Cloud save errors that keep a pending draft go through
    // onSaveError, which already closed the session above.
    session = { ...saving, phase: 'done', placementGranted: [], placementSaveFailed: true };
    render();
    return;
  }
  const cands = graduateLevelCandidates(items, next, level, ctx(next));
  session = {
    ...saving,
    phase: 'done',
    placementGranted: scored.grantIds,
    graduateCandidates: cands,
  };
  render();
}

async function graduatePlacementLevel() {
  const s = session;
  if (!s?.graduateCandidates?.length) return;
  const ids = s.graduateCandidates.map((i) => i.id);
  const level = s.graduateLevel;
  if (!window.confirm(`Also mark ${ids.length} more unlocked subject${ids.length===1?'':'s'} on Level ${level} as Guru I?`)) return;
  let next = markAsGuruMany(profile(), ids, levelOf, Date.now());
  next = withLevelRecord(next);
  if (!await updateProfile(next)) return;
  session = { ...s, graduateCandidates: [], placementExtra: ids.length };
  render();
  toast(`Marked ${ids.length} more Level ${level} subject${ids.length===1?'':'s'} Guru I.`);
}

async function beginContextPractice(packId = CONTEXT_PACK_META.id) {
  if (busy || (sync.state.profile && sync.state.error)) {
    toast('Resolve cloud sync first so your progress can be saved safely.');
    return;
  }
  if (session && session.phase !== 'done' && !leaveSession()) return;
  const targetPackId = packId || CONTEXT_PACK_META.id;
  const meta = typeof getContextPackMeta === 'function' ? getContextPackMeta(targetPackId) : null;
  setBusy(true, 'Opening practice pack…');
  let pack;
  try {
    pack = await loadContextPack({ packId: targetPackId, path: meta?.path });
  } catch (error) {
    setBusy(false);
    toast(error.message || 'Practice pack could not be loaded right now. Your lessons and reviews are still ready.');
    return;
  }
  setBusy(false);
  session = createContextSession(pack);
  if (history.state?.session) historyCall('replaceState', { view, session: true }, urlForView(view));
  else historyCall('pushState', { view, session: true }, urlForView(view));
  render();
  window.scrollTo(0, 0);
}

function chooseContextAnswer(choiceId) {
  if (!session || session.mode !== 'context' || session.phase !== 'quiz' || busy) return;
  session = selectContextChoice(session, choiceId);
  render();
  requestAnimationFrame(() => {
    const q = session?.questions?.[session.position];
    if (q && session?.resolved?.[q.id]) {
      $('[data-action="next-context-question"]')?.focus({ preventScroll: true });
    } else if (q && session?.awaitingFollowUp?.[q.id] && !session.inFollowUp) {
      $('[data-action="start-context-followup"]')?.focus({ preventScroll: true });
    }
  });
}

function beginContextFollowUp() {
  if (!session || session.mode !== 'context' || session.phase !== 'quiz' || busy) return;
  session = startContextFollowUp(session);
  render();
  window.scrollTo(0, 0);
}

function toggleContextReading() {
  if (!session || session.mode !== 'context' || session.phase !== 'quiz') return;
  session = { ...session, showReading: !session.showReading };
  render();
}

function toggleWordHelp(wordIndex) {
  if (!session || session.mode !== 'context' || session.phase !== 'quiz') return;
  session = setContextWordHelp(session, wordIndex);
  render();
}

async function nextContextQuestion() {
  if (!session || session.mode !== 'context' || session.phase !== 'quiz' || busy) return;
  const q = session.questions[session.position];
  if (!q || !session.resolved?.[q.id]) {
    if (q && session.awaitingFollowUp?.[q.id] && !session.inFollowUp) {
      toast('Try the follow-up question for this grammar point before moving on.');
    } else {
      toast('Choose an answer and read the explanation before moving on.');
    }
    return;
  }
  if (session.position < session.questions.length - 1) {
    session = {
      ...session,
      position: session.position + 1,
      inFollowUp: false,
      showReading: false,
      activeWordHelp: null,
      selectedChoice: null,
      feedback: null,
    };
    render();
    window.scrollTo(0, 0);
    return;
  }
  await finishContextPractice(session);
}

async function finishContextPractice(from = session) {
  const s = from;
  if (!s || s.mode !== 'context' || s.phase !== 'quiz') return;
  const score = scoreContextSession(s);
  if (!score.complete) return;
  const owner = profile().id;
  const next = recordContextCompletion(profile(), s.pack, score, Date.now());
  const saving = { ...s, score, phase: 'saving', feedback: null };
  session = saving;
  render();
  const saved = await updateProfile(next);
  if (session !== saving) return;
  if (profile().id !== owner) { session = null; render(); return; }
  session = {
    ...saving,
    phase: 'done',
    contextSaveFailed: !saved,
  };
  render();
  window.scrollTo(0, 0);
}

function renderContextSession(s) {
  if (s.phase === 'saving') {
    return `<section class="session-done session-saving" aria-busy="true"><div class="done-icon">${icon('clock')}</div><span class="eyebrow">PRACTICE IN CONTEXT</span><h1>Saving your practice completion…</h1><p role="status">Please keep this page open. Your summary appears as soon as it is saved.</p></section>`;
  }
  if (s.phase === 'done') {
    const score = s.score || scoreContextSession(s);
    const fu = score.followUp || { attempted: 0, correct: 0, workedExamplesShown: 0, items: {} };
    const followUpSentence = fu.attempted > 0
      ? ` On the follow-up questions for the ${fu.attempted} missed item${fu.attempted === 1 ? '' : 's'}, you understood ${fu.correct} of ${fu.attempted}${fu.workedExamplesShown ? ` and reviewed ${fu.workedExamplesShown} worked example${fu.workedExamplesShown === 1 ? '' : 's'}` : ''}.`
      : '';
    const recapRows = s.questions.map((qItem, idx) => {
      const pat = s.pack.patterns[qItem.patternIndex];
      const firstOk = s.firstAttempts?.[qItem.id] === true;
      const fuRes = s.followUpResults?.[qItem.id] || fu.items?.[qItem.id] || null;
      const statusBadge = firstOk
        ? `<span class="context-recap-badge is-correct">First try: Correct</span>`
        : `<span class="context-recap-badge is-missed">First try: Missed</span>`;
      const followUpBadge = !firstOk && fuRes
        ? (fuRes.correct
          ? `<span class="context-recap-badge is-followup-ok">Follow-up: Understood</span>`
          : `<span class="context-recap-badge is-worked">Follow-up: Missed · Worked example reviewed</span>`)
        : '';
      return `<li class="context-recap-item"><div class="context-recap-main"><strong>Q${idx + 1} · <span lang="ja">${esc(pat.pattern)}</span></strong><span class="context-recap-jp" lang="ja">${esc(qItem.japanese)}</span></div><div class="context-recap-badges">${statusBadge}${followUpBadge}</div></li>`;
    }).join('');
    const sourcesHtml = s.pack.sources?.length
      ? `<details class="context-sources"><summary>Optional lesson sources &amp; notes</summary><ul>${s.pack.sources.map((src) => `<li>${esc(src)}</li>`).join('')}</ul></details>`
      : '';
    const catalog = typeof CONTEXT_PACKS !== 'undefined' && Array.isArray(CONTEXT_PACKS) ? CONTEXT_PACKS : [];
    const curPackIdx = catalog.findIndex((pItem) => pItem.id === s.pack.id);
    const nextPackMeta = curPackIdx >= 0 && curPackIdx < catalog.length - 1 ? catalog[curPackIdx + 1] : null;
    return `<section class="session-done context-done"><div class="done-icon">${icon('check')}</div><span class="eyebrow">PRACTICE IN CONTEXT · ${esc(s.pack.title.toUpperCase())}</span><h1>Practice complete.</h1><p>${score.correct} of ${score.total} answered right on the first attempt.${followUpSentence}${s.contextSaveFailed ? ' Your completion could not be saved right now, so your profile is unchanged.' : ' Saved to your learner profile under Practice in context. Your kanji stages and review dates are unchanged.'}</p><div class="result-cards"><div><strong>${score.correct}/${score.total}</strong><span>correct on first attempt</span></div><div><strong>${fu.attempted ? `${fu.correct}/${fu.attempted}` : 'None needed'}</strong><span>${fu.attempted ? 'understood on follow-up' : 'all right on first try'}</span></div><div><strong>${s.pack.patterns.length}</strong><span>grammar patterns practiced</span></div></div><div class="context-recap-box" aria-label="Question breakdown"><span class="info-eyebrow">FIRST ATTEMPT &amp; FOLLOW-UP BREAKDOWN</span><ul class="context-recap-list">${recapRows}</ul></div><div class="context-done-actions"><button class="button primary" type="button" data-action="finish">Back to your dashboard ${icon('arrow')}</button>${nextPackMeta ? `<button class="button secondary" type="button" data-action="context-practice" data-pack="${esc(nextPackMeta.id)}">Open ${esc(nextPackMeta.title)} · ${esc(nextPackMeta.label)} ${icon('arrow')}</button>` : ''}<button class="button secondary" type="button" data-action="context-practice" data-pack="${esc(s.pack.id)}">Practice again</button></div>${sourcesHtml}</section>`;
  }
  const q = s.questions[s.position];
  const pattern = s.pack.patterns[q.patternIndex];
  const activeQ = s.inFollowUp ? q.followUp : q;
  const resolvedCount = Object.keys(s.resolved || {}).length;
  const pct = Math.round((resolvedCount / s.questions.length) * 100);
  const tried = s.triedChoices?.[activeQ.id] || [];
  const isResolved = Boolean(s.resolved?.[q.id]);
  const isAwaitingFollowUp = !s.inFollowUp && Boolean(s.awaitingFollowUp?.[q.id]);
  const choicesLocked = isResolved || isAwaitingFollowUp;
  const linkedSubjects = (pattern.subjectIds || []).map((id) => getItem(id)).filter(Boolean);
  const sourcesHtml = s.pack.sources?.length
    ? `<details class="context-sources"><summary>Optional lesson sources &amp; notes</summary><ul>${s.pack.sources.map((src) => `<li>${esc(src)}</li>`).join('')}</ul></details>`
    : '';
  const questionEyebrow = s.inFollowUp
    ? `FOLLOW-UP FOR QUESTION ${s.position + 1} · SAME GRAMMAR POINT`
    : `QUESTION ${s.position + 1} OF ${s.questions.length} · ${q.isFreshSentence ? 'FRESH UNSEEN SENTENCE' : 'EXAMPLE CHECK'}`;
  const workedExample = s.feedback?.workedExample;
  const workedExampleEn = workedExample
    ? (/^[“"]/.test(workedExample.english.trim()) ? workedExample.english.trim() : `“${workedExample.english.trim()}”`)
    : '';
  const workedExampleHtml = workedExample
    ? `<div class="context-worked-example" role="region" aria-label="Worked example"><span class="info-eyebrow">WORKED EXAMPLE · <span lang="ja">${esc(pattern.pattern)}</span></span><p class="context-worked-jp" lang="ja">${esc(workedExample.japanese)}</p>${workedExample.reading ? `<p class="context-reading" lang="ja">${esc(workedExample.reading)}</p>` : ''}<p class="context-worked-en">${esc(workedExampleEn)}</p><p class="context-worked-breakdown">${esc(workedExample.breakdown)}</p></div>`
    : '';

  const dialogueTurns = Array.isArray(activeQ.dialogue) && activeQ.dialogue.length >= 2 ? activeQ.dialogue : null;
  const words = Array.isArray(activeQ.words) && activeQ.words.length
    ? activeQ.words
    : (dialogueTurns ? dialogueTurns.flatMap((t) => Array.isArray(t.words) ? t.words : []) : null);
  const renderWordTokens = (tokenList, startIdx = 0) => tokenList.map((w, localIdx) => {
    const idx = startIdx + localIdx;
    if (w.punctuation) {
      if (localIdx > 0 && (tokenList[localIdx - 1]?.blank || !tokenList[localIdx - 1]?.punctuation) && /^[。、！？.,!?]$/.test(w.text)) {
        return '';
      }
      return `<span class="context-word-punct">${esc(w.text)}</span>`;
    }
    const nextToken = tokenList[localIdx + 1];
    const trailingPunct = Boolean(nextToken && nextToken.punctuation && /^[。、！？.,!?]$/.test(nextToken.text));
    if (w.blank) {
      const blankHtml = `<span class="context-word-blank" aria-label="blank">（　）</span>`;
      return trailingPunct
        ? `<span class="context-word-cluster">${blankHtml}<span class="context-word-punct">${esc(nextToken.text)}</span></span>`
        : blankHtml;
    }
    const isActive = s.activeWordHelp === idx;
    const btnHtml = `<button type="button" class="context-word-btn ${isActive ? 'is-active' : ''}" data-action="context-word-help" data-word-index="${idx}" aria-expanded="${isActive}" aria-controls="context-word-help-tray" title="Tap or click for reading and meaning">${esc(w.text)}</button>`;
    return trailingPunct
      ? `<span class="context-word-cluster">${btnHtml}<span class="context-word-punct">${esc(nextToken.text)}</span></span>`
      : btnHtml;
  }).join('');

  let wordOffset = 0;
  const promptBodyHtml = dialogueTurns
    ? `<div class="context-dialogue" lang="ja" role="group" aria-label="${esc(activeQ.japanese)}">${dialogueTurns.map((turn) => {
        const turnWords = Array.isArray(turn.words) && turn.words.length ? turn.words : [];
        const tokensHtml = turnWords.length ? renderWordTokens(turnWords, wordOffset) : esc(turn.japanese);
        wordOffset += turnWords.length;
        const turnReadingHtml = s.showReading && turn.reading
          ? `<p class="context-reading context-dialogue-reading" lang="ja">${esc(turn.reading)}</p>`
          : '';
        return `<div class="context-dialogue-turn" data-speaker="${esc(turn.speaker)}"><span class="context-speaker-label" aria-label="Speaker ${esc(turn.speaker)}">${esc(turn.speaker)}:</span><div class="context-dialogue-content"><div class="context-sentence-jp context-dialogue-jp">${tokensHtml}</div>${turnReadingHtml}</div></div>`;
      }).join('')}</div>`
    : `<p class="context-sentence-jp" lang="ja" aria-label="${esc(activeQ.japanese)}">${words ? renderWordTokens(words, 0) : esc(activeQ.japanese)}</p>`;
  const showTopLevelReading = s.showReading && activeQ.reading && !(dialogueTurns && dialogueTurns.some((t) => t.reading));

  const activeWord = words && typeof s.activeWordHelp === 'number' ? words[s.activeWordHelp] : null;
  const wordHelpTrayHtml = words
    ? `<div class="context-word-help-tray ${activeWord ? 'has-word' : 'is-idle'}" id="context-word-help-tray" role="region" aria-live="polite">` +
      (activeWord
        ? `<div class="context-word-help-card">` +
            `<div class="context-word-help-main">` +
              `<strong class="context-word-help-text" lang="ja">${esc(activeWord.text)}</strong>` +
              `<span class="context-word-help-kana" lang="ja">${esc(activeWord.kana)}</span>` +
              `<span class="context-word-help-romaji">${esc(activeWord.romaji)}</span>` +
              `<span class="context-word-help-sep" aria-hidden="true">·</span>` +
              `<span class="context-word-help-meaning">${esc(activeWord.meaning)}</span>` +
            `</div>` +
            `<button type="button" class="context-word-help-close" data-action="close-context-word-help" aria-label="Close word help">✕</button>` +
          `</div>`
        : `<div class="context-word-help-idle">` +
            `<span class="context-word-help-hint">💡 Tap or click a word for reading &amp; meaning</span>` +
          `</div>`) +
      `</div>`
    : '';

  const targetMeaningText = activeQ.targetMeaning
    ? (/^(?:[“"]|A:\s)/.test(activeQ.targetMeaning.trim()) ? activeQ.targetMeaning.trim() : `“${activeQ.targetMeaning.trim()}”`)
    : '';

  return `<section class="session-header"><div class="session-header-left"><button class="text-button" type="button" data-action="exit-session">${icon('back')} Dashboard</button></div><span>Practice in context <b>·</b> ${esc(s.pack.label)} <b>·</b> Question ${s.position + 1} of ${s.questions.length}${s.inFollowUp ? ' (Follow-up)' : ''}</span></section><div class="session-progress" role="progressbar" aria-label="Practice progress" aria-valuenow="${resolvedCount}" aria-valuemin="0" aria-valuemax="${s.questions.length}"><span style="width:${pct}%"></span></div><div class="context-card"><section class="context-pattern-box" aria-labelledby="context-pattern-heading"><div class="context-pattern-head"><span class="eyebrow">PATTERN ${q.patternIndex + 1} OF ${s.pack.patterns.length} · ${esc(s.pack.title.toUpperCase())}</span><span class="context-pack-badge">${esc(s.pack.label)}</span></div><h2 id="context-pattern-heading" class="context-pattern-title"><span lang="ja">${esc(pattern.pattern)}</span> <small>— ${esc(pattern.gloss)}</small></h2><p class="context-pattern-summary">${esc(pattern.summary)}${pattern.readingNote ? ` <span class="context-reading-note">${esc(pattern.readingNote)}</span>` : ''}</p><div class="context-examples" aria-label="Pattern examples">${pattern.examples.map((ex, idx) => `<div class="context-example-item"><span class="context-example-num">Ex ${idx + 1}</span><div class="context-example-body"><p class="context-example-jp" lang="ja">${esc(ex.japanese)}</p>${s.showReading && ex.reading ? `<p class="context-reading" lang="ja">${esc(ex.reading)}</p>` : ''}<p class="context-example-en">${esc(ex.english)}</p>${ex.gloss ? `<small class="context-gloss">Glosses: ${esc(ex.gloss)}</small>` : ''}</div></div>`).join('')}</div>${linkedSubjects.length ? `<div class="context-subjects-row"><span class="info-eyebrow">FAMILIAR LEVEL 1 SUBJECTS</span><div class="component-list">${linkedSubjects.map((subj) => `<button type="button" class="component-chip ${subj.type}" data-action="view-subject" data-item="${esc(subj.id)}" title="${esc(subj.meaning)} (${subj.type})"><b>${glyph(subj, '')}</b><span class="component-name"><strong>${esc(subj.meaning)}</strong><small>${subj.type}</small></span></button>`).join('')}</div></div>` : ''}</section><section class="context-question-box ${s.inFollowUp ? 'is-followup' : ''}" aria-labelledby="context-question-heading"><div class="context-question-top"><span class="eyebrow">${questionEyebrow}</span><button type="button" class="button secondary context-reading-btn" data-action="toggle-context-reading" aria-pressed="${Boolean(s.showReading)}">${icon(s.showReading ? 'eyeOff' : 'eye')} <span>${s.showReading ? 'Hide reading' : 'Show reading'}</span></button></div><h1 id="context-question-heading">${esc(activeQ.prompt)}</h1><div class="context-prompt-sentence">${promptBodyHtml}${wordHelpTrayHtml}${targetMeaningText ? `<p class="context-target-meaning">${esc(targetMeaningText)}</p>` : ''}${showTopLevelReading ? `<p class="context-reading" lang="ja">${esc(activeQ.reading)}</p>` : ''}${activeQ.gloss ? `<p class="context-gloss">Glosses: ${esc(activeQ.gloss)}</p>` : ''}</div><div class="context-choices" role="group" aria-labelledby="context-question-heading">${activeQ.choices.map((c) => {
    const isSelected = s.selectedChoice === c.id;
    const wasTried = tried.includes(c.id);
    const stateClass = isSelected
      ? (c.id === activeQ.correctChoice ? 'is-correct' : 'is-incorrect')
      : (wasTried ? (c.id === activeQ.correctChoice ? 'is-correct' : 'is-tried-wrong') : '');
    return `<button type="button" class="context-choice ${stateClass}" data-context-choice="${esc(c.id)}" ${choicesLocked ? 'disabled' : ''} aria-pressed="${isSelected}"><span class="context-choice-letter">${esc(c.id)}</span><span class="context-choice-text" ${c.lang === 'ja' ? 'lang="ja"' : ''}>${esc(c.text)}</span></button>`;
  }).join('')}</div>${s.feedback ? `<div class="answer-feedback context-feedback ${s.feedback.correct ? 'correct' : 'incorrect'}" role="status"><strong>${s.feedback.correct ? `Choice ${esc(s.feedback.choiceId)} is correct` : `Why Choice ${esc(s.feedback.choiceId)} doesn’t work`}</strong><span>${esc(s.feedback.explanation)}</span></div>` : ''}${workedExampleHtml}${isAwaitingFollowUp ? `<button type="button" class="button primary full-width context-next-btn" data-action="start-context-followup">Try follow-up question ${icon('arrow')}</button>` : ''}${isResolved ? `<button type="button" class="button primary full-width context-next-btn" data-action="next-context-question">${s.position < s.questions.length - 1 ? `Next question (${s.position + 2} of ${s.questions.length})` : 'Finish practice'} ${icon('arrow')}</button>` : ''}${sourcesHtml}</section></div><p class="session-footnote">First-attempt answers and follow-up questions are recorded separately so you can see both what you missed and what you understood afterward. Completing, missing, or leaving a question never changes your kanji stages or review dates.</p>`;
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
 if(!session || session.phase==='done')return true;
 if(session.mode==='review'){
  saveReviewSession();
  const ok = window.confirm(`Leave this review session? Your progress is saved and you can resume anytime from the dashboard.`);
  if (ok) {
   toast('Review session saved. Tap Resume on your dashboard whenever you’re ready.');
  }
  return ok;
 }
 return window.confirm(LEAVE_MESSAGE);
}
// Browser history: each view has an entry (#library, #guide, #settings; the dashboard has no hash).
// A lesson/review/practice session gets its own entry, so Back asks before leaving it.
const urlForView=v=>`${location.pathname}${location.search}${v==='dashboard'?'':'#'+v}`;
function historyCall(method,data,url){try{history[method](data,'',url);}catch{}}
function setView(next){if(view==='library'&&next!=='library'){search='';libraryPage=0;}view=next;if(view==='dashboard'&&filter==='all')filter='radical';}
function go(next){
 if(!leaveSession())return false;
 const fromSession=Boolean(history.state?.session);studySession.leave({force:true});session=null;
 if(fromSession)historyCall('replaceState',{view:next},urlForView(next));
 else if(next!==view)historyCall('pushState',{view:next},urlForView(next));
 setView(next);render();window.scrollTo(0,0);return true;
}
window.addEventListener('popstate',e=>{
 if(!state)return;
 const target=e.state?.view||viewFromHash(location.hash)||'dashboard';
 const sv=activeStudyView();
 const hasActive=Boolean((sv&&sv.phase!=='done')||(session&&session.phase!=='done'));
 // Stay put while a save is running, or when the learner cancels leaving an active session.
 if(busy||sv?.busy||(hasActive&&!window.confirm(LEAVE_MESSAGE))){historyCall('pushState',(sv||session)?{view,session:true}:{view},urlForView(view));return;}
 studySession.leave({force:true});session=null;if($('#modal').open)$('#modal').close();setView(target);render();window.scrollTo(0,0);
});
function beginLesson() {
 if (busy || activeStudyView()?.busy || (sync.state.profile && sync.state.error)) {
  toast('Resolve cloud sync first so your progress can be saved safely.');
  return;
 }
 const outcome = studySession.start({ mode: 'lesson' });
 if (!outcome.ok) {
  if (outcome.notice) toast(outcome.notice);
  return;
 }
 if (history.state?.session) historyCall('replaceState', { view, session: true }, urlForView(view));
 else historyCall('pushState', { view, session: true }, urlForView(view));
 render();
 window.scrollTo(0, 0);
}
function beginFreePractice() {
 if (busy || activeStudyView()?.busy || (sync.state.profile && sync.state.error)) {
  toast('Resolve cloud sync first so your progress can be saved safely.');
  return;
 }
 const outcome = studySession.start({
  mode: 'practice',
  items: libraryItems(),
  filter,
  query: search,
  limit: 10,
 });
 if (!outcome.ok) {
  if (outcome.notice) toast(outcome.notice);
  return;
 }
 if (history.state?.session) historyCall('replaceState', { view, session: true }, urlForView(view));
 else historyCall('pushState', { view, session: true }, urlForView(view));
 render();
 window.scrollTo(0, 0);
}
async function submitStudyAnswer(unknown = false) {
 if (typeof dismissRetryTooltip === 'function') dismissRetryTooltip();
 const sv = activeStudyView();
 if (!sv || sv.phase !== 'quiz' || (sv.feedback && !sv.feedback.retry)) return;
 const inputEl = $('#answer');
 const answer = (inputEl ? inputEl.value : '').trim();
 const outcome = await studySession.submitAnswer({ answer, unknown });
 if (outcome.retry) {
  if (typeof showRetryTooltip === 'function') showRetryTooltip(outcome.view.feedback?.message || outcome.notice || 'Try again.');
  return;
 }
 if (!outcome.ok) {
  if (outcome.notice) toast(outcome.notice);
  return;
 }
 render();
 requestAnimationFrame(() => $('[data-action="continue-answer"]')?.focus());
}
function begin(mode) {
 if (busy || (sync.state.profile && sync.state.error)) {toast('Resolve cloud sync first so your progress can be saved safely.');return;}
 if (mode === 'review') {
  const saved = loadReviewSession();
  if (saved) {
   session = saved;
   if(history.state?.session)historyCall('replaceState',{view,session:true},urlForView(view));else historyCall('pushState',{view,session:true},urlForView(view));
   render();window.scrollTo(0,0);
   toast('Resumed your in-progress review session.');
   return;
  }
 }
 const p=profile();
 let selected;
 if(mode==='review'){
  const reviewBatch=reviewBatchSizeOf(p), allDue=dueReviews(items,p,Date.now());
  selected=reviewBatch>0?allDue.slice(0,reviewBatch):allDue;
 } else selected=practicePool(libraryItems(),filter,search,10);
 if(!selected.length){toast(mode==='review'?'You’re all caught up. Come back when reviews are due.':'No subjects are available for this session.');return;}
 session={mode,phase:mode==='lesson'?'learn':'quiz',selected,unstarted:[],activeIds:[],wrappingUp:false,position:0,queue:[],mistakes:{},finished:[],feedback:null,answers:0,correct:0,startedAt:Date.now()};
 if(history.state?.session)historyCall('replaceState',{view,session:true},urlForView(view));else historyCall('pushState',{view,session:true},urlForView(view));
 if(mode!=='lesson')makeQuiz();render();window.scrollTo(0,0);
 if(mode==='review')saveReviewSession();
}
function makeQuiz(){
 session.phase='quiz';
 if(session.mode==='review'){
  const poolSize=ACTIVE_REVIEW_POOL_SIZE;
  const initial=session.selected.slice(0,poolSize);
  session.unstarted=session.selected.slice(poolSize);
  session.activeIds=initial.map(i=>i.id);
  session.queue=buildQuizQueue(initial);
  session.totalQuestions=session.queue.length;
  saveReviewSession();
 } else {
  session.queue=buildQuizQueue(session.selected);
  session.totalQuestions=session.queue.length;
 }
}

const SESSION_KEY = (profileId) => `komorebi.review-session.${profileId}`;

function saveReviewSession(s = session) {
  if (!s || s.mode !== 'review' || s.phase !== 'quiz') return;
  const pId = profile()?.id;
  if (!pId) return;
  try {
    const data = {
      profileId: pId,
      selectedIds: (s.selected || []).map(i => i.id),
      unstartedIds: (s.unstarted || []).map(i => i.id),
      activeIds: s.activeIds || [],
      queue: s.queue || [],
      mistakes: s.mistakes || {},
      finished: s.finished || [],
      answers: s.answers || 0,
      correct: s.correct || 0,
      startedAt: s.startedAt || Date.now(),
      wrappingUp: Boolean(s.wrappingUp),
      totalQuestions: s.totalQuestions || 0,
    };
    localStorage.setItem(SESSION_KEY(pId), JSON.stringify(data));
  } catch {}
}

function loadReviewSession(pId = profile()?.id) {
  if (!pId) return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY(pId));
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || data.profileId !== pId || !Array.isArray(data.queue) || !data.queue.length) {
      localStorage.removeItem(SESSION_KEY(pId));
      return null;
    }
    const selected = (data.selectedIds || []).map(id => getItem(id)).filter(Boolean);
    const unstarted = (data.unstartedIds || []).map(id => getItem(id)).filter(Boolean);
    if (!selected.length) {
      localStorage.removeItem(SESSION_KEY(pId));
      return null;
    }
    const queue = data.queue.filter(q => getItem(q.id));
    if (!queue.length) {
      localStorage.removeItem(SESSION_KEY(pId));
      return null;
    }
    return {
      mode: 'review',
      phase: 'quiz',
      selected,
      unstarted,
      activeIds: data.activeIds || [],
      queue,
      mistakes: data.mistakes || {},
      finished: data.finished || [],
      feedback: null,
      answers: data.answers || 0,
      correct: data.correct || 0,
      startedAt: data.startedAt || Date.now(),
      wrappingUp: Boolean(data.wrappingUp),
      totalQuestions: data.totalQuestions || queue.length,
    };
  } catch {
    return null;
  }
}

function clearReviewSession(pId = profile()?.id) {
  if (!pId) return;
  try { localStorage.removeItem(SESSION_KEY(pId)); } catch {}
}

function resumeReviewSession() {
  const saved = loadReviewSession();
  if (!saved) {
    begin('review');
    return;
  }
  session = saved;
  if (history.state?.session) historyCall('replaceState', { view, session: true }, urlForView(view));
  else historyCall('pushState', { view, session: true }, urlForView(view));
  render();
  window.scrollTo(0, 0);
  toast('Resumed your in-progress review session.');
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
function renderLevelUpTooltip(ev) {
  if (!ev) return '';
  const isUp = ev.direction === 'up';
  return `<div class="levelup-tooltip ${isUp ? 'is-up' : 'is-down'}" role="status" aria-live="polite">
    <div class="levelup-tooltip-content">
      <span class="levelup-tooltip-badge">${isUp ? 'Level Up' : 'Level Down'}</span>
      <strong class="levelup-tooltip-stage">${esc(ev.stageName)}</strong>
      <span class="levelup-tooltip-item">${glyph(ev.item, '')} ${esc(ev.item.meaning)}</span>
      <span class="levelup-tooltip-desc">${isUp ? `Advanced from ${esc(ev.stageBeforeName)}` : `Demoted from ${esc(ev.stageBeforeName)}`}</span>
    </div>
    <button type="button" class="levelup-tooltip-close" data-action="dismiss-levelup" aria-label="Dismiss">×</button>
  </div>`;
}

function renderStudySession(sv) {
 if (sv.phase === 'done') {
  const c = sv.completion;
  return `<section class="session-done"><div class="done-icon">${icon('check')}</div><span class="eyebrow">A LITTLE MORE THAN YESTERDAY</span><h1>${sv.mode==='lesson'?'A new beginning.':sv.mode==='practice'?'Practice makes progress.':sv.mode==='placement'?(c.placementScore?.passed?'Placement cleared.':'Keep studying—almost there.'):'Nicely remembered.'}</h1><p>${sv.mode==='lesson'?`${sv.selected.length} subjects planted in your memory. Your first reviews arrive in ${hoursText(Math.min(...sv.selected.map(i=>intervalFor(1,i.level))))}.`:sv.mode==='practice'?'A little extra practice, with your review schedule unchanged.':sv.mode==='placement'?`${c.placementScore?Math.round(c.placementScore.ratio*100):0}% correct${c.placementScore?.passed?` · ${c.placementGranted?.length||0} subject${(c.placementGranted?.length||0)===1?'':'s'} marked Guru I.`:'. Score ≥90% or an 8-answer streak to place.'}${c.placementScore?.passed&&c.graduateCandidates?.length?` <button class="button secondary" data-action="graduate-level" type="button">Also mark ${c.graduateCandidates.length} unlocked on Level ${esc(c.graduateLevel)}</button>`:''}${c.placementExtra?` (+${c.placementExtra} more)`:''}`:`${c.finishedCount} subjects reviewed. Your next review times are saved.`}</p><div class="result-cards"><div><strong>${sv.mode==='lesson'?sv.selected.length:c.finishedCount}</strong><span>subjects ${sv.mode==='lesson'?'learned':'completed'}</span></div><div><strong>${c.accuracy}%</strong><span>answer accuracy</span></div></div><div class="session-done-actions"><button class="button primary" data-action="finish">Back to your dashboard ${icon('arrow')}</button>${sv.mode==='review'?`<button class="button secondary" type="button" data-action="context-practice">Practice in context · 3 patterns · 6 questions</button>`:''}</div></section>`;
 }
 if (sv.phase === 'saving') {
  return `<section class="session-done session-saving" aria-busy="true"><div class="done-icon">${icon('clock')}</div><span class="eyebrow">${sv.savingReason==='lesson'?'NEW LESSONS':'PLACEMENT CHECK'}</span><h1>Saving your results…</h1><p role="status">Please keep this page open. Your results appear as soon as they are saved.</p></section>`;
 }
 const learning = sv.phase === 'learn';
 const item = sv.item;
 if (learning) {
  const pct = sv.progress.selectedCount ? (sv.position / sv.progress.selectedCount) * 100 : 0;
  return `<section class="session-header"><div class="session-header-left"><button class="text-button" data-action="exit-session">${icon('back')} Dashboard</button></div><span>New lessons <b>·</b> ${sv.position + 1} of ${sv.progress.selectedCount}</span></section><div class="session-progress"><span style="width:${pct}%"></span></div><section class="lesson-card">${subjectDetails(item, 'lesson')}<div class="lesson-controls"><button class="button secondary" data-action="previous-lesson" ${sv.position === 0 ? 'disabled' : ''}>${icon('back')} Previous</button><span>${sv.position + 1} / ${sv.progress.selectedCount}</span><button class="button primary" data-action="next-lesson">${sv.position === sv.progress.selectedCount - 1 ? 'Start the quiz' : 'Next subject'} ${icon('arrow')}</button></div></section><footer class="lesson-tray-footer" aria-label="Lesson batch queue"><div class="lesson-tray-scroll">${sv.tray.map((tItem, idx) => { const cl = charLenClass(tItem); return `<button type="button" class="lesson-tray-item ${tItem.type} ${cl} ${tItem.active ? 'active' : ''} ${tItem.completed ? 'completed' : ''}" data-lesson-jump="${idx}" aria-label="${esc(tItem.meaning)} (${tItem.type})"><span class="lesson-tray-glyph ${cl}">${glyph(tItem, '')}</span><span class="lesson-tray-name">${esc(tItem.meaning)}</span></button>`; }).join('')}</div></footer>`;
 }
 const kind = sv.kind;
 let preservedInputVal = '';
 const prevAnswer = typeof document !== 'undefined' ? document.getElementById('answer') : null;
 if (prevAnswer && (!sv.feedback || sv.feedback.retry) && prevAnswer.dataset.qid === item?.id && prevAnswer.dataset.qkind === kind) {
  preservedInputVal = prevAnswer.value || '';
 }
 const showFeedback = Boolean(sv.feedback && !sv.feedback.retry);
 const hints = sv.hints || [];
 const hintHtml = hints.length ? `<div class="hint-banners-list">${hints.map(h => `<button type="button" class="hint-banner" data-action="toggle-info" role="button" aria-expanded="${Boolean(sv.infoOpen)}" title="Click to view subject details">${esc(h)}</button>`).join('')}</div>` : '';
 const infoDrawerHtml = sv.canShowInfo ? `
  <div class="info-toggle-row">
    <button type="button" class="info-toggle-btn" data-action="toggle-info">
      ${icon(sv.infoOpen ? 'eyeOff' : 'eye')}
      <span>${sv.infoOpen ? 'Hide Item Info' : 'Item Info'}</span>
      <span class="info-toggle-chevron">${sv.infoOpen ? '▲' : '▼'}</span>
    </button>
  </div>
  ${sv.infoOpen ? `<div class="collapsed-item-info">
    ${sv.revealable.meaning ? `<section class="info-section">
      <span class="info-eyebrow">MEANINGS</span>
      <div class="info-text">${esc((item.meanings || [item.meaning]).join(', '))}</div>
      ${item.meaningMnemonic ? `<p class="info-mnemonic"><strong>Mnemonic:</strong> ${esc(item.meaningMnemonic)}</p>` : ''}
    </section>` : ''}
    ${sv.revealable.reading && item.type !== 'radical' && readingsOf(item).length ? `<section class="info-section">
      <span class="info-eyebrow">${item.type === 'kanji' ? 'READINGS' : 'READING'}</span>
      ${item.type === 'kanji' && KANJI_READINGS[item.character] ? renderKanjiReadings(item) : `<div class="info-text" lang="ja">${esc(readingsOf(item).join(' ・ '))}</div>`}
      ${item.readingMnemonic ? `<p class="info-mnemonic"><strong>Mnemonic:</strong> ${esc(item.readingMnemonic)}</p>` : ''}
      ${item.type !== 'kanji' && item.otherReadings?.length ? `<p class="info-small">Other readings: <span lang="ja">${esc(item.otherReadings.join(' ・ '))}</span></p>` : ''}
    </section>` : ''}
    ${typeof renderComponents === 'function' ? renderComponents(item) : ''}
    ${sv.revealable.meaning && sv.revealable.reading && item.sentences?.length ? `<section class="info-section">
      <span class="info-eyebrow">CONTEXT</span>
      <div class="info-sentences-list">
        ${item.sentences.map(s => `<div class="info-sentence">
          <p lang="ja">${esc(s.japanese)}</p>
          <small>${esc(s.english)}</small>
        </div>`).join('')}
      </div>
    </section>` : ''}
    ${item.sourceUrl && safeHref(item.sourceUrl) ? `<div class="info-section info-source-section">
      <a class="source-link" href="${esc(safeHref(item.sourceUrl))}" target="_blank" rel="noopener noreferrer">View the original on WaniKani ↗</a>
    </div>` : ''}
  </div>` : ''}
 ` : '';
 const pct = sv.progress.selectedCount ? (learning ? (sv.position / sv.progress.selectedCount) * 100 : (sv.progress.finishedCount / sv.progress.selectedCount) * 100) : 0;
 return `<section class="session-header"><div class="session-header-left"><button class="text-button" data-action="exit-session">${icon('back')} Dashboard</button></div><span>${sv.mode==='lesson'?'New lessons':sv.mode==='review'?'Spaced reviews':sv.mode==='placement'?'Placement check':'Free practice'} <b>·</b> ${learning?`${sv.position+1} of ${sv.progress.selectedCount}`:`${sv.progress.finishedCount} of ${sv.progress.selectedCount} subjects`}</span></section><div class="session-progress"><span style="width:${pct}%"></span></div><section class="quiz-card"><div class="quiz-prompt ${item.type} ${charLenClass(item)}"><span class="subject-kind">${esc(sv.subjectKindLabel)}</span><div class="quiz-character ${charLenClass(item)}">${glyph(item,'radical image')}</div></div><div class="quiz-body"><h1>${esc(sv.prompt)}</h1><p>${esc(sv.subtext)}</p><form id="answer-form"><label class="sr-only" for="answer">${esc(sv.inputLabel)}</label><input id="answer" data-qid="${esc(item.id)}" data-qkind="${esc(kind)}" class="answer-input ${showFeedback?(sv.feedback.correct?'correct':'incorrect'):''}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" lang="${esc(sv.inputLang)}" enterkeyhint="done" placeholder="${esc(sv.placeholder)}" ${showFeedback?'disabled':''} value="${esc(showFeedback?sv.feedback.answer:preservedInputVal)}">${kind==='reading'?'':`<div id="kana-preview" class="kana-preview">Press Enter to check your answer.</div>`}${showFeedback?`<div class="answer-feedback ${sv.feedback.correct?'correct':'incorrect'}" role="status"><strong>${sv.feedback.correct?(sv.feedback.typo?'Your answer had a slight typo':'That’s right!'):'Not quite. Let’s try it again.'}</strong><span>${esc(sv.feedback.summary)}</span></div>${hintHtml}${infoDrawerHtml}<button type="button" class="button primary full-width" data-action="continue-answer">Continue ${icon('arrow')}</button>${sv.canShowInfo&&!sv.feedback.correct&&((kind==='meaning'&&sv.revealable.meaning)||(kind==='reading'&&sv.revealable.reading))?`<details class="answer-explanation"><summary>Revisit the memory story</summary><p>${esc(kind==='meaning'?item.meaningMnemonic:item.readingMnemonic)}</p></details>`:''}`:`<button class="button primary full-width" type="submit">Check answer ${icon('arrow')}</button><button class="text-button dont-know" type="button" data-action="dont-know">I don’t remember yet</button>`}</form></div></section>${sv.mode==='practice'?'<p class="session-footnote">Just practice. Your spaced review progress will stay the same.</p>':''}`;
}

function renderSession() {
 const s=session;
 if(s.mode==='context')return renderContextSession(s);
 if(s.phase==='done')return `<section class="session-done"><div class="done-icon">${icon('check')}</div><span class="eyebrow">A LITTLE MORE THAN YESTERDAY</span><h1>${s.mode==='lesson'?'A new beginning.':s.mode==='practice'?'Practice makes progress.':s.mode==='placement'?(s.placementScore?.passed?'Placement cleared.':'Keep studying—almost there.'):'Nicely remembered.'}</h1><p>${s.mode==='lesson'?`${s.selected.length} subjects planted in your memory. Your first reviews arrive in ${hoursText(Math.min(...s.selected.map(i=>intervalFor(1,i.level))))}.`:s.mode==='practice'?'A little extra practice, with your review schedule unchanged.':s.mode==='placement'?`${s.placementScore?Math.round(s.placementScore.ratio*100):0}% correct${s.placementSaveFailed?'. Your results could not be saved, so nothing was changed.':s.placementScore?.passed?` · ${s.placementGranted?.length||0} subject${(s.placementGranted?.length||0)===1?'':'s'} marked Guru I.`:'. Score ≥90% or an 8-answer streak to place.'}${s.placementScore?.passed&&!s.placementSaveFailed&&s.graduateCandidates?.length?` <button class="button secondary" data-action="graduate-level" type="button">Also mark ${s.graduateCandidates.length} unlocked on Level ${esc(s.graduateLevel)}</button>`:''}${s.placementExtra?` (+${s.placementExtra} more)`:''}`:`${s.finished.length} subjects reviewed. Your next review times are saved.`}</p><div class="result-cards"><div><strong>${s.mode==='lesson'?s.selected.length:s.finished.length}</strong><span>subjects ${s.mode==='lesson'?'learned':'completed'}</span></div><div><strong>${s.answers?Math.round(s.correct/s.answers*100):100}%</strong><span>answer accuracy</span></div></div><div class="session-done-actions"><button class="button primary" data-action="finish">Back to your dashboard ${icon('arrow')}</button>${s.mode==='review'?`<button class="button secondary" type="button" data-action="context-practice">Practice in context · 3 patterns · 6 questions</button>`:''}</div></section>`;
 if(s.phase==='saving')return `<section class="session-done session-saving" aria-busy="true"><div class="done-icon">${icon('clock')}</div><span class="eyebrow">PLACEMENT CHECK</span><h1>Saving your placement results…</h1><p role="status">Please keep this page open. Your results appear as soon as they are saved.</p></section>`;
 const learning=s.phase==='learn', item=learning?s.selected[s.position]:getItem(s.queue[0].id), kind=learning?'':s.queue[0].kind;
 const complete=learning?s.position:s.totalQuestions-s.queue.length;
 let preservedInputVal = '';
 const prevAnswer = typeof document !== 'undefined' ? document.getElementById('answer') : null;
 if (prevAnswer && !s.feedback && prevAnswer.dataset.qid === item.id && prevAnswer.dataset.qkind === kind) {
  preservedInputVal = prevAnswer.value || '';
 }

 const hints = s.feedback ? hintBanners(item, kind, s.feedback) : [];
 const hintHtml = hints.length ? `<div class="hint-banners-list">${hints.map(h => `<button type="button" class="hint-banner" data-action="toggle-info" role="button" aria-expanded="${Boolean(s.infoOpen)}" title="Click to view item details">${esc(h)}</button>`).join('')}</div>` : '';

 const canShowInfo = Boolean(s.feedback && !s.feedback.retry);
 const infoDrawerHtml = canShowInfo ? `
  <div class="info-toggle-row">
    <button type="button" class="info-toggle-btn" data-action="toggle-info">
      ${icon(s.infoOpen ? 'eyeOff' : 'eye')}
      <span>${s.infoOpen ? 'Hide Item Info' : 'Item Info'}</span>
      <span class="info-toggle-chevron">${s.infoOpen ? '▲' : '▼'}</span>
    </button>
  </div>
  ${s.infoOpen ? `<div class="collapsed-item-info">
    <section class="info-section">
      <span class="info-eyebrow">MEANINGS</span>
      <div class="info-text">${esc((item.meanings || [item.meaning]).join(', '))}</div>
      ${item.meaningMnemonic ? `<p class="info-mnemonic"><strong>Mnemonic:</strong> ${esc(item.meaningMnemonic)}</p>` : ''}
    </section>
    ${item.type !== 'radical' && readingsOf(item).length ? `<section class="info-section">
      <span class="info-eyebrow">${item.type === 'kanji' ? 'READINGS' : 'READING'}</span>
      ${item.type === 'kanji' && KANJI_READINGS[item.character] ? renderKanjiReadings(item) : `<div class="info-text" lang="ja">${esc(readingsOf(item).join(' ・ '))}</div>`}
      ${item.readingMnemonic ? `<p class="info-mnemonic"><strong>Mnemonic:</strong> ${esc(item.readingMnemonic)}</p>` : ''}
      ${item.type !== 'kanji' && item.otherReadings?.length ? `<p class="info-small">Other readings: <span lang="ja">${esc(item.otherReadings.join(' ・ '))}</span></p>` : ''}
    </section>` : ''}
    ${typeof renderComponents === 'function' ? renderComponents(item) : ''}
    ${item.sentences?.length ? `<section class="info-section">
      <span class="info-eyebrow">CONTEXT</span>
      <div class="info-sentences-list">
        ${item.sentences.map(s => `<div class="info-sentence">
          <p lang="ja">${esc(s.japanese)}</p>
          <small>${esc(s.english)}</small>
        </div>`).join('')}
      </div>
    </section>` : ''}
    ${item.sourceUrl && safeHref(item.sourceUrl) ? `<div class="info-section info-source-section">
      <a class="source-link" href="${esc(safeHref(item.sourceUrl))}" target="_blank" rel="noopener noreferrer">View the original on WaniKani ↗</a>
    </div>` : ''}
  </div>` : ''}
 ` : '';

 function renderLessonFooter(s) {
  if (s.mode !== 'lesson' || s.phase !== 'learn') return '';
  return `<footer class="lesson-tray-footer" aria-label="Lesson batch queue">
    <div class="lesson-tray-scroll">
      ${s.selected.map((item, idx) => {
        const isActive = idx === s.position;
        const isCompleted = idx < s.position;
        const cl = charLenClass(item);
        return `<button type="button" class="lesson-tray-item ${item.type} ${cl} ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''}" data-lesson-jump="${idx}" aria-label="${esc(item.meaning)} (${item.type})">
          <span class="lesson-tray-glyph ${cl}">${glyph(item, '')}</span>
          <span class="lesson-tray-name">${esc(item.meaning)}</span>
        </button>`;
      }).join('')}
    </div>
  </footer>`;
}

  const wrapUpBtn = (s.mode==='review' && s.phase==='quiz' && (s.unstarted?.length || s.wrappingUp)) ? `<button class="text-button wrapup-btn ${s.wrappingUp?'active':''}" data-action="toggle-wrapup" type="button" title="${s.wrappingUp?'Cancel wrap up':'Finish current active items without adding more'}">${icon('clock')} ${s.wrappingUp?'Wrapping up…':'Wrap up'}</button>` : '';

  return `<section class="session-header"><div class="session-header-left"><button class="text-button" data-action="exit-session">${icon('back')} Dashboard</button>${wrapUpBtn}</div><span>${s.mode==='lesson'?'New lessons':s.mode==='review'?'Spaced reviews':s.mode==='placement'?'Placement check':'Free practice'} <b>·</b> ${learning?`${s.position+1} of ${s.selected.length}`:`${s.finished.length} of ${s.selected.length} subjects`}</span></section><div class="session-progress"><span style="width:${learning?s.position/s.selected.length*100:s.finished.length/s.selected.length*100}%"></span></div>${learning?`<section class="lesson-card">${subjectDetails(item,'lesson')}<div class="lesson-controls"><button class="button secondary" data-action="previous-lesson" ${s.position===0?'disabled':''}>${icon('back')} Previous</button><span>${s.position+1} / ${s.selected.length}</span><button class="button primary" data-action="next-lesson">${s.position===s.selected.length-1?'Start the quiz':'Next subject'} ${icon('arrow')}</button></div></section>${renderLessonFooter(s)}`:`<section class="quiz-card"><div class="quiz-prompt ${item.type} ${charLenClass(item)}"><span class="subject-kind">${esc(subjectKindLabel(item,kind))}</span><div class="quiz-character ${charLenClass(item)}">${glyph(item,'radical image')}</div></div><div class="quiz-body"><h1>${esc(kind==='meaning'?meaningPrompt(item):readingPrompt(item))}</h1><p>${esc(kind==='meaning'?meaningSubtext(item):readingSubtext(item))}</p><form id="answer-form"><label class="sr-only" for="answer">${esc(answerInputLabel(item,kind))}</label><input id="answer" data-qid="${esc(item.id)}" data-qkind="${esc(kind)}" class="answer-input ${s.feedback?s.feedback.correct?'correct':s.feedback.retry?'retry':'incorrect':''}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" lang="${kind==='reading'?'ja':'en'}" enterkeyhint="done" placeholder="${kind==='meaning'?'Your answer…':'かな or romaji…'}" ${s.feedback?'disabled':''} value="${esc(s.feedback?.answer??preservedInputVal)}">${kind==='reading'?'':`<div id="kana-preview" class="kana-preview">Press Enter to check your answer.</div>`}${s.levelUpEvent ? renderLevelUpTooltip(s.levelUpEvent) : ''}${s.feedback?`<div class="answer-feedback ${s.feedback.correct?'correct':s.feedback.retry?'retry':'incorrect'}" role="status"><strong>${s.feedback.correct?(s.feedback.typo?'Your answer had a slight typo':'That’s right!'):s.feedback.retry?'Try again — no mistake counted.':'Not quite. Let’s try it again.'}</strong><span>${esc(feedbackSummary(item,kind,s.feedback,s.queue))}</span></div>${hintHtml}${infoDrawerHtml}<button type="button" class="button primary full-width" data-action="continue-answer">Continue ${icon('arrow')}</button>${canShowInfo&&!s.feedback.correct&&!s.feedback.retry?`<details class="answer-explanation"><summary>Revisit the memory story</summary><p>${esc(kind==='meaning'?item.meaningMnemonic:item.readingMnemonic)}</p></details>`:''}`:`<button class="button primary full-width" type="submit">Check answer ${icon('arrow')}</button><button class="text-button dont-know" type="button" data-action="dont-know">I don’t remember yet</button>`}</form></div></section>${s.mode==='review'||s.mode==='lesson'?'':`<p class="session-footnote">${s.mode==='practice'?'Just practice. Your spaced review progress will stay the same.':s.mode==='placement'?'Placement only marks Guru when you pass (≥90% or an 8-answer streak). Nothing is demoted.':'Both meaning and reading must be recalled before an item is complete.'}</p>`}`}`;
}
async function submitAnswer(unknown=false) {
 if(typeof dismissRetryTooltip==='function')dismissRetryTooltip();
 if(!session||session.phase!=='quiz'||session.feedback)return;
 if(session.levelUpEvent){if(session.levelUpTimer)clearTimeout(session.levelUpTimer);session.levelUpEvent=null;session.levelUpTimer=null;}
 const q=session.queue[0],item=getItem(q.id);
 const inputEl=$('#answer');
 if(q.kind==='reading'&&inputEl){inputEl.value=toHiragana(inputEl.value.trim());}
 const answer=(inputEl?inputEl.value:$('#answer')?.value||'').trim();
 if(!unknown&&!answer){toast('Enter an answer, or choose “I don’t remember yet”.');return;}
 const result=unknown?{correct:false}:checkAnswer(item,q.kind,answer);
 if(result.retry){
  if(typeof showRetryTooltip==='function')showRetryTooltip(result.message);
  else session.feedback={...result,answer:unknown?'':answer};
  return;
 }
 session.answers++;
 if(result.correct)session.correct++;
 else session.mistakes[item.id]=(session.mistakes[item.id]||0)+1;
 if(session.mode==='placement'){
  session.placementAnswers=(session.placementAnswers||[]).concat([{id:item.id,kind:q.kind,correct:!!result.correct}]);
 }
 if(session.mode==='review' && result.correct && !session.queue.slice(1).some(x=>x.id===q.id) && !session.finished.includes(q.id)) {
  const stageBefore = profile().progress[q.id]?.stage || 0;
  const nextProf = withLevelRecord(completeReview(profile(),q.id,{mistakes:session.mistakes[q.id]||0,level:levelOf(q.id)},Date.now()));
  if(await updateProfile(nextProf)) {
   const stageAfter = nextProf.progress[q.id]?.stage || 0;
   const milestones = [5, 7, 8, 9];
   let levelUpEvent = null;
   if (stageAfter > stageBefore && milestones.includes(stageAfter)) {
     levelUpEvent = {
       item: getItem(q.id),
       stageBefore,
       stageAfter,
       direction: 'up',
       stageName: STAGE_NAMES[stageAfter] || 'Guru',
       stageBeforeName: STAGE_NAMES[stageBefore] || 'Apprentice',
     };
   } else if (stageAfter < stageBefore && milestones.includes(stageBefore)) {
     levelUpEvent = {
       item: getItem(q.id),
       stageBefore,
       stageAfter,
       direction: 'down',
       stageName: STAGE_NAMES[stageAfter] || 'Apprentice',
       stageBeforeName: STAGE_NAMES[stageBefore] || 'Guru',
     };
   }
   if (levelUpEvent) {
     session.levelUpEvent = levelUpEvent;
   }
   session.finished.push(q.id);
  }
 }
 if(session.mode==='review') saveReviewSession();
 session.feedback={...result,answer:unknown?'':answer};render();requestAnimationFrame(()=>$('[data-action="continue-answer"]')?.focus());
}
async function continueAnswer(){
 if(!session?.feedback||busy)return;
 if(session.levelUpTimer){clearTimeout(session.levelUpTimer);session.levelUpTimer=null;}
 session.levelUpEvent=null;
 const s=structuredClone(session);
 s.infoOpen=false;
 s.levelUpEvent=null;
 s.levelUpTimer=null;
 if(!s.feedback.retry){
  const q=s.queue.shift();if(!s.feedback.correct && s.mode!=='placement')s.queue.push(q);
  if(s.mode==='review' && s.finished.includes(q.id) && !s.queue.some(x=>x.id===q.id)){
   s.activeIds = (s.activeIds||[]).filter(id=>id!==q.id);
   if(!s.wrappingUp && s.unstarted?.length){
    const nextItem=s.unstarted.shift();
    s.activeIds.push(nextItem.id);
    const newQuestions=shuffle(questionsForItem(nextItem));
    for(const nq of newQuestions){
     const insertIdx=s.queue.length>1 ? 1 + Math.floor(Math.random()*s.queue.length) : s.queue.length;
     s.queue.splice(insertIdx,0,nq);
    }
   }
  }
 }
 s.feedback=null;
 if(s.mode==='placement'){
  if(placementShouldFinish(s.placementAnswers||[],s.queue)){await finishPlacement(s);return;}
 }
 if(!s.queue.length){
  if(s.mode==='lesson'&&!await updateProfile(withLevelRecord(startLearning(profile(),s.selected.map(i=>i.id),Date.now(),levelOf))))return;
  s.phase='done';
  if(s.mode==='review') clearReviewSession();
 }
 session=s;
 if(session.mode==='review' && session.phase==='quiz') saveReviewSession();
 render();
 if(s.levelUpEvent) {
   s.levelUpTimer = setTimeout(() => {
     if (session === s && session.levelUpEvent) dismissLevelUp();
   }, 3000);
 }
}
/** After a learning event, record a newly earned level permanently (never on load). */
function withLevelRecord(next){
 const before=currentLevel(profile()), after=learnerLevel(items,next,levelOptions());
 if(after>before)setTimeout(()=>toast(`Level ${after} is unlocked. New lessons are ready to grow.`),0);
 return recordLevelUnlock(next,after);
}
function exportProgress(){const blob=new Blob([serializeBackup(profile())],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`komorebi-${profile().name.replace(/[^a-z0-9_-]/gi,'-')}-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Your progress backup is ready.');}
async function importProgress(file){if(!file)return;try{/* Same size/app/version policy as readBackupFile (BACKUP_MAX_BYTES = 8_000_000). */if(file.size>8000000)throw Error('Please choose a Komorebi backup smaller than 8 MB.');const data=JSON.parse(await file.text());if(data.app!=='komorebi'||data.version!==1)throw Error('Please choose a Komorebi progress backup.');const p=validateProfile(data.profile);if(cloud.getSession()){if(Object.keys(profile().progress).length)throw Error('Import is only available for an empty cloud account. Export the existing progress first.');p.id=cloud.getSession().user.id;if(await updateProfile(p)){render();toast('Backup saved to your cloud account.');}return;}p.id=crypto.randomUUID();p.name=p.name.slice(0,38)+' (imported)';if(persist({...state,activeProfileId:p.id,profiles:[...state.profiles,p]})){render();toast('Backup imported as a new learner profile.');}}catch(error){toast(error.message||'That backup could not be imported. Your progress is unchanged.');}}
function dismissLevelUp(){
 if(!session)return;
 if(session.levelUpTimer)clearTimeout(session.levelUpTimer);
 session.levelUpTimer=null;
 session.levelUpEvent=null;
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
 document.querySelectorAll('[data-batch]').forEach(b=>b.onclick=async()=>{if(await updateProfile({...profile(),settings:{...profile().settings,batchSize:Number(b.dataset.batch)}}))render();});
 document.querySelectorAll('[data-daily-target]').forEach(b=>b.onclick=async()=>{if(await updateProfile({...profile(),settings:{...profile().settings,dailyLessonTarget:Number(b.dataset.dailyTarget)}}))render();});
 document.querySelectorAll('[data-review-batch]').forEach(b=>b.onclick=async()=>{if(await updateProfile({...profile(),settings:{...profile().settings,reviewBatchSize:Number(b.dataset.reviewBatch)}}))render();});
 document.querySelectorAll('[data-action]').forEach(b=>b.onclick=async()=>{
  const action=b.dataset.action;
  const sv=activeStudyView();
  if(busy||sv?.busy)return;
  if(action==='toggle-wrapup'&&session?.mode==='review'){
   toggleReviewWrapUp(session);
   toast(session.wrappingUp?'Wrapping up: finishing your current items.':'Wrap up cancelled.');
   renderPreservingAnswer();
   return;
  }
  if(action==='account')openAccount();
  if(action==='change-password')openAccount('new-password');
  if(action==='retry-cloud')retryCloud();
  if(action==='reload-cloud')reloadCloud();
  if(action==='upload-guest')uploadGuest();
  if(action==='profiles')openProfiles();
  if(action==='lessons'){beginLesson();return;}
  if(action==='resume-reviews'){resumeReviewSession();return;}
  if(action==='reviews'){
   const saved=loadReviewSession();
   if(saved){resumeReviewSession();return;}
   begin('review');
   return;
  }
  if(action==='view-subject'){
   const id=b.dataset.item;
   if(id)openSubject(id);
   return;
  }
  if(action==='practice'){beginFreePractice();return;}
  if(action==='placement')beginPlacement();
  if(action==='context-practice'){await beginContextPractice(b.dataset.pack);return;}
  if(action==='start-context-followup'){beginContextFollowUp();return;}
  if(action==='toggle-context-reading'){toggleContextReading();return;}
  if(action==='context-word-help'){
    const idx = Number(b.dataset.wordIndex);
    if (!Number.isNaN(idx)) toggleWordHelp(idx);
    return;
  }
  if(action==='close-context-word-help'){
    toggleWordHelp(null);
    return;
  }
  if(action==='next-context-question'){await nextContextQuestion();return;}
  if(action==='mark-known'){const id=b.dataset.item;if(id)await markKnown(id);}
  if(action==='graduate-level')await graduatePlacementLevel();
  if(action==='export')exportProgress();
  if(action==='reload-page'&&leaveSession())location.reload();
  if(action==='next-lesson'){if(sv&&studySession.stepLesson('next').ok){render();window.scrollTo(0,0);}return;}
  if(action==='previous-lesson'){if(sv&&studySession.stepLesson('prev').ok){render();window.scrollTo(0,0);}return;}
  if(action==='toggle-info'){if(sv){if(studySession.toggleInfo().ok)render();return;}if(session){session.infoOpen=!session.infoOpen;render();}}
  if(action==='dismiss-levelup')dismissLevelUp();
  if(action==='continue-answer'){if(sv){const out=await studySession.continueAnswer();if(out.levelUnlocked)setTimeout(()=>toast(`Level ${out.levelUnlocked} is unlocked. New lessons are ready to grow.`),0);if(out.ok)render();else if(out.notice)toast(out.notice);return;}continueAnswer();}
  if(action==='dont-know'){if(sv){await submitStudyAnswer(true);return;}submitAnswer(true);}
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
  if(action==='finish'||action==='exit-session'){if(action==='exit-session'&&!leaveSession())return;studySession.leave({force:true});session=null;go('dashboard');}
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
   if(choiceId)chooseContextAnswer(choiceId);
  };
 });
 if($('#answer-form'))$('#answer-form').onsubmit=e=>{e.preventDefault();if(activeStudyView())submitStudyAnswer();else submitAnswer();};
 if($('#answer'))$('#answer').addEventListener('input',dismissRetryTooltip);
 const activeKind = activeStudyView()?.kind ?? session?.queue?.[0]?.kind;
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
 if($('#rename-form'))$('#rename-form').onsubmit=async e=>{e.preventDefault();const name=$('#profile-name').value.trim();if(name&&await updateProfile({...profile(),name})){render();toast('Your name has been updated.');}};
 if($('#days-studied-form'))$('#days-studied-form').onsubmit=async e=>{e.preventDefault();const days=parseInt($('#days-studied-input').value,10);if(!isNaN(days)&&days>=0&&await updateProfile({...profile(),daysStudied:days})){render();toast('Total days studied has been updated.');}};
 if($('#import-file'))$('#import-file').onchange=e=>importProgress(e.target.files[0]);
}
window.addEventListener('beforeunload', () => {
  if (session?.mode === 'review' && session.phase === 'quiz') {
    saveReviewSession();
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
 if(sync.state.profile&&sync.state.error)return `<div class="cloud-banner error" role="alert"><span>${esc(sync.state.error)} ${sync.state.pending?'Your unsynced progress is kept on this device.':''}</span><div class="auth-links"><button class="text-button" data-action="retry-cloud">${sync.state.errorCode==='AUTH_REQUIRED'?'Sign in again':'Retry'}</button>${sync.state.pending?'<button class="text-button" data-action="export">Export backup</button><button class="text-button" data-action="reload-cloud">Load cloud copy</button>':''}</div></div>`;
 if(sync.state.profile){return !Object.keys(sync.state.profile.progress).length&&Object.keys(guestProfile().progress).length?`<div class="cloud-banner"><span>You have ${Object.keys(guestProfile().progress).length} subjects in your guest profile. Bring them into this empty account.</span><button class="text-button" data-action="upload-guest">Transfer guest progress ${icon('arrow')}</button></div>`:'';}
 return `<div class="cloud-banner"><span>${cloud.isConfigured?'Guest mode · Sign in to keep your progress in sync across devices.':'Guest preview · Cloud accounts haven’t been connected yet.'}</span><button class="text-button" data-action="account">${cloud.isConfigured?'Sign in':'About accounts'} ${icon('arrow')}</button></div>`;
}
function dataBanner(){
 if(!curriculum?.failedLevels.length)return '';
 const f=curriculum.failedLevels;
 return `<div class="storage-warning" role="status">Study data for Level${f.length===1?'':'s'} ${esc(f.join(', '))} could not be loaded. Your saved progress for ${f.length===1?'it':'them'} is kept and nothing has been removed. <button class="text-button" data-action="reload-page">Reload</button></div>`;
}
function setBusy(value,message='Saving your progress…'){
 busy=value;document.querySelector('.busy-cover')?.remove();
 if(value){const el=document.createElement('div');el.className='busy-cover';el.setAttribute('role','status');el.innerHTML=`<span>${esc(message)}</span>`;document.body.appendChild(el);}
}
async function retryCloud(){if(sync.state.errorCode==='AUTH_REQUIRED'||!cloud.getSession()){openAccount();return;}await sync.retry();render();}
async function reloadCloud(){if(sync.state.pending&&!window.confirm('Load the latest cloud copy and discard this device’s unsynced changes? Export a backup first if you want to keep both.'))return;session=null;await sync.reload();}
const connectCloud=()=>sync.connect();
async function uploadGuest(){if(busy||!sync.state.profile||Object.keys(sync.state.profile.progress).length)return;const p={...structuredClone(guestProfile()),id:cloud.getSession().user.id};if(await updateProfile(p)){render();toast('Your guest progress is now saved to your account.');}}
function openAccount(mode='signin'){
 const modal=$('#modal');if(modal.open)modal.close();modal.className='auth-dialog';
 const auth=cloud.getSession();
 if(!cloud.isConfigured){
  modal.innerHTML=`<button class="modal-close" data-close aria-label="Close accounts">${icon('close')}</button><span class="eyebrow">YOUR PROGRESS, WHEREVER YOU ARE</span><h2 id="modal-title">One account. Your own journey.</h2><p>Email/password accounts will keep each learner’s progress separate and let you continue on another device.</p><div class="auth-note">Cloud accounts are waiting for the app owner to connect the backend. You can try the full learning flow with a guest profile today.</div><button class="button primary full-width" id="continue-guest">Continue as a guest ${icon('arrow')}</button>`;
  modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();$('#continue-guest').onclick=()=>modal.close();return;
 }
 if((mode==='new-password'||mode==='recovery')&&!auth){toast('Sign in to change your password.');mode='signin';}
 if(auth&&mode!=='new-password'&&mode!=='recovery'){
  modal.innerHTML=`<button class="modal-close" data-close aria-label="Close account">${icon('close')}</button><span class="eyebrow">YOUR OWN STUDY SPACE</span><h2 id="modal-title">${esc(profile().name)}</h2><p>${esc(auth.user.email)}</p><div class="auth-note">${sync.state.error?esc(sync.state.error):'Your completed lessons and reviews are saved to this account. Sign in with the same email on another device to continue.'}</div><button class="button secondary full-width" id="refresh-cloud">Refresh from cloud</button><button class="button secondary full-width" id="cloud-export">Export progress backup</button><button class="button secondary full-width" id="change-password">${icon('lock')} Change password</button><button class="button primary full-width" id="signout">Sign out on this device</button><p id="auth-error" class="auth-error" role="alert"></p>`;
  modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();$('#cloud-export').onclick=exportProgress;$('#change-password').onclick=()=>openAccount('new-password');$('#refresh-cloud').onclick=async()=>{if(!leaveSession())return;modal.close();await reloadCloud();};
  $('#signout').onclick=async()=>{if(!leaveSession())return;if(sync.state.pending){$('#auth-error').textContent='Sync or export your pending progress before signing out.';return;}$('#signout').disabled=true;try{const cleanup=PUSH_PUBLIC_KEY?await reviewNotifications.cleanupForSignOut():{ok:true};await cloud.signOut();sync.reset(null);session=null;modal.close();render();toast('Signed out. Your cloud progress is safe.'+(cleanup.ok?'':' '+cleanup.message));}catch(error){$('#auth-error').textContent=error.message;$('#signout').disabled=false;}};return;
 }
 // 'new-password' = signed-in change (current password required, no email). 'recovery' = arriving from a
 // Supabase recovery link (no current password known). 'reset' sends a reset email; its UI is hidden while
 // the project has no SMTP, but the code path is kept.
 const signup=mode==='signup',reset=mode==='reset',recovery=mode==='recovery',change=mode==='new-password'||recovery;
 modal.innerHTML=`<button class="modal-close" data-close aria-label="Close sign in">${icon('close')}</button><span class="eyebrow">A LITTLE GROWTH, EVERYWHERE</span><h2 id="modal-title">${recovery?'Set a new password':change?'Change your password':reset?'Reset your password':signup?'Start your own journey':'Welcome back.'}</h2><p>${recovery?`Choose a new password of at least ${MIN_PASSWORD_LENGTH} characters for ${esc(auth?.user.email||'your account')}.`:change?`Enter your current password, then choose a new one of at least ${MIN_PASSWORD_LENGTH} characters for ${esc(auth?.user.email||'your account')}.`:reset?'We’ll send a password reset link to your email.':'Keep your lessons and reviews in sync on every device.'}</p><form class="auth-form" id="auth-form">${change?'':`<label class="field-label" for="auth-email">Email address</label><input id="auth-email" type="email" autocomplete="email" required placeholder="you@example.com">`}${change&&!recovery?`<label class="field-label" for="auth-current-password">Current password</label><input id="auth-current-password" type="password" autocomplete="current-password" required placeholder="Your current password">`:''}${reset?'':`<label class="field-label" for="auth-password">${change?'New password':'Password'}</label><input id="auth-password" type="password" autocomplete="${signup||change?'new-password':'current-password'}" ${signup||change?'minlength="8"':''} required placeholder="${signup||change?'At least 8 characters':'Your password'}">${change?`<label class="field-label" for="auth-password-confirm">Confirm new password</label><input id="auth-password-confirm" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD_LENGTH}" required placeholder="Type it again">`:''}`}<p id="auth-error" class="auth-error" role="alert"></p><button class="button primary full-width" id="auth-submit">${change?'Save new password':reset?'Send reset link':signup?'Create account':'Sign in'} ${icon('arrow')}</button></form><div class="auth-links">${change?'':`<button class="text-button" id="toggle-auth">${signup||reset?'Back to sign in':'Create an account'}</button>`}</div>${!change&&!signup&&!reset?'<p class="small-note forgot-note">Forgot your password? Ask the family admin to reset it.</p>':''}`;
 modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();$('#toggle-auth')?.addEventListener('click',()=>openAccount(signup||reset?'signin':'signup'));$('#reset-auth')?.addEventListener('click',()=>openAccount('reset'));
 $('#auth-form').onsubmit=async e=>{
  e.preventDefault();if(!leaveSession())return;const submit=$('#auth-submit');submit.disabled=true;$('#auth-error').textContent='';
  try{
   const email=$('#auth-email')?.value.trim(),password=$('#auth-password')?.value,redirect=location.origin+location.pathname;
   if(reset){await cloud.requestPasswordReset(email,redirect);$('#auth-error').textContent='If this account exists, a reset link will be sent. Check your inbox and spam folder.';submit.disabled=false;return;}
   if(change){
    const current=$('#auth-current-password')?.value,confirmation=$('#auth-password-confirm')?.value;
    const invalid=recovery?validateNewPassword(password,confirmation):validatePasswordChange(current,password,confirmation);
    if(invalid){$('#auth-error').textContent=invalid;submit.disabled=false;return;}
    try{if(recovery)await cloud.updatePassword(password);else await cloud.changePassword(current,password);}
    catch(error){
     if(error.code==='CURRENT_PASSWORD_INVALID'){$('#auth-error').textContent='Current password is incorrect.';submit.disabled=false;$('#auth-current-password').value='';$('#auth-current-password').focus();return;}
     if(error.code!=='AUTH_REQUIRED')throw error;
     if(sync.state.profile){sync.state.error='Your session has expired. Please sign in again.';sync.state.errorCode='AUTH_REQUIRED';}
     render();toast('Your session has expired. Sign in again, then change your password.');openAccount('signin');
     if(!cloud.getSession())$('#auth-error').textContent='Your session has expired. Sign in again to change your password.';
     return;
    }
    modal.close();toast('Your password has been updated.');return;
   }
   if(signup){const result=await cloud.signUp(email,password,redirect);if(result.requiresEmailConfirmation){$('#auth-error').textContent='Check your email for a confirmation link, then return to sign in. If email delivery is not configured, ask the app owner to create your family account.';$('#auth-password').value='';submit.disabled=false;return;}}
   else await cloud.signIn(email,password);
   session=null;modal.close();await connectCloud();if(!sync.state.error)toast('You’re signed in. Your progress is connected.');
  }catch(error){$('#auth-error').textContent=error.message;submit.disabled=false;if(change)toast(error.message);}
 };
}
async function loadImages(paths){
 await Promise.all(paths.map(async path=>{try{const r=await fetch(path);const svg=r.ok?sanitizeSvg(await r.text()):null;images.set(path,svg?svgDataUrl(svg):null);}catch{images.set(path,null);}}));
}
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
window.addEventListener('storage',async e=>{
 if(e.key===AUTH_STORAGE_KEY){const userId=cloud.getSession()?.user.id;if(userId!==sync.state.profile?.id){session=null;sync.reset(userId||null);$('#modal').close();if(userId)await connectCloud();else render();}}
 if(e.key===KEY && !cloud.getSession()){state=readState();session=null;$('#modal').close();render();toast('Latest guest progress loaded from another tab.');}
});
window.addEventListener('focus',()=>{if(state&&cloud.getSession()&&!session&&!busy&&!sync.state.error)connectCloud();});
window.addEventListener('beforeunload',e=>{if(session && session.phase!=='done'){e.preventDefault();e.returnValue='';}});
window.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.isComposing)return;
 const tag = e.target?.tagName?.toLowerCase();
 if(tag === 'input' || tag === 'textarea') return;
 if(e.key === 'Escape' && session && session.mode === 'context' && session.activeWordHelp !== null) {
  e.preventDefault();
  toggleWordHelp(null);
  return;
 }
 if((e.key === 'f' || e.key === 'F') && session && session.phase === 'quiz' && session.feedback && !session.feedback.retry) {
  e.preventDefault();
  session.infoOpen = !session.infoOpen;
  render();
 }
});
setInterval(()=>{if(state && !session && view==='dashboard'&&!$('#modal').open)render();},60000);
try {
 curriculum=await loadCurriculum();
 items=curriculum.items;itemsById=new Map(items.map(i=>[i.id,i]));
 await loadImages(curriculum.imagePaths);
 state=readState();
 // Restore the view from #library/#guide/#settings. Supabase auth fragments are left for initializeFromUrl().
 const startView=viewFromHash(location.hash);if(startView)view=startView;
 historyCall('replaceState',{view},startView||!location.hash?urlForView(view):location.href);
 render();
 if(cloud.isConfigured){
  try{const incoming=await cloud.initializeFromUrl();if(cloud.getSession())await connectCloud();if(incoming?.recovery)openAccount('recovery');}
  catch(error){sync.state.error=error.message;sync.state.errorCode=error.code;render();toast(error.message);}
 }
} catch(error) {$('#app').innerHTML=`<div class="loading"><span class="brand-mark">木</span><h1>Let’s get your study space ready.</h1><p>${esc(error.message)}</p><p>Run this app through its local server or a web host, then reload.</p><button class="button primary" id="reload">Try again</button></div>`;$('#reload').onclick=()=>location.reload();}
