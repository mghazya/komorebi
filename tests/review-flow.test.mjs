import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {checkAnswer, newProfile} from '../engine.mjs';
import {renderBuildingBlocks, renderSubjectInfoDrawer} from '../subject-view.mjs';
import {createStudySession} from '../study-session.mjs';
import {renderStudySession, renderDashboard} from '../app-view.mjs';
import {renderPreservingAnswer} from '../workspace-shell.mjs';
const app=fs.readFileSync(new URL('../app.mjs',import.meta.url),'utf8');
import {KANJI_READINGS} from '../kanji-readings.mjs';
const subject={id:'kanji:test',type:'kanji',level:1,character:'去',meaning:'Past',meanings:['Past'],readings:['きょ','こ'],otherReadings:['さ'],meaningMnemonic:'meaning-story',readingMnemonic:'reading-story',sentences:[{japanese:'context-secret',english:'context-translation'}]};
function startFreePracticeSession(testSubject,{firstKind='reading'}={}){
 let profile=newProfile('Test');
 const session=createStudySession({
  getItems:()=>[testSubject],
  getItem:id=>(id===testSubject.id?testSubject:null),
  getProfile:()=>profile,
  saveProfile:next=>{profile=next;return {ok:true,blocked:false,stale:false,notice:null};},
  getLevelOptions:()=>({levels:[testSubject.level||1],loadedLevels:[testSubject.level||1]}),
  random:()=>(firstKind==='meaning'?0.99:0),
 });
 assert.equal(session.start({mode:'practice',items:[testSubject]}).ok,true);
 return session;
}
for(const kind of ['meaning','reading'])for(const correct of [true,false]){
 test(`Subject info is available after answering: ${kind}, correct=${correct}`,async()=>{
  const session=startFreePracticeSession(subject,{firstKind:kind});
  assert.equal(session.view().kind,kind);
  const answer=correct?(kind==='meaning'?'Past':'きょ'):(kind==='meaning'?'wrong':'あ');
  await session.submitAnswer({answer});
  assert.equal(
   session.view().feedback.summary,
   correct ? (kind==='meaning'?'Past':'きょ / こ') : (kind==='meaning'?'Answer: Past':'Answer: きょ / こ')
  );
  session.toggleInfo();
  const out=renderStudySession(session.view());
  assert.match(out,/Item Info/);
  if(kind==='meaning'){
   assert.match(out,/meaning-story/);
   assert.doesNotMatch(out,/reading-story/);
  }else{
   assert.match(out,/reading-story/);
   assert.match(out,/On’yomi/);
   assert.match(out,/Kun’yomi/);
   assert.match(out,/Nanori/);
   assert.doesNotMatch(out,/meaning-story/);
  }
 });
}
test('Full subject info remains available after all queue parts tested',async()=>{
 const session=startFreePracticeSession(subject,{firstKind:'meaning'});
 assert.equal(session.view().kind,'meaning');
 await session.submitAnswer({answer:'Past'});
 await session.continueAnswer();
 assert.equal(session.view().kind,'reading');
 await session.submitAnswer({answer:'きょ'});
 assert.equal(session.view().feedback.summary,'Past · きょ / こ');
 session.toggleInfo();
 const out=renderStudySession(session.view());
 assert.match(out,/Item Info/);
 assert.match(out,/meaning-story/);
 assert.match(out,/reading-story/);
});
test('Retry does not expose subject info',async()=>{
 const session=startFreePracticeSession(subject,{firstKind:'reading'});
 assert.equal(session.view().kind,'reading');
 await session.submitAnswer({answer:'さ'});
 assert.equal(session.view().feedback?.retry,true);
 assert.doesNotMatch(renderStudySession(session.view()),/Item Info|reading-story/);
});
test('Hint banner rendered as interactive button with toggle-info action',async()=>{
 const multiSubject = { ...subject, meanings: ['Past', 'Previous'] };
 const session = startFreePracticeSession(multiSubject, { firstKind: 'meaning' });
 assert.equal(session.view().kind, 'meaning');
 await session.submitAnswer({ answer: 'Past' });
 const out = renderStudySession(session.view());
 assert.match(out, /class="hint-banner"[^>]*data-action="toggle-info"/);
 assert.match(out, /Did you know this item has multiple possible meanings\?/);
});
test('Kanji readings dataset accurately maps On’yomi, Kun’yomi, and Nanori for sample kanji',()=>{
 assert.deepEqual(KANJI_READINGS['去'], { onyomi: ['きょ', 'こ'], kunyomi: ['さ'], nanori: [], primaryType: 'onyomi' });
 assert.deepEqual(KANJI_READINGS['一'], { onyomi: ['いち', 'いつ'], kunyomi: ['ひと'], nanori: ['かず'], primaryType: 'onyomi' });
 assert.deepEqual(KANJI_READINGS['川'], { onyomi: ['せん'], kunyomi: ['かわ'], nanori: [], primaryType: 'kunyomi' });
 assert.deepEqual(KANJI_READINGS['輔'], { onyomi: ['ふ', 'ほ'], kunyomi: ['たす'], nanori: ['すけ'], primaryType: 'nanori' });
 assert.deepEqual(KANJI_READINGS['馬'], { onyomi: ['ば', 'め'], kunyomi: ['うま', 'ま'], nanori: [], primaryType: 'onyomi' });
 assert.deepEqual(KANJI_READINGS['実'], { onyomi: ['じつ'], kunyomi: ['み', 'みの', 'さね'], nanori: [], primaryType: 'onyomi' });
 assert.deepEqual(KANJI_READINGS['豊'], { onyomi: ['ほう'], kunyomi: ['ゆた'], nanori: ['とよ'], primaryType: 'onyomi' });
 assert.deepEqual(KANJI_READINGS['河'], { onyomi: ['か'], kunyomi: ['かわ'], nanori: ['こう', 'こお'], primaryType: 'onyomi' });
 assert.deepEqual(KANJI_READINGS['猛'], { onyomi: ['もう'], kunyomi: ['たけ'], nanori: [], primaryType: 'onyomi' });
 assert.deepEqual(KANJI_READINGS['胡'], { onyomi: ['こ', 'う', 'ご'], kunyomi: ['なんぞ'], nanori: ['きゅう'], primaryType: 'onyomi' });
 assert.deepEqual(KANJI_READINGS['椎'], { onyomi: ['つい'], kunyomi: ['しい'], nanori: [], primaryType: 'onyomi' });
});
test('Wrap up preserves all unstarted subjects and can be cancelled repeatedly',()=>{
 const subjects=Array.from({length:25},(_,n)=>({id:`radical:${n}`,type:'radical',level:1,character:'一',meaning:`Item ${n}`,meanings:[`Item ${n}`]}));
 const subjectsById=new Map(subjects.map(s=>[s.id,s]));
 let profile=newProfile('Test');
 for(const s of subjects) profile.progress[s.id]={stage:1,availableAt:0,mistakes:0};
 const studySession=createStudySession({
  getItems:()=>subjects,
  getItem:id=>subjectsById.get(id)||null,
  getProfile:()=>profile,
  saveProfile:next=>{profile=next;return {ok:true,blocked:false,stale:false,notice:null};},
  getLevelOptions:()=>({levels:[1],loadedLevels:[1]}),
  now:()=>1000,
 });
 assert.equal(studySession.start({mode:'review'}).ok,true);
 const initialSubjectId=studySession.view().item.id;
 for(let n=0;n<3;n++){
  assert.equal(studySession.toggleWrapUp().ok,true);
  assert.equal(studySession.view().wrapUp.active,true);
  assert.equal(studySession.view().wrapUp.pausedCount,15);
  assert.equal(studySession.view().progress.selectedCount,10);
  assert.equal(studySession.toggleWrapUp().ok,true);
  assert.equal(studySession.view().wrapUp.active,false);
  assert.equal(studySession.view().wrapUp.pausedCount,0);
  assert.equal(studySession.view().progress.selectedCount,25);
 }
 assert.equal(studySession.view().item.id,initialSubjectId);
 assert.equal(studySession.view().progress.finishedCount,0);
});
test('Milestone dismissal clears milestone silently without firing onChange',async()=>{
 const rad={id:'radical:test',type:'radical',level:1,character:'一',meaning:'Ground',meanings:['Ground']};
 let profile=newProfile('Test');
 profile.progress[rad.id]={stage:4,availableAt:0,mistakes:0};
 let changes=0;
 const studySession=createStudySession({
  getItems:()=>[rad],
  getItem:id=>(id===rad.id?rad:null),
  getProfile:()=>profile,
  saveProfile:next=>{profile=next;return {ok:true,blocked:false,stale:false,notice:null};},
  getLevelOptions:()=>({levels:[1],loadedLevels:[1]}),
  onChange:()=>{changes++;},
  now:()=>1000,
 });
 assert.equal(studySession.start({mode:'review'}).ok,true);
 const res=await studySession.submitAnswer({answer:'Ground'});
 assert.equal(res.ok,true);
 assert.equal(studySession.view().milestone?.stageAfter,5);
 const changesBefore=changes;
 studySession.dismissMilestone();
 assert.equal(studySession.view().milestone,null);
 assert.equal(changes,changesBefore);
 assert.equal(studySession.view().phase,'quiz');
 assert.equal(studySession.view().feedback?.correct,true);
});
test('Wrap-up redraw preserves the current input and cursor',()=>{
 let input={value:'にほn',selectionStart:3,selectionEnd:3,disabled:false};let focused=false;
 renderPreservingAnswer(
  ()=>input,
  ()=>{input={value:'',disabled:false,focus:()=>focused=true,setSelectionRange:(a,b)=>{input.selectionStart=a;input.selectionEnd=b;}};},
 );
 assert.equal(input.value,'にほn');assert.equal(input.selectionStart,3);assert.equal(input.selectionEnd,3);assert.ok(focused);
});
test('Random queues retain all parts and placement never grants an incomplete subject',async()=>{
 const subjects=Array.from({length:15},(_,n)=>({...subject,id:`kanji:${n}`,level:1,dependencies:[]}));
 const subjectsById=new Map(subjects.map(s=>[s.id,s]));
 const expected=subjects.flatMap(s=>['meaning','reading'].map(kind=>`${s.id}:${kind}`)).sort();

 // Free Practice builds a full shuffled queue retaining every meaning + reading part.
 for(let run=0;run<10;run++){
  const practice=createStudySession({
   getItems:()=>subjects,
   getItem:id=>subjectsById.get(id)||null,
   getProfile:()=>newProfile('Test'),
   saveProfile:()=>({ok:true,blocked:false,stale:false,notice:null}),
   getLevelOptions:()=>({levels:[1],loadedLevels:[1]}),
  });
  assert.equal(practice.start({mode:'practice',items:subjects,limit:15}).ok,true);
  const seen=[];
  while(practice.view().phase==='quiz'){
   const v=practice.view();
   seen.push(`${v.item.id}:${v.kind}`);
   const ans=v.kind==='meaning'?v.item.meaning:v.item.readings[0];
   await practice.submitAnswer({answer:ans});
   await practice.continueAnswer();
  }
  assert.deepEqual(seen.sort(),expected);
 }

 // Placement early 8-streak finish never grants Guru I to a subject with an unanswered part.
 for(let run=0;run<10;run++){
  let profile=newProfile('Test');
  const placement=createStudySession({
   getItems:()=>subjects,
   getItem:id=>subjectsById.get(id)||null,
   getProfile:()=>profile,
   saveProfile:next=>{profile=next;return {ok:true,blocked:false,stale:false,notice:null};},
   getLevelOptions:()=>({levels:[1],loadedLevels:[1]}),
   now:()=>1000,
  });
  assert.equal(placement.start({mode:'placement'}).ok,true);
  const answeredBySubject=new Map();
  while(placement.view().phase==='quiz'){
   const v=placement.view();
   if(!answeredBySubject.has(v.item.id)) answeredBySubject.set(v.item.id,new Set());
   answeredBySubject.get(v.item.id).add(v.kind);
   const ans=v.kind==='meaning'?v.item.meaning:v.item.readings[0];
   await placement.submitAnswer({answer:ans});
   await placement.continueAnswer();
  }
  assert.equal(placement.view().phase,'done');
  for(const id of placement.view().completion.placementGranted){
   const parts=answeredBySubject.get(id);
   assert.ok(parts?.has('meaning')&&parts?.has('reading'),`${id} must not be granted without both meaning and reading`);
  }
 }
});

