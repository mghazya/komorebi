import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {buildQuizQueue,feedbackSummary,hintBanners,toggleReviewWrapUp} from '../quiz.mjs';
import {scorePlacement, checkAnswer, subjectKindLabel, meaningPrompt, meaningSubtext, answerInputLabel, readingPrompt, readingSubtext, readingTypeLabel, newProfile} from '../engine.mjs';
import {createStudySession} from '../study-session.mjs';
const app=fs.readFileSync(new URL('../app.mjs',import.meta.url),'utf8');
function fn(name){const start=app.indexOf(`function ${name}(`);assert.ok(start>=0);const tail=app.slice(start);const end=tail.indexOf('\nfunction ',1);return end<0?tail:tail.slice(0,end);}
import {KANJI_READINGS} from '../kanji-readings.mjs';
const item={id:'kanji:test',type:'kanji',character:'去',meaning:'Past',meanings:['Past'],readings:['きょ','こ'],otherReadings:['さ'],meaningMnemonic:'meaning-story',readingMnemonic:'reading-story',sentences:[{japanese:'context-secret',english:'context-translation'}]};
function renderer(kind,remaining,feedback={correct:true,answer:'answer'}){
 const isRetry=Boolean(feedback?.retry);
 const hasRemaining=remaining.some(q=>q.id===item.id);
 const sv={
  phase:'quiz',mode:'placement',item,kind,position:0,
  progress:{selectedCount:1,finishedCount:0},
  subjectKindLabel:subjectKindLabel(item,kind),
  prompt:kind==='meaning'?meaningPrompt(item):readingPrompt(item),
  subtext:kind==='meaning'?meaningSubtext(item):readingSubtext(item),
  inputLabel:answerInputLabel(item,kind),
  inputLang:kind==='reading'?'ja':'en',
  placeholder:kind==='meaning'?'Your answer…':'かな or romaji…',
  feedback:feedback?{...feedback,summary:feedbackSummary(item,kind,feedback,remaining)}:null,
  infoOpen:true,
  canShowInfo:Boolean(feedback&&!isRetry),
  hints:feedback?hintBanners(item,kind,feedback):[],
  revealable:{
   meaning:Boolean(feedback&&!isRetry&&(kind==='meaning'||!hasRemaining)),
   reading:Boolean(feedback&&!isRetry&&(kind==='reading'||!hasRemaining)),
  },
  wrapUp:{available:false,active:false},
  milestone:null,
 };
 const c=vm.createContext({sv,esc:String,readingsOf:i=>i.readings,icon:()=>'',glyph:i=>i.character,charLenClass:()=>'char-len-1',KANJI_READINGS,subjectDetails:()=>'',renderLevelUpTooltip:()=>'',safeHref:x=>x,hoursText:()=>'',renderKanjiReadings:(it)=>{
  const d=KANJI_READINGS[it.character];
  return `<div class="kanji-readings-grid"><div class="reading-column is-primary"><span class="reading-column-title">On’yomi</span><p class="reading-column-items">${d.onyomi.join(', ')}</p></div><div class="reading-column"><span class="reading-column-title">Kun’yomi</span><p class="reading-column-items">${d.kunyomi.join(', ')}</p></div><div class="reading-column"><span class="reading-column-title">Nanori</span><p class="reading-column-items is-none">None</p></div></div>`;
 }});
 vm.runInContext(fn('renderStudySession'),c);
 return {c,html:()=>vm.runInContext('renderStudySession(sv)',c)};
}
for(const kind of ['meaning','reading'])for(const correct of [true,false]){
 test(`Item info is available after answering: ${kind}, correct=${correct}`,()=>{
  const other=kind==='meaning'?'reading':'meaning';
  const {html}=renderer(kind,[{id:item.id,kind:other}],{correct,answer:'answer'});
  const out=html();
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
test('Full item info remains available after all queue parts tested',()=>{
 const {html}=renderer('reading',[]);assert.match(html(),/Item Info/);assert.match(html(),/meaning-story/);assert.match(html(),/reading-story/);
});
test('Retry does not expose item info',()=>{
 const {html}=renderer('reading',[],{retry:true,answer:'other'});assert.doesNotMatch(html(),/Item Info|reading-story/);
});
test('Hint banner rendered as interactive button with toggle-info action',()=>{
 const multiItem = { ...item, meanings: ['Past', 'Previous'] };
 const feedback = { correct: true, answer: 'Past' };
 const sv = {
  phase: 'quiz', mode: 'placement', item: multiItem, kind: 'meaning', position: 0,
  progress: { selectedCount: 1, finishedCount: 0 },
  subjectKindLabel: subjectKindLabel(multiItem, 'meaning'),
  prompt: meaningPrompt(multiItem), subtext: meaningSubtext(multiItem),
  inputLabel: answerInputLabel(multiItem, 'meaning'), inputLang: 'en', placeholder: 'Your answer…',
  feedback: { ...feedback, summary: feedbackSummary(multiItem, 'meaning', feedback, []) },
  infoOpen: false, canShowInfo: true,
  hints: hintBanners(multiItem, 'meaning', feedback),
  revealable: { meaning: true, reading: true },
  wrapUp: { available: false, active: false }, milestone: null,
 };
 const c=vm.createContext({sv,esc:String,readingsOf:i=>i.readings,icon:()=>'',glyph:i=>i.character,charLenClass:()=>'char-len-1',KANJI_READINGS,renderKanjiReadings:()=>'',subjectDetails:()=>'',renderLevelUpTooltip:()=>'',safeHref:x=>x,hoursText:()=>''});
 vm.runInContext(fn('renderStudySession'),c);
 const html = vm.runInContext('renderStudySession(sv)',c);
 assert.match(html, /class="hint-banner"[^>]*data-action="toggle-info"/);
 assert.match(html, /Did you know this item has multiple possible meanings\?/);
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
 const selected=Array.from({length:25},(_,n)=>({id:String(n)}));
 const s={mode:'review',phase:'quiz',selected:[...selected],unstarted:selected.slice(10),queue:[{id:'0',kind:'meaning'}],finished:[],wrappingUp:false};
 for(let n=0;n<3;n++){
  toggleReviewWrapUp(s);assert.equal(s.selected.length,10);assert.equal(s.unstarted.length,0);assert.equal(s.wrappingUp,true);
  toggleReviewWrapUp(s);assert.deepEqual(s.selected,selected);assert.deepEqual(s.unstarted,selected.slice(10));
 }
 assert.deepEqual(s.queue,[{id:'0',kind:'meaning'}]);assert.deepEqual(s.finished,[]);
});
test('Milestone dismissal clears milestone silently without firing onChange',async()=>{
 const rad={id:'radical:test',type:'radical',level:1,character:'一',meaning:'Ground',meanings:['Ground']};
 let profile=newProfile('Test');
 profile.progress[rad.id]={stage:4,availableAt:0,mistakes:0};
 let changes=0;
 const ss=createStudySession({
  getItems:()=>[rad],
  getItem:id=>(id===rad.id?rad:null),
  getProfile:()=>profile,
  saveProfile:next=>{profile=next;return true;},
  getLevelOptions:()=>({levels:[1],loadedLevels:[1]}),
  onChange:()=>{changes++;},
  now:()=>1000,
 });
 assert.equal(ss.start({mode:'review'}).ok,true);
 const res=await ss.submitAnswer({answer:'Ground'});
 assert.equal(res.ok,true);
 assert.equal(ss.view().milestone?.stageAfter,5);
 const changesBefore=changes;
 ss.dismissMilestone();
 assert.equal(ss.view().milestone,null);
 assert.equal(changes,changesBefore);
 assert.equal(ss.view().phase,'quiz');
 assert.equal(ss.view().feedback?.correct,true);
});
test('Wrap-up redraw preserves the current input and cursor',()=>{
 let input={value:'にほn',selectionStart:3,selectionEnd:3,disabled:false};let focused=false;
 const c=vm.createContext({$:()=>input,render:()=>{input={value:'',disabled:false,focus:()=>focused=true,setSelectionRange:(a,b)=>{input.selectionStart=a;input.selectionEnd=b;}};}});
 vm.runInContext(fn('renderPreservingAnswer'),c);vm.runInContext('renderPreservingAnswer()',c);
 assert.equal(input.value,'にほn');assert.equal(input.selectionStart,3);assert.ok(focused);
});
test('Random queues retain all parts and placement never grants an incomplete subject',()=>{
 const items=Array.from({length:15},(_,n)=>({...item,id:String(n)}));
 const expected=items.flatMap(i=>['meaning','reading'].map(kind=>`${i.id}:${kind}`)).sort();
 for(let run=0;run<100;run++){
  const queue=buildQuizQueue(items);assert.deepEqual(queue.map(q=>`${q.id}:${q.kind}`).sort(),expected);
  for(let count=1;count<queue.length;count++){
   const answers=queue.slice(0,count).map(q=>({...q,correct:true}));
   const score=scorePlacement(answers,{expected:queue});
   for(const id of score.grantIds)assert.ok(['meaning','reading'].every(kind=>answers.some(q=>q.id===id&&q.kind===kind)));
  }
 }
});

test('Security: Hardcoded PII and backdoor logic are removed from app.mjs', () => {
 assert.doesNotMatch(app, /danargading/i, 'Personal email must not be hardcoded in app.mjs');
 assert.doesNotMatch(app, /ensureAccountBaseline/, 'Account baseline backdoor must not exist');
 assert.doesNotMatch(app, /window\.__komorebi/, 'Debug internal state must not be exposed on window');
});

test('Security: safeHref properly sanitizes URLs and prevents javascript: XSS', () => {
 const m = app.match(/const safeHref\s*=\s*(url\s*=>\s*\{[\s\S]*?\n\};)/);
 assert.ok(m, 'safeHref function definition must exist');
 const c = vm.createContext({ window: { location: { origin: 'https://komorebi.app' } }, URL });
 const safeHref = vm.runInContext(`(${m[1].replace(/;$/, '')})`, c);

 assert.equal(safeHref('https://www.wanikani.com/kanji/%E5%8E%BB'), 'https://www.wanikani.com/kanji/%E5%8E%BB');
 assert.equal(safeHref('http://example.com/test'), 'http://example.com/test');
 assert.equal(safeHref('javascript:alert(document.cookie)'), '');
 assert.equal(safeHref('data:text/html,<script>alert(1)</script>'), '');
 assert.equal(safeHref('vbscript:msgbox(1)'), '');
 assert.equal(safeHref(''), '');
 assert.equal(safeHref(null), '');
 assert.equal(safeHref(undefined), '');
});

test('Security: index.html has Content-Security-Policy and Referrer-Policy', () => {
 const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
 assert.match(html, /<meta\s+http-equiv=["']Content-Security-Policy["']/i);
 assert.match(html, /<meta\s+name=["']referrer["']\s+content=["']strict-origin-when-cross-origin["']/i);
});

test('Dashboard: subject-grid receives is-vocabulary class when filter is vocabulary', () => {
 assert.match(app, /class="subject-grid\s+\$\{filter==='vocabulary'\?'is-vocabulary':''\}"/, 'subject-grid must conditionally receive is-vocabulary class');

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
 const item1 = { id: 'kanji:1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'], readings: ['いち'] };
 const item2 = { id: 'kanji:2', type: 'kanji', level: 1, character: '二', meaning: 'Two', meanings: ['Two'], readings: ['に'] };
 const items = [item1, item2];
 const itemsById = new Map(items.map((it) => [it.id, it]));
 let profile = newProfile('Learner');
 profile.id = 'user-123';
 profile.progress[item1.id] = { stage: 1, availableAt: 0, mistakes: 0 };
 profile.progress[item2.id] = { stage: 1, availableAt: 0, mistakes: 0 };

 const makeSession = () => createStudySession({
  getItems: () => items,
  getItem: (id) => itemsById.get(id) || null,
  getProfile: () => profile,
  saveProfile: (next) => { profile = next; return true; },
  getLevelOptions: () => ({ levels: [1], loadedLevels: [1] }),
  reviewStore: mockLocalStorage,
  now: () => 1000,
 });

 const first = makeSession();
 assert.equal(first.start({ mode: 'review' }).ok, true);
 const firstItem = first.view().item;
 const firstKind = first.view().kind;
 const firstAnswer = firstKind === 'meaning' ? firstItem.meaning : firstItem.readings[0];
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
  const v = second.view();
  assert.ok(!(v.item.id === firstItem.id && v.kind === firstKind), 'already-completed part must not be re-asked');
  const ans = v.kind === 'meaning' ? v.item.meaning : v.item.readings[0];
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
 const c = vm.createContext({
  getItem: (id) => mockMap.get(id),
  glyph: (i) => i.character,
  esc: String,
 });

 const renderCompCode = app.slice(app.indexOf('function renderComponents('), app.indexOf('function subjectDetails('));
 vm.runInContext(renderCompCode, c);
 c.kanjiWithComps = kanjiWithComps;
 const html = vm.runInContext('renderComponents(kanjiWithComps)', c);

 assert.match(html, /class="component-chip radical"/);
 assert.match(html, /data-action="view-subject"/);
 assert.match(html, /data-item="radical:ground"/);
 assert.match(html, /data-item="radical:toe"/);
 assert.match(html, /Ground/);
 assert.match(html, /Toe/);
});

test('hintBanners only suggests other readings if multiple readings exist for the tested category', () => {
 // Single on'yomi kanji (心: on'yomi しん, kun'yomi こころ)
 const kanjiHeart = { id: 'kanji:心', type: 'kanji', character: '心', readings: ['しん'], otherReadings: ['こころ'] };
 const bannersHeart = hintBanners(kanjiHeart, 'reading', { correct: true });
 assert.deepEqual(bannersHeart, [], '心 should not show other readings banner because it only has one on’yomi reading');

 // Multi on'yomi kanji (去: on'yomi きょ, こ)
 const kanjiPast = { id: 'kanji:去', type: 'kanji', character: '去', readings: ['きょ', 'こ'], otherReadings: ['さ'] };
 const bannersPast = hintBanners(kanjiPast, 'reading', { correct: true });
 assert.deepEqual(bannersPast, ['This kanji has other on’yomi readings you may encounter.']);

 // Single kun'yomi kanji (川: on'yomi せん, kun'yomi かわ)
 const kanjiRiver = { id: 'kanji:川', type: 'kanji', character: '川', readings: ['かわ'], otherReadings: ['せん'] };
 const bannersRiver = hintBanners(kanjiRiver, 'reading', { correct: true });
 assert.deepEqual(bannersRiver, [], '川 should not show other readings banner because it only has one kun’yomi reading');

 // Multi kun'yomi kanji (上: kun'yomi うえ, あ, のぼ, etc.)
 const kanjiAboveKunyomi = { id: 'kanji:上', type: 'kanji', character: '上', readings: ['うえ'], otherReadings: ['じょう'] };
 const bannersAbove = hintBanners(kanjiAboveKunyomi, 'reading', { correct: true });
 assert.deepEqual(bannersAbove, ['This kanji has other kun’yomi readings you may encounter.']);

 // Multi-reading vocabulary (日本: にほん, にっぽん)
 const vocabJapan = { id: 'vocabulary:日本', type: 'vocabulary', character: '日本', readings: ['にほん', 'にっぽん'] };
 const bannersVocab = hintBanners(vocabJapan, 'reading', { correct: true });
 assert.deepEqual(bannersVocab, ['This vocabulary has other readings you may encounter.']);
});



