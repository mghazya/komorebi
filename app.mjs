import { createReviewNotifications } from './notifications.mjs';
import { PUSH_PUBLIC_KEY } from './push-config.mjs';
import { newProfile, toHiragana, hasPassed } from './engine.mjs';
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
      shell.resetAllSessions();
      reviewNotifications.refresh();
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
const LIBRARY_PAGE_SIZE = 48;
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
    if (name === 'account') openAccount(typeof payload === 'string' ? payload : payload?.mode);
    else if (name === 'profiles') openProfiles();
    else if (name === 'subject') {
      const id = typeof payload === 'string' ? payload : (payload?.item ?? payload?.id);
      if (id) openSubject(id);
    }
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
  libraryPageSize: LIBRARY_PAGE_SIZE,
});
const activeStudyView = () => shell.activeStudyView();
const activeContextView = () => shell.activeContextView();
const glyph = (item, alt = 'radical image') => renderSubjectGlyph(item, alt, { resolveImage: curriculum.resolveImage });
const prettyDate = timestamp => new Date(timestamp).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
function toast(message) { $('#toast').textContent = message; $('#toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4500); }
function render() {
  const sv = activeStudyView();
  const prevAns = typeof document !== 'undefined' ? document.getElementById('answer') : null;
  const matchesActiveAnswer = Boolean(prevAns && sv?.item?.id && prevAns.dataset.qid === sv.item.id && prevAns.dataset.qkind === sv.kind);
  const prevPos = matchesActiveAnswer ? prevAns.selectionStart : null;
  const prevEnd = matchesActiveAnswer ? prevAns.selectionEnd : null;
  const draftAnswer = matchesActiveAnswer ? (prevAns.value || '') : '';
  const snapshot = shell.snapshot({ now: Date.now(), draftAnswer });
  const projection = projectWorkspace(snapshot);
  $('#app').innerHTML = renderPage(projection, {
    resolveImage: curriculum.resolveImage,
    resolveSubject: curriculum.get,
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
  return renderSubjectDetails(item, {
    context,
    status: context === 'detail' ? curriculum.statusOf(item, profile()) : null,
    canMarkKnown: !hasPassed(profile().progress[item.id]) && !activeContextView(),
    resolveSubject: curriculum.get,
    glyph,
    formatDate: prettyDate,
  });
}
function openSubject(id) {
  const item=curriculum.get(id); if(!item)return;
  const modal=$('#modal');modal.className='subject-dialog';modal.innerHTML=`<button class="modal-close" data-close aria-label="Close subject">${icon('close')}</button><span id="modal-title" class="sr-only">${esc(item.meaning)} details</span>${subjectDetails(item)}`;modal.showModal(); $('[data-close]',modal).onclick=()=>modal.close();
  modal.querySelectorAll('[data-action="mark-known"]').forEach(b=>b.onclick=()=>{const id=b.dataset.item;if(id)shell.dispatch('mark-known',id);});
  modal.querySelectorAll('[data-action="view-subject"]').forEach(b=>b.onclick=()=>{const id=b.dataset.item;if(id)shell.dispatch('view-subject',id);});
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
const CLICK_SELECTOR = [
  '[data-action]',
  '[data-nav]',
  '.brand',
  '.skip-link',
  '[data-filter]',
  '[data-page]',
  '[data-item]',
  '[data-batch]',
  '[data-daily-target]',
  '[data-review-batch]',
  '[data-lesson-jump]',
  '[data-context-choice]',
].join(', ');

appRoot.addEventListener('click', async (event) => {
  const el = event.target?.closest?.(CLICK_SELECTOR);
  if (!el || !appRoot.contains(el)) return;
  if (el.dataset.action) {
    await shell.dispatch(el.dataset.action, { ...el.dataset });
  } else if (el.dataset.nav) {
    shell.dispatch('nav', el.dataset.nav);
  } else if (el.classList.contains('brand')) {
    event.preventDefault();
    shell.dispatch('nav', 'dashboard');
  } else if (el.classList.contains('skip-link')) {
    event.preventDefault();
    const main = $('#main');
    main.focus();
    main.scrollIntoView({ block: 'start' });
  } else if (el.dataset.filter) {
    shell.dispatch('set-filter', el.dataset.filter);
  } else if (el.dataset.page) {
    const out = await shell.dispatch('library-page', el.dataset.page);
    if (out.handled && !out.busy) afterRender(() => $('.library-count')?.scrollIntoView({ block: 'nearest' }));
  } else if (el.dataset.item) {
    shell.dispatch('view-subject', el.dataset.item);
  } else if (el.dataset.batch) {
    shell.dispatch('set-batch-size', Number(el.dataset.batch));
  } else if (el.dataset.dailyTarget) {
    shell.dispatch('set-daily-target', Number(el.dataset.dailyTarget));
  } else if (el.dataset.reviewBatch) {
    shell.dispatch('set-review-batch-size', Number(el.dataset.reviewBatch));
  } else if (el.dataset.lessonJump) {
    shell.dispatch('lesson-jump', Number(el.dataset.lessonJump));
  } else if (el.dataset.contextChoice) {
    shell.dispatch('context-choice', el.dataset.contextChoice);
  }
});

appRoot.addEventListener('change', (event) => {
  const target = event.target;
  if (!target) return;
  if (target.id === 'library-level') {
    shell.dispatch('library-level', target.value === 'all' ? 'all' : Number(target.value));
  } else if (target.id === 'dashboard-level-select') {
    const val = Number(target.value);
    if (!Number.isNaN(val)) shell.dispatch('dashboard-level', val);
  } else if (target.id === 'import-file') {
    shell.dispatch('import-backup', target.files?.[0]);
  }
});

appRoot.addEventListener('submit', (event) => {
  const form = event.target;
  if (!form) return;
  if (form.id === 'answer-form') {
    event.preventDefault();
    const inputEl = $('#answer');
    shell.dispatch('submit-answer', inputEl ? inputEl.value : '');
  } else if (form.id === 'rename-form') {
    event.preventDefault();
    shell.dispatch('rename', $('#profile-name').value);
  } else if (form.id === 'days-studied-form') {
    event.preventDefault();
    shell.dispatch('set-days-studied', $('#days-studied-input').value);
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
    shell.dispatch('search', target.value);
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