test('Security: Hardcoded PII and backdoor logic are removed from app.mjs', () => {
 assert.doesNotMatch(app, /danargading/i, 'Personal email must not be hardcoded in app.mjs');
 assert.doesNotMatch(app, /ensureAccountBaseline/, 'Account baseline backdoor must not exist');
 assert.doesNotMatch(app, /window\.__komorebi/, 'Debug internal state must not be exposed on window');
});

test('Security: index.html has Content-Security-Policy and Referrer-Policy', () => {
 const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
 assert.match(html, /<meta\s+http-equiv=["']Content-Security-Policy["']/i);
 assert.match(html, /<meta\s+name=["']referrer["']\s+content=["']strict-origin-when-cross-origin["']/i);
});

test('Dashboard: subject-grid receives is-vocabulary class when filter is vocabulary', () => {
 const baseInput = {
  selectedLevel: 1,
  learnerLevel: 1,
  availableLevels: [1],
  nextLevel: 2,
  subjects: [{ id: 'vocab:test', type: 'vocabulary', level: 1, character: '木', meaning: 'Tree' }],
  now: Date.UTC(2026, 11, 8, 12, 0),
 };
 const vocabHtml = renderDashboard({ ...baseInput, filter: 'vocabulary' });
 assert.match(vocabHtml, /class="subject-grid is-vocabulary"/, 'subject-grid must receive is-vocabulary class for vocabulary filter');

 const kanjiHtml = renderDashboard({ ...baseInput, filter: 'kanji' });
 assert.doesNotMatch(kanjiHtml, /class="subject-grid is-vocabulary"/, 'subject-grid must omit is-vocabulary class for non-vocabulary filter');

 const css = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8');
 assert.match(css, /\.subject-grid\.is-vocabulary\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;/s, 'is-vocabulary must use flex-wrap');
 assert.match(css, /\.subject-tile\.vocabulary\s*\{[^}]*width:\s*auto\s*!important;[^}]*white-space:\s*nowrap;/s, 'vocabulary tile must have auto-width and nowrap');
});

test('Kanji alternative reading retry returns specific on’yomi/kun’yomi/nanori prompt', () => {
 const kanjiCar = { id: 'kanji:車', type: 'kanji', character: '車', readings: ['しゃ'], otherReadings: ['くるま'] };
 const res = checkAnswer(kanjiCar, 'reading', 'くるま');
 assert.equal(res.correct, false);
 assert.equal(res.retry, true);
 assert.equal(res.message, 'We’re looking for the on’yomi reading. No mistake counted.');

 const kanjiRiver = { id: 'kanji:川', type: 'kanji', character: '川', readings: ['かわ'], otherReadings: ['せん'] };
 const resRiver = checkAnswer(kanjiRiver, 'reading', 'せん');
 assert.equal(resRiver.correct, false);
 assert.equal(resRiver.retry, true);
 assert.equal(resRiver.message, 'We’re looking for the kun’yomi reading. No mistake counted.');

 const kanjiUncle = { id: 'kanji:叔', type: 'kanji', character: '叔', readings: ['お'], otherReadings: ['しゅく'] };
 const resUncle = checkAnswer(kanjiUncle, 'reading', 'しゅく');
 assert.equal(resUncle.correct, false);
 assert.equal(resUncle.retry, true);
 assert.equal(resUncle.message, 'This question asks for nanori (a name reading). No mistake counted.');

 const kanjiOne = { id: 'kanji:一', type: 'kanji', character: '一', readings: ['いち', 'いつ'], otherReadings: ['ひと', 'かず'] };
 const resOneNanori = checkAnswer(kanjiOne, 'reading', 'かず');
 assert.equal(resOneNanori.correct, false);
 assert.equal(resOneNanori.retry, true);
 assert.equal(resOneNanori.message, 'We’re looking for the on’yomi reading. No mistake counted.');
});

test('Review session persistence saves and resumes queue preserving partially completed items', async () => {
 const store = new Map();
 const mockLocalStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
 };
 const subject1 = { id: 'kanji:1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'], readings: ['いち'] };
 const subject2 = { id: 'kanji:2', type: 'kanji', level: 1, character: '二', meaning: 'Two', meanings: ['Two'], readings: ['に'] };
 const subjects = [subject1, subject2];
 const subjectsById = new Map(subjects.map((subject) => [subject.id, subject]));
 let profile = newProfile('Learner');
 profile.id = 'user-123';
 profile.progress[subject1.id] = { stage: 1, availableAt: 0, mistakes: 0 };
 profile.progress[subject2.id] = { stage: 1, availableAt: 0, mistakes: 0 };

 const makeSession = () => createStudySession({
  getItems: () => subjects,
  getItem: (id) => subjectsById.get(id) || null,
  getProfile: () => profile,
  saveProfile: (next) => { profile = next; return { ok: true, blocked: false, stale: false, notice: null }; },
  getLevelOptions: () => ({ levels: [1], loadedLevels: [1] }),
  reviewStore: mockLocalStorage,
  now: () => 1000,
 });

 const first = makeSession();
 assert.equal(first.start({ mode: 'review' }).ok, true);
 const firstSubject = first.view().item;
 const firstKind = first.view().kind;
 const firstAnswer = firstKind === 'meaning' ? firstSubject.meaning : firstSubject.readings[0];
 await first.submitAnswer({ answer: firstAnswer });
 await first.continueAnswer();
 first.leave({ force: true });

 const second = makeSession();
 const resumed = second.start({ mode: 'review' });
 assert.equal(resumed.ok, true);
 assert.equal(second.view().progress.remaining, 3);
 assert.equal(second.view().progress.answers, 1);
 assert.equal(second.view().progress.correct, 1);
 assert.equal(second.view().progress.finishedCount, 0);
 // Answering the remaining 3 prompts finishes the session without re-asking the completed part.
 for (let step = 0; step < 3; step++) {
  const view = second.view();
  assert.ok(!(view.item.id === firstSubject.id && view.kind === firstKind), 'already-completed part must not be re-asked');
  const ans = view.kind === 'meaning' ? view.item.meaning : view.item.readings[0];
  await second.submitAnswer({ answer: ans });
  await second.continueAnswer();
 }
 assert.equal(second.view().phase, 'done');
 assert.equal(second.view().completion.finishedCount, 2);
});

test('Building blocks render clickable chips with data-action view-subject', () => {
 const comp1 = { id: 'radical:ground', type: 'radical', character: '一', meaning: 'Ground' };
 const comp2 = { id: 'radical:toe', type: 'radical', character: 'ト', meaning: 'Toe' };
 const kanjiWithComps = {
  id: 'kanji:下',
  type: 'kanji',
  character: '下',
  meaning: 'Below',
  components: [
   { id: 'radical:ground', name: 'Ground', character: '一' },
   { id: 'radical:toe', name: 'Toe', character: 'ト' }
  ],
 };
 const mockMap = new Map([['radical:ground', comp1], ['radical:toe', comp2]]);
 const html = renderBuildingBlocks(kanjiWithComps.components, {
  resolveSubject: (id) => mockMap.get(id),
  glyph: (i) => i.character,
  esc: String,
 });

 assert.match(html, /class="component-chip radical"/);
 assert.match(html, /data-action="view-subject"/);
 assert.match(html, /data-item="radical:ground"/);
 assert.match(html, /data-item="radical:toe"/);
 assert.match(html, /Ground/);
 assert.match(html, /Toe/);
});

test('Study Session hints only suggest other readings if multiple readings exist for the tested category', async () => {
 const submitFirst = async (testSubject, kind, answer) => {
  const session = startFreePracticeSession(testSubject, { firstKind: kind });
  assert.equal(session.view().kind, kind);
  await session.submitAnswer({ answer });
  return session.view().hints;
 };

 // Single on'yomi kanji (心: on'yomi しん, kun'yomi こころ)
 const kanjiHeart = { id: 'kanji:心', type: 'kanji', level: 1, character: '心', meaning: 'Heart', meanings: ['Heart'], readings: ['しん'], otherReadings: ['こころ'] };
 assert.deepEqual(await submitFirst(kanjiHeart, 'reading', 'しん'), [], '心 should not show other readings banner because it only has one on’yomi reading');

 // Multi on'yomi kanji (去: on'yomi きょ, こ)
 const kanjiPast = { id: 'kanji:去', type: 'kanji', level: 1, character: '去', meaning: 'Past', meanings: ['Past'], readings: ['きょ', 'こ'], otherReadings: ['さ'] };
 assert.deepEqual(await submitFirst(kanjiPast, 'reading', 'きょ'), ['This kanji has other on’yomi readings you may encounter.']);

 // Single kun'yomi kanji (川: on'yomi せん, kun'yomi かわ)
 const kanjiRiver = { id: 'kanji:川', type: 'kanji', level: 1, character: '川', meaning: 'River', meanings: ['River'], readings: ['かわ'], otherReadings: ['せん'] };
 assert.deepEqual(await submitFirst(kanjiRiver, 'reading', 'かわ'), [], '川 should not show other readings banner because it only has one kun’yomi reading');

 // Multi kun'yomi kanji (上: kun'yomi うえ, あ, のぼ, etc.)
 const kanjiAboveKunyomi = { id: 'kanji:上', type: 'kanji', level: 1, character: '上', meaning: 'Above', meanings: ['Above'], readings: ['うえ'], otherReadings: ['じょう'] };
 assert.deepEqual(await submitFirst(kanjiAboveKunyomi, 'reading', 'うえ'), ['This kanji has other kun’yomi readings you may encounter.']);

 // Multi-reading vocabulary (日本: にほん, にっぽん)
 const vocabJapan = { id: 'vocabulary:日本', type: 'vocabulary', level: 1, character: '日本', meaning: 'Japan', meanings: ['Japan'], readings: ['にほん', 'にっぽん'] };
 assert.deepEqual(await submitFirst(vocabJapan, 'reading', 'にほん'), ['This vocabulary has other readings you may encounter.']);

 // Single nanori kanji (叔: nanori お)
 const kanjiUncle = { id: 'kanji:叔', type: 'kanji', level: 1, character: '叔', meaning: 'Uncle', meanings: ['Uncle'], readings: ['お'] };
 assert.deepEqual(await submitFirst(kanjiUncle, 'reading', 'お'), []);

 // Multi nanori kanji (瑛: nanori あき, あきら)
 const kanjiCrystal = { id: 'kanji:瑛', type: 'kanji', level: 1, character: '瑛', meaning: 'Crystal', meanings: ['Crystal'], readings: [{ reading: 'あき' }] };
 assert.deepEqual(
  await submitFirst(kanjiCrystal, 'reading', 'あき'),
  ['This kanji has other nanori readings you may encounter.']
 );

 // Near-miss check preserves 3-letter word detection with original display casing
 const shortWord = { id: 'kanji:車', type: 'kanji', level: 1, character: '車', meaning: 'Car', meanings: ['Car'], readings: ['しゃ'] };
 assert.deepEqual(
  await submitFirst(shortWord, 'meaning', 'cat'),
  ['Almost! Did you mean “Car”?', 'Need help? View the correct meaning and mnemonic.']
 );
});

test('Study Session view() -> renderSubjectInfoDrawer enforces revealability end-to-end', async () => {
 const radical = { id: 'radical:earth', type: 'radical', level: 1, character: '土', meaning: 'Dirt', meanings: ['Dirt'] };
 const kanji = {
  id: 'kanji:去',
  type: 'kanji',
  level: 1,
  character: '去',
  meaning: 'Past',
  meanings: ['Past'],
  readings: ['きょ', 'こ'],
  meaningMnemonic: 'meaning-story',
  readingMnemonic: 'reading-story',
  components: [{ id: 'radical:earth', name: 'Dirt', character: '土' }],
  sentences: [{ japanese: 'context-secret', english: 'context-translation' }],
  sourceUrl: 'https://www.wanikani.com/kanji/去',
 };
 const subjects = [radical, kanji];
 const byId = new Map(subjects.map((s) => [s.id, s]));
 let profile = newProfile('Test');
 const session = createStudySession({
  getItems: () => subjects,
  getItem: (id) => byId.get(id) || null,
  getProfile: () => profile,
  saveProfile: (next) => { profile = next; return { ok: true, blocked: false, stale: false, notice: null }; },
  getLevelOptions: () => ({ levels: [1], loadedLevels: [1] }),
  random: () => 0,
 });
 const drawerOpts = {
  resolveSubject: (id) => byId.get(id) || null,
  glyph: (s) => s.character,
  esc: String,
  safeHref: (u) => u,
 };

 session.start({ mode: 'practice', pool: [kanji] });
 assert.equal(renderSubjectInfoDrawer(session.view(), drawerOpts), '');

 const firstKind = session.view().kind;
 if (firstKind === 'reading') {
  await session.submitAnswer({ answer: 'さ' }); // kun'yomi alternative -> Retry
  assert.equal(session.view().feedback?.retry, true);
  assert.equal(renderSubjectInfoDrawer(session.view(), drawerOpts), '');
  await session.submitAnswer({ answer: 'きょ' });
 } else {
  await session.submitAnswer({ answer: 'Past' });
 }

 session.toggleInfo();
 const partialHtml = renderSubjectInfoDrawer(session.view(), drawerOpts);
 assert.match(partialHtml, /Hide Item Info/);
 assert.doesNotMatch(partialHtml, /context-secret/);
 if (firstKind === 'meaning') {
  assert.match(partialHtml, /meaning-story/);
  assert.doesNotMatch(partialHtml, /reading-story/);
 } else {
  assert.match(partialHtml, /reading-story/);
  assert.match(partialHtml, /On’yomi/);
  assert.doesNotMatch(partialHtml, /meaning-story/);
 }

 await session.continueAnswer();
 if (session.view().kind === 'reading') {
  await session.submitAnswer({ answer: 'きょ' });
 } else {
  await session.submitAnswer({ answer: 'Past' });
 }
 session.toggleInfo();
 const fullHtml = renderSubjectInfoDrawer(session.view(), drawerOpts);
 assert.match(fullHtml, /meaning-story/);
 assert.match(fullHtml, /reading-story/);
 assert.match(fullHtml, /On’yomi/);
 assert.match(fullHtml, /context-secret/);
 assert.match(fullHtml, /data-item="radical:earth"/);
});

test('Study Session view() -> renderSubjectInfoDrawer reveals Vocabulary CONTEXT on meaning-first answer', async () => {
 const kanji = { id: 'kanji:当', type: 'kanji', level: 5, character: '当', meaning: 'Correct', meanings: ['Correct'], readings: ['とう'] };
 const vocab = {
  id: 'vocabulary:当たる',
  type: 'vocabulary',
  level: 5,
  character: '当たる',
  meaning: 'To Be Right',
  meanings: ['To Be Right', 'To Be On Target', 'To Touch', 'To Hit'],
  readings: ['あたる'],
  meaningMnemonic: 'vocab-meaning-story',
  readingMnemonic: 'vocab-reading-story',
  components: [{ id: 'kanji:当', name: 'Correct', character: '当' }],
  sentences: [{ japanese: '光が当たる', english: 'the light hits, the light shines' }],
  sourceUrl: 'https://www.wanikani.com/vocabulary/%E5%BD%93%E3%81%9F%E3%82%8B',
 };
 const subjects = [kanji, vocab];
 const byId = new Map(subjects.map((s) => [s.id, s]));
 let profile = newProfile('Test');
 const session = createStudySession({
  getItems: () => subjects,
  getItem: (id) => byId.get(id) || null,
  getProfile: () => profile,
  saveProfile: (next) => { profile = next; return { ok: true, blocked: false, stale: false, notice: null }; },
  getLevelOptions: () => ({ levels: [5], loadedLevels: [5] }),
  random: () => 0.99,
 });
 const drawerOpts = {
  resolveSubject: (id) => byId.get(id) || null,
  glyph: (s) => s.character,
  esc: String,
  safeHref: (u) => u,
 };

 session.start({ mode: 'practice', pool: [vocab] });
 assert.equal(session.view().kind, 'meaning');
 assert.equal(renderSubjectInfoDrawer(session.view(), drawerOpts), '');

 await session.submitAnswer({ answer: 'あたる' }); // kana on meaning -> Retry
 assert.equal(session.view().feedback?.retry, true);
 assert.equal(renderSubjectInfoDrawer(session.view(), drawerOpts), '');

 await session.submitAnswer({ answer: 'To Be Right' });
 session.toggleInfo();
 const meaningFirstHtml = renderSubjectInfoDrawer(session.view(), drawerOpts);
 assert.match(meaningFirstHtml, /MEANINGS/);
 assert.match(meaningFirstHtml, /CONTEXT/);
 assert.match(meaningFirstHtml, /光が当たる/);
 assert.doesNotMatch(meaningFirstHtml, /READINGS/);
});




