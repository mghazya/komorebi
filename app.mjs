import { createReviewNotifications } from './notifications.mjs';
import { PUSH_PUBLIC_KEY } from './push-config.mjs';
import { newProfile, toHiragana } from './engine.mjs';
import { createWorkspaceShell, createRenderScheduler, installQuizViewport } from './workspace-shell.mjs';
import { projectWorkspace } from './workspace-projection.mjs';
import { createProfileStore } from './profile.mjs';
import { createCurriculum, loadCurriculum } from './curriculum.mjs';
import { createStudySession } from './study-session.mjs';
import {
  esc,
  renderSubjectDetails,
} from './subject-view.mjs';
import { createContextPractice } from './context.mjs';
import { emptyGrammar, summarizeGrammarStatus } from './grammar.mjs';
import { icon, glyph as renderSubjectGlyph, renderPage, renderGuestProfilesModal, renderCloudAccountModal } from './app-view.mjs';

import { createCloudClient, MIN_PASSWORD_LENGTH } from './cloud.mjs';
import { CLOUD_CONFIG } from './config.js';
const cloud = createCloudClient(CLOUD_CONFIG);
const { schedule: scheduleRender, afterRender } = createRenderScheduler(() => {
  if (ready) render();
});
const reviewNotifications = createReviewNotifications({
  cloud,
  publicKey: PUSH_PUBLIC_KEY,
  onChange: scheduleRender,
});
const profileStore = createProfileStore({
  cloud,
  storage: typeof localStorage !== 'undefined' ? localStorage : undefined,
  events: typeof window !== 'undefined' ? window : undefined,
  cleanupNotifications: reviewNotifications.cleanupForSignOut,
  newProfile,
  canBackgroundRefresh: () => !activeStudyView() && !activeContextView(),
  redirectTo: () => (typeof location !== 'undefined' ? location.origin + location.pathname : ''),
  hooks: {
    onChange: scheduleRender,
    onOwnerChange: ({ reason, notice }) => {
      shell.handleOwnerChange();
      if (reason === 'external-auth' || reason === 'external-guest') {
        const modal = $('#modal');
        if (modal?.open) modal.close();
      }
      scheduleRender();
      if (notice) toast(notice);
    },
  },
});
const $ = (s, root = document) => root.querySelector(s);
let curriculum = createCurriculum(), ready = false, toastTimer;
const profile = () => profileStore.view().profile;
const studySession = createStudySession({
  getCurriculum: () => curriculum,
  getProfile: () => profile(),
  saveProfile: profileStore.save,
  reviewStore: typeof localStorage !== 'undefined' ? localStorage : undefined,
  onChange: scheduleRender,
  now: () => Date.now(),
  random: () => Math.random(),
});
const contextPractice = createContextPractice({
  getCurriculum: () => curriculum,
  getProfile: () => profile(),
  saveProfile: profileStore.save,
  onChange: scheduleRender,
  now: () => Date.now(),
});
const ports = {
  toast: (message) => toast(message),
  confirm: (text) => window.confirm(text),
  focus: (selector, options) => {
    if (!selector) return;
    const el = $(selector);
    if (el) el.focus(options);
  },
  showRetry: (message) => showRetryTooltip(message),
  dismissRetry: () => dismissRetryTooltip(),
  scrollTop: () => window.scrollTo(0, 0),
  openModal: (name, payload) => {
    if (name === 'account') openAccount(payload?.mode);
    else if (name === 'profiles') openProfiles();
    else if (name === 'subject' && payload?.id) openSubject(payload.id);
  },
  closeModal: (name) => {
    const modal = $('#modal');
    if (!modal?.open) return;
    if (name === 'subject' && !modal.classList.contains('subject-dialog')) return;
    modal.close();
  },
  download: (filename, text) => {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  reloadPage: () => location.reload(),
  clock: {
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
  },
};
const shell = createWorkspaceShell({
  win: typeof window !== 'undefined' ? window : null,
  profileStore,
  studySession,
  contextPractice,
  reviewReminder: reviewNotifications,
  getCurriculum: () => curriculum,
  ports,
  isReady: () => ready,
  onRender: scheduleRender,
  afterRender,
});
const activeStudyView = () => shell.activeStudyView();
const activeContextView = () => shell.activeContextView();
const glyph = (item, alt = 'radical image') => renderSubjectGlyph(item, alt, { resolveImage: curriculum.resolveImage });
const prettyDate = timestamp => new Date(timestamp).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
function toast(message) { $('#toast').textContent = message; $('#toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4500); }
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
  const prevAns = typeof document !== 'undefined' ? document.getElementById('answer') : null;
  const matchesActiveAnswer = Boolean(prevAns && sv?.item?.id && prevAns.dataset.qid === sv.item.id && prevAns.dataset.qkind === sv.kind);
  const prevPos = matchesActiveAnswer ? prevAns.selectionStart : null;
  const prevEnd = matchesActiveAnswer ? prevAns.selectionEnd : null;
  const draftAnswer = matchesActiveAnswer ? (prevAns.value || '') : '';
  const now = Date.now();
  const pv = profileStore.view();
  const grammarStatus = readLocalGrammarStatus(pv, pv.profile, now);
  const snapshot = shell.snapshot({ now, draftAnswer, grammarStatus });
  const projection = projectWorkspace(snapshot);
  $('#app').innerHTML = renderPage(projection, {
    resolveImage: curriculum.resolveImage,
    resolveSubject: curriculum.get,
    resolveVocabulary: curriculum.vocabularyForKanji,
    resolveStatus: (subject) => curriculum.statusOf(subject, pv.profile, now),
  });
  for (const [cls, active] of Object.entries(projection.bodyClasses)) {
    document.body.classList.toggle(cls, active);
  }
  bindAnswerInput();
  if (sv?.phase === 'quiz' && (!sv.feedback || sv.feedback.retry)) {
    requestAnimationFrame(() => {
      const ans = $('#answer');
      if (ans) {
        ans.focus({ preventScroll: true });
        if (prevPos !== null) {
          try { ans.setSelectionRange(prevPos, prevEnd ?? prevPos); } catch {}
        }
      }
    });
  }
}
function subjectDetails(item, context='detail') {
  const now = Date.now();
  const prof = profile();
  const status = curriculum.statusOf(item, prof, now);
  return renderSubjectDetails(item, {
    context,
    status: context === 'detail' ? status : null,
    canMarkKnown: !status.passed && !activeContextView(),
    resolveSubject: curriculum.get,
    resolveVocabulary: curriculum.vocabularyForKanji,
    resolveStatus: (subject) => curriculum.statusOf(subject, prof, now),
    glyph,
    formatDate: prettyDate,
  });
}
function openSubject(id) {
  const item=curriculum.get(id); if(!item)return;
  const modal=$('#modal');modal.className='subject-dialog';modal.innerHTML=`<button class="modal-close" data-close aria-label="Close subject">${icon('close')}</button><span id="modal-title" class="sr-only">${esc(item.meaning)} details</span>${subjectDetails(item)}`;modal.showModal(); $('[data-close]',modal).onclick=()=>modal.close();
  modal.querySelectorAll('[data-action="mark-known"]').forEach(b=>b.onclick=()=>{shell.dispatch('mark-known',{...b.dataset});});
  modal.querySelectorAll('[data-action="view-subject"]').forEach(b=>b.onclick=()=>{shell.dispatch('view-subject',{...b.dataset});});
}
function openProfiles() {
 const pv = profileStore.view();
 if (pv.mode === 'cloud' || pv.cloud.signedIn) { openAccount(); return; }
 const modal=$('#modal');modal.className='profiles-dialog';modal.innerHTML=renderGuestProfilesModal({profiles:pv.guest.profiles,activeId:pv.guest.activeId});modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();
 $('#guest-signin').onclick=()=>{modal.close();openAccount();};
 modal.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>{if(!shell.leaveSession())return;const out=profileStore.selectGuest(b.dataset.profile);if(out.ok){modal.close();}else if(out.notice){toast(out.notice);}});
 $('#add-profile',modal).onsubmit=e=>{e.preventDefault();if(!shell.leaveSession())return;const name=$('#new-name').value.trim();if(!name)return;const out=profileStore.createGuest(name);if(out.ok){modal.close();toast(out.notice||`Welcome, ${name}. Your journey starts here.`);}else if(out.notice){toast(out.notice);}};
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

const appRoot = $('#app');
const dispatchDataset = (command) => (el) => shell.dispatch(command, { ...el.dataset });
const CLICK_HANDLERS = [
  ['[data-action]', (el) => shell.dispatch(el.dataset.action, { ...el.dataset })],
  ['[data-nav]', dispatchDataset('nav')],
  ['.brand', (_el, event) => { event.preventDefault(); shell.dispatch('nav', { nav: 'dashboard' }); }],
  ['.skip-link', (_el, event) => { event.preventDefault(); const main = $('#main'); main.focus(); main.scrollIntoView({ block: 'start' }); }],
  ['[data-filter]', dispatchDataset('set-filter')],
  ['[data-page]', async (el) => {
    const out = await shell.dispatch('library-page', { ...el.dataset });
    if (out.handled && !out.busy) afterRender(() => $('.library-count')?.scrollIntoView({ block: 'nearest' }));
  }],
  ['[data-item]', dispatchDataset('view-subject')],
  ['[data-batch]', dispatchDataset('set-batch-size')],
  ['[data-daily-target]', dispatchDataset('set-daily-target')],
  ['[data-review-batch]', dispatchDataset('set-review-batch-size')],
  ['[data-lesson-jump]', dispatchDataset('lesson-jump')],
  ['[data-context-choice]', dispatchDataset('context-choice')],
];
const CLICK_SELECTOR = CLICK_HANDLERS.map(([selector]) => selector).join(', ');

appRoot.addEventListener('click', async (event) => {
  const el = event.target?.closest?.(CLICK_SELECTOR);
  if (!el || !appRoot.contains(el)) return;
  for (const [selector, handle] of CLICK_HANDLERS) {
    if (el.matches(selector)) {
      await handle(el, event);
      return;
    }
  }
});

// Switch Vocabulary "Patterns of Use" tabs locally (works in Quiz drawer, Lessons, and Subject modal).
document.addEventListener('click', (event) => {
  const tab = event.target?.closest?.('[data-pattern-tab]');
  if (!tab) return;
  const container = tab.closest('.vocab-patterns');
  if (!container) return;
  const idx = tab.dataset.patternTab;
  container.querySelectorAll('[data-pattern-tab]').forEach((btn) => {
    const active = btn.dataset.patternTab === idx;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  container.querySelectorAll('[data-pattern-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.patternPanel !== idx;
  });
});

// Expand remaining "Found in Vocabulary" cards locally without full re-render.
document.addEventListener('click', (event) => {
  const btn = event.target?.closest?.('[data-vocab-show-all]');
  if (!btn) return;
  const section = btn.closest('.found-in-vocab-section');
  if (!section) return;
  section.querySelectorAll('.vocab-ref-card.is-extra').forEach((card) => {
    card.hidden = false;
  });
  btn.remove();
});

appRoot.addEventListener('change', (event) => {
  const target = event.target;
  if (!target) return;
  if (target.id === 'library-level') {
    shell.dispatch('library-level', { value: target.value });
  } else if (target.id === 'dashboard-level-select') {
    shell.dispatch('dashboard-level', { value: target.value });
  } else if (target.id === 'import-file') {
    shell.dispatch('import-backup', { file: target.files?.[0] });
  }
});

appRoot.addEventListener('submit', (event) => {
  const form = event.target;
  if (!form) return;
  if (form.id === 'answer-form') {
    event.preventDefault();
    const inputEl = $('#answer');
    shell.dispatch('submit-answer', { value: inputEl ? inputEl.value : '' });
  } else if (form.id === 'rename-form') {
    event.preventDefault();
    shell.dispatch('rename', { value: $('#profile-name').value });
  } else if (form.id === 'days-studied-form') {
    event.preventDefault();
    shell.dispatch('set-days-studied', { value: $('#days-studied-input').value });
  }
});

appRoot.addEventListener('input', (event) => {
  const target = event.target;
  if (!target) return;
  if (target.id === 'answer') {
    dismissRetryTooltip();
  } else if (target.id === 'search') {
    const pos = target.selectionStart;
    const end = target.selectionEnd;
    shell.dispatch('search', { value: target.value });
    afterRender(() => {
      const input = $('#search');
      if (!input) return;
      try { input.setSelectionRange(pos, end ?? pos); } catch {}
    });
  }
});

function bindAnswerInput() {
  const inputEl = $('#answer');
  if (!inputEl || activeStudyView()?.kind !== 'reading') return;
  const convertAndApply = (isFinal = false) => {
    const raw = inputEl.value;
    const cursor = inputEl.selectionStart ?? raw.length;
    const prefix = raw.slice(0, cursor);
    const converted = toHiragana(raw, { incremental: !isFinal });
    if (converted !== raw) {
      const newCursor = toHiragana(prefix, { incremental: !isFinal }).length;
      inputEl.value = converted;
      try { inputEl.setSelectionRange(newCursor, newCursor); } catch {}
    }
  };
  inputEl.addEventListener('input', () => convertAndApply(false));
  inputEl.addEventListener('compositionupdate', () => convertAndApply(false));
  inputEl.addEventListener('compositionend', () => convertAndApply(false));
  inputEl.addEventListener('blur', () => convertAndApply(true));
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
  modal.showModal();$('[data-close]',modal).onclick=()=>modal.close();$('#cloud-export').onclick=()=>shell.dispatch('export');$('#change-password').onclick=()=>openAccount('new-password');$('#refresh-cloud').onclick=async()=>{if(!shell.leaveSession())return;modal.close();await shell.dispatch('reload-cloud');};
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
    if(out.authRequired){scheduleRender();toast('Your session has expired. Sign in again, then change your password.');openAccount('signin');if(!profileStore.view().cloud.signedIn)$('#auth-error').textContent='Your session has expired. Sign in again to change your password.';return;}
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
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
window.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.isComposing)return;
 const tag = e.target?.tagName?.toLowerCase();
 if(tag === 'input' || tag === 'textarea') return;
 const cv = activeContextView();
 if(e.key === 'Escape' && cv && cv.activeWordHelp !== null) {
  e.preventDefault();
  shell.dispatch('close-context-word-help');
  return;
 }
 const sv = activeStudyView();
 if((e.key === 'f' || e.key === 'F') && sv && sv.phase === 'quiz' && sv.feedback && !sv.feedback.retry) {
  e.preventDefault();
  shell.dispatch('toggle-info');
 }
});
setInterval(()=>{if(ready && !activeStudyView() && !activeContextView() && shell.state().view==='dashboard'&&!$('#modal').open)scheduleRender();},60000);
try {
 installQuizViewport();
 shell.install();
 curriculum = await loadCurriculum();
 const startPromise = profileStore.start();
 ready=true;
 // Restore the view from #library/#guide/#settings. Supabase auth fragments are left for initializeFromUrl().
 shell.init();
 scheduleRender();
 const startOutcome = await startPromise;
 if(!startOutcome.ok){if(startOutcome.notice)toast(startOutcome.notice);}
 else if(startOutcome.recovery){openAccount('recovery');}
} catch(error) {$('#app').innerHTML=`<div class="loading"><span class="brand-mark">木</span><h1>Let’s get your study space ready.</h1><p>${esc(error.message)}</p><p>Run this app through its local server or a web host, then reload.</p><button class="button primary" id="reload">Try again</button></div>`;$('#reload').onclick=()=>location.reload();}
