import {
  SCHEDULED_PACKS,
  PATTERNS,
  emptyGrammar,
  grammarState,
  createGrammarSession,
  activeQuestion,
  exposeQuestion,
  answerGrammar,
  advanceGrammar,
  completionEvents,
} from "./grammar.mjs";
import {
  createGrammarStore,
  createGrammarDrafts,
} from "./grammar-store.mjs";
import { validateContextPack } from "./context.mjs";
import { createCloudClient } from "./cloud.mjs";
import { CLOUD_CONFIG } from "./config.js";
const root = document.querySelector("#grammar-app");
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const cloud = createCloudClient(CLOUD_CONFIG);
const guestState = () => {
  try {
    const raw = localStorage.getItem("komorebi.study.v1");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
const readOnlyCoreProgress = () => {
  if (signedIn) return null;
  const st = guestState();
  const active = st?.profiles?.find((p) => p.id === st.activeProfileId);
  return active?.progress && typeof active.progress === "object"
    ? active.progress
    : null;
};
const ownerNow = () =>
  cloud.getSession()?.user?.id
    ? `account:${cloud.getSession().user.id}`
    : `guest:${guestState()?.activeProfileId || "grammar-pilot"}`;
const owner = ownerNow(),
  signedIn = owner.startsWith("account:");
const current = () => ownerNow() === owner;
const store = createGrammarStore({
  owner,
  cloud: signedIn ? cloud : null,
  isCurrent: current,
});
const drafts = createGrammarDrafts(owner);
let packs = [],
  doc = emptyGrammar(),
  session = null,
  help = null,
  showReading = false,
  notice = "",
  error = "",
  working = false,
  ready = false;
const allPatterns = () => packs.flatMap((p) => p.patterns);
const findPattern = (patternId) =>
  allPatterns().find((p) => p.id === patternId);
const findPack = (packId) => packs.find((p) => p.id === packId) || null;
const date = (t) =>
  new Date(t).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
function checkOwner() {
  if (!current())
    throw Error(
      "The active learner changed. Return to Komorebi and reopen this page.",
    );
}
function top() {
  return `<a href="./">← Komorebi dashboard</a><p class="eyebrow">PACKS 1–7 · SCHEDULED GRAMMAR REVIEWS</p>`;
}
function renderWords(words) {
  return words
    .map((w, i) => {
      if (w.punctuation && i > 0 && !words[i - 1].punctuation) return "";
      const token = w.blank
        ? '<span class="blank" aria-label="blank">（　）</span>'
        : w.punctuation
          ? esc(w.text)
          : `<button class="word" data-word="${i}" aria-label="${esc(w.text)}: reading and meaning">${esc(w.text)}</button>`;
      return words[i + 1]?.punctuation
        ? `<span class="word-cluster">${token}${esc(words[i + 1].text)}</span>`
        : token;
    })
    .join("");
}
function render() {
  if (!current()) {
    root.innerHTML =
      top() +
      "<h1>Learner changed</h1><p>Reopen grammar reviews from the dashboard. Your saved session stays with its original learner.</p>";
    return;
  }
  const alerts = `${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ""}${error ? `<p class="notice error" role="alert">${esc(error)}</p>` : ""}`;
  if (!ready) {
    root.innerHTML =
      top() +
      `<h1>Grammar reviews</h1>${alerts}<p>${signedIn ? "Check your connection. If this is the first pilot visit, the owner must finish grammar cloud setup." : "The pilot could not open. Check your connection and browser storage."} Your regular lessons and reviews are unchanged.</p><button data-action="reload">Try again</button>`;
    bind();
    return;
  }
  if (!session) {
    const state = grammarState(doc),
      allDue = PATTERNS.filter(
        (id) => state[id].step && state[id].nextReviewAt <= Date.now(),
      ),
      saved = drafts.list();
    const packSections = packs
      .map((pPack) => {
        const ids = pPack.patterns.map((p) => p.id);
        const due = ids.filter(
          (id) => state[id].step && state[id].nextReviewAt <= Date.now(),
        );
        const unenrolled = ids.filter((id) => !state[id].step);
        return `<section class="panel" data-pack-panel="${esc(pPack.id)}"><h2>${esc(pPack.title)}</h2>${pPack.patterns
          .map((p) => {
            const r = state[p.id];
            return `<div class="pattern"><strong lang="ja">${esc(p.pattern)}</strong><div>${esc(p.gloss)}</div><div class="status">${r.step ? (r.nextReviewAt <= Date.now() ? "Review due" : `Practised · Next review ${date(r.nextReviewAt)}`) : "Review schedule not started"}</div></div>`;
          })
          .join(
            "",
          )}<div class="actions">${due.length ? `<button class="primary" data-action="review" data-pack="${esc(pPack.id)}">Review ${due.length} due pattern${due.length === 1 ? "" : "s"} · ${due.length * 2} questions</button>` : ""}${unenrolled.length ? `<button class="primary" data-action="enroll" data-pack="${esc(pPack.id)}">Start review schedule · ${unenrolled.length * 2}-question check</button>` : ""}<button data-action="practice" data-pack="${esc(pPack.id)}">Practice freely · 6 questions</button></div></section>`;
      })
      .join("");
    root.innerHTML =
      top() +
      `<h1>A little practice.<br>A lasting understanding.</h1><p>Review familiar grammar in different sentences across Beginner Packs 1–7. Packs 8–11 remain in Practice in context until their review banks are expanded. Your kanji, radical and vocabulary schedules stay separate.</p>${alerts}<p class="muted">${signedIn ? "Signed-in learner · separate cloud grammar progress" : "Guest learner · grammar progress saved on this browser"}</p>
  ${saved.length ? `<section class="panel"><h2>Continue where you stopped</h2>${saved.map((s) => `<p>${esc(s.mode)} · question ${s.position + 1} of ${s.questions.length}</p><div class="actions"><button data-action="resume" data-id="${esc(s.id)}">Resume saved session</button><button data-action="abandon" data-id="${esc(s.id)}">End this session</button></div>`).join("")}</section>` : ""}
  ${allDue.length > 0 ? `<section class="panel"><h2>Ready for review</h2><p>${allDue.length} pattern${allDue.length === 1 ? " is" : "s are"} due across your enrolled packs.</p><div class="actions"><button class="primary" data-action="review-all">Review all ${allDue.length} due pattern${allDue.length === 1 ? "" : "s"} · ${allDue.length * 2} questions</button></div></section>` : ""}
  ${packSections}
  <p class="muted">Free practice never enrolls you or changes review dates. Vocabulary help is always available. A completed session means “practised,” not “mastered.”</p>
  <details><summary>Grammar backup and sync</summary><p>Grammar review progress has its own backup. Keep using the main app’s backup for kanji and vocabulary. Import merges attempts without deleting current history.</p><div class="actions"><button data-action="export">Export grammar backup</button><button data-action="retry">Sync pending grammar progress</button></div><label>Import this learner’s grammar backup <input type="file" id="import" accept="application/json,.json"></label></details>`;
  } else if (session.finishedAt) {
    const records = grammarState(doc),
      events = completionEvents(session);
    root.innerHTML =
      top() +
      `<h1>Practice recorded.</h1>${alerts}<section class="panel">${events
        .map((e) => {
          const r = records[e.patternId],
            p = findPattern(e.patternId),
            applied = r.applied.includes(e.id);
          return `<div class="pattern"><h2 lang="ja">${esc(p.pattern)}</h2><p>${e.answers.filter((a) => a.correct).length}/2 on the first try${e.answers.some((a) => a.followUpCorrect !== null) ? ` · ${e.answers.filter((a) => a.followUpCorrect === true).length}/${e.answers.filter((a) => a.followUpCorrect !== null).length} follow-ups understood` : ""}</p><p>${e.mode === "practice" ? "Free practice · review dates unchanged" : applied ? `Next review ${date(r.nextReviewAt)}` : "Attempt recorded · another completion already updated this review cycle"}</p></div>`;
        })
        .join(
          "",
        )}</section><p>Your core review schedules are unchanged.</p><button class="primary" data-action="home">Back to grammar reviews</button>`;
  } else {
    const q = activeQuestion(session),
      primary = session.questions[session.position],
      p = findPattern(primary.patternId),
      answer = (session.followup ? session.followAnswers : session.answers)[
        q.id
      ],
      choice = q.choices.find((c) => c.id === answer?.choiceId);
    const notes = `<h2 lang="ja">${esc(p.pattern)}</h2><p>${esc(p.summary)}</p>${p.examples.map((e) => `<p><span lang="ja">${esc(e.japanese)}</span><br>${esc(e.english)}</p>`).join("")}`;
    root.innerHTML =
      top() +
      `<div class="actions"><button data-action="pause">Save & return</button>${q.reading ? `<button data-action="toggle-reading" aria-pressed="${showReading}">${showReading ? "Hide reading" : "Show reading"}</button>` : ""}</div><p class="eyebrow">${session.mode === "practice" ? "Free practice" : session.mode === "enroll" ? "Start review schedule" : "Grammar review"} · Question ${session.position + 1} of ${session.questions.length}${session.followup ? " · Follow-up" : ""}</p>${alerts}
  <section class="panel">${session.mode === "review" && !answer ? "" : `<details ${session.mode === "enroll" ? "open" : ""}><summary>Pattern explanation</summary>${notes}</details>`}<p class="muted">${session.fresh?.[q.id] ? "New in your review history" : "Review sentence"}${session.followup ? " · Same grammar, different sentence" : ""}</p><h1 style="font-size:1.4rem">${esc(q.prompt)}</h1><p class="sentence" lang="ja">${renderWords(q.words)}</p>${showReading && q.reading ? `<p class="reading" lang="ja">${esc(q.reading)}</p>` : ""}
  <div class="help" role="status">${help !== null && q.words[help] ? `<strong lang="ja">${esc(q.words[help].text)}</strong> · <span lang="ja">${esc(q.words[help].kana)}</span><br>${esc(q.words[help].romaji)} · ${esc(q.words[help].meaning)} <button data-action="close-help" aria-label="Close word help">×</button>` : "Tap a word for its reading and meaning. Vocabulary help does not lower your score."}</div>
  ${q.targetMeaning ? `<p>${esc(q.targetMeaning)}</p>` : ""}<div class="choices">${q.choices.map((c) => `<button class="choice ${answer?.choiceId === c.id ? (answer.correct ? "correct" : "incorrect") : ""}" data-answer="${esc(c.id)}" ${answer ? "disabled" : ""}><strong>${esc(c.id)}</strong><span>${esc(c.text)}</span></button>`).join("")}</div>
  ${answer ? `<div class="feedback ${answer.correct ? "correct" : "incorrect"}" role="status"><strong>${answer.correct ? "Correct" : "Not quite"}</strong><p>${esc(choice.explanation)}</p></div>${session.followup && !answer.correct ? `<div class="panel"><h2>Worked example</h2><p lang="ja">${esc(q.workedExample.japanese)}</p>${showReading && q.workedExample.reading ? `<p class="reading" lang="ja">${esc(q.workedExample.reading)}</p>` : ""}<p>${esc(q.workedExample.english)}</p><p>${esc(q.workedExample.breakdown)}</p></div>` : ""}<div class="actions"><button class="primary" data-action="next">${!session.followup && !answer.correct ? "Try a different sentence" : session.position === session.questions.length - 1 ? "Finish practice" : "Next question"}</button></div>` : ""}</section><p class="muted">First attempts determine the schedule, including misses saved before pausing or ending this review cycle. Follow-ups help you learn; they do not erase the first result.</p>`;
  }
  bind();
  root.querySelectorAll("button").forEach((b) => {
    if (working) b.disabled = true;
  });
}
async function guarded(fn) {
  if (working) return;
  working = true;
  error = "";
  try {
    checkOwner();
    await fn();
  } catch (e) {
    error = e.message;
  } finally {
    working = false;
    render();
  }
}
function rememberExposure(s) {
  const q = activeQuestion(s),
    history = grammarState(doc)[s.questions[s.position].patternId];
  s = { ...s, fresh: { ...s.fresh } };
  if (s.fresh[q.id] === undefined)
    s.fresh[q.id] = !history.exposed.includes(q.id);
  return exposeQuestion(s);
}
async function flushExposure() {
  const result = await store.append([
    ...session.exposureEvents,
    ...(session.answerEvents || []),
  ]);
  doc = result.document;
  notice = result.pending
    ? "Saved on this device; cloud sync is pending. Keep this browser data until sync succeeds."
    : "";
}
async function saveSession(next, { skipFlush = false, preserveReading = false } = {}) {
  await navigator.locks.request(`grammar-draft:${owner}:${next.id}`, () =>
    drafts.save(next),
  );
  session = next;
  help = null;
  if (!preserveReading) showReading = false;
  if (!skipFlush) await flushExposure();
}
async function finish() {
  const result = await store.append([
    ...session.exposureEvents,
    ...(session.answerEvents || []),
    ...completionEvents(session),
  ]);
  doc = result.document;
  notice = result.pending
    ? "Completion saved on this device; cloud sync is pending. The displayed schedule is provisional until synced."
    : "";
  // Outbox retains completion even if network failed. Draft remains until confirmed.
  if (!result.pending)
    await navigator.locks.request(`grammar-draft:${owner}:${session.id}`, () =>
      drafts.remove(session.id, session.draftRevision),
    );
}
async function boot() {
  if (!packs.length) {
    const loaded = await Promise.all(
      SCHEDULED_PACKS.map(async (meta) => {
        const response = await fetch(meta.path, { cache: "no-store" });
        if (!response.ok)
          throw Error(`The sentence bank for ${meta.title} could not be loaded.`);
        return validateContextPack(await response.json());
      }),
    );
    packs = loaded;
  }
  doc = await store.load();
  checkOwner();
  ready = true;
  if (store.pending().length) {
    const result = await store.retry();
    doc = result.document;
    notice = result.pending
      ? "Some grammar progress is saved on this device and waiting to sync."
      : "";
  }
}
function bind() {
  root.querySelectorAll("[data-action]").forEach((b) =>
    b.addEventListener("click", () =>
      guarded(async () => {
        const action = b.dataset.action;
        if (["enroll", "review", "practice"].includes(action)) {
          const targetPack = findPack(b.dataset.pack) || packs[0];
          doc = await store.load();
          await saveSession(
            rememberExposure(
              createGrammarSession(
                targetPack,
                doc,
                action,
                owner,
                Date.now(),
                globalThis.crypto.randomUUID(),
                { profileProgress: readOnlyCoreProgress() },
              ),
            ),
          );
        } else if (action === "review-all") {
          doc = await store.load();
          await saveSession(
            rememberExposure(
              createGrammarSession(
                packs,
                doc,
                "review",
                owner,
                Date.now(),
                globalThis.crypto.randomUUID(),
                { profileProgress: readOnlyCoreProgress() },
              ),
            ),
          );
        } else if (action === "resume") {
          const s = drafts.list().find((s) => s.id === b.dataset.id);
          if (!s) throw Error("Saved session not found.");
          session = s;
          if (s.finishedAt) await finish();
          else await saveSession(rememberExposure(s));
        } else if (action === "abandon") {
          const s = drafts.list().find((s) => s.id === b.dataset.id);
          if (!s) return;
          if (s.finishedAt) {
            session = s;
            await finish();
          } else {
            const r = await store.append([
              ...s.exposureEvents,
              ...(s.answerEvents || []),
            ]);
            doc = r.document;
            await navigator.locks.request(
              `grammar-draft:${owner}:${s.id}`,
              () => drafts.remove(s.id, s.draftRevision),
            );
            notice = r.pending
              ? "Session ended. Sentence history is saved on this device, pending sync."
              : "Session ended. Sentence and first-answer history kept; schedules unchanged.";
          }
        } else if (action === "next") {
          const next = advanceGrammar(session);
          if (next.finishedAt) {
            await saveSession(next, { skipFlush: true });
            await finish();
          } else {
            await saveSession(rememberExposure(next));
          }
          window.scrollTo(0, 0);
        } else if (action === "toggle-reading") {
          showReading = !showReading;
        } else if (action === "pause") {
          await navigator.locks.request(
            `grammar-draft:${owner}:${session.id}`,
            () => drafts.save(session),
          );
          session = null;
          help = null;
          showReading = false;
          notice =
            "Session saved. Resume it here without losing your first answers.";
        } else if (action === "home") {
          session = null;
          showReading = false;
          doc = await store.load();
        } else if (action === "close-help") help = null;
        else if (action === "reload") await boot();
        else if (action === "retry") {
          const r = await store.retry();
          doc = r.document;
          notice = r.pending
            ? `Still pending: ${r.error}`
            : "Grammar progress synced.";
        } else if (action === "export") {
          const url = URL.createObjectURL(
            new Blob([store.backup(doc)], { type: "application/json" }),
          );
          const a = document.createElement("a");
          a.href = url;
          a.download = "komorebi-grammar-backup.json";
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
      }),
    ),
  );
  root.querySelectorAll("[data-answer]").forEach((b) =>
    b.addEventListener("click", () =>
      guarded(async () => {
        await saveSession(answerGrammar(session, b.dataset.answer), {
          preserveReading: true,
        });
      }),
    ),
  );
  root.querySelectorAll("[data-word]").forEach((b) =>
    b.addEventListener("click", () => {
      if (!current()) {
        render();
        return;
      }
      help = help === Number(b.dataset.word) ? null : Number(b.dataset.word);
      render();
    }),
  );
  root.querySelector("#import")?.addEventListener("change", (e) =>
    guarded(async () => {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 9000000)
        throw Error("Grammar backup must be smaller than 9 MB.");
      const r = await store.restore(JSON.parse(await f.text()));
      doc = r.document;
      notice = r.pending
        ? "Import saved locally; cloud sync pending."
        : "Grammar backup merged. Core progress is unchanged.";
    }),
  );
}
window.addEventListener("storage", () => {
  if (!current()) {
    session = null;
    render();
  } else if (!session && !working)
    guarded(async () => {
      doc = await store.load();
    });
});
window.addEventListener("online", () => {
  if (!working)
    guarded(async () => {
      const r = await store.retry();
      doc = r.document;
      notice = r.pending
        ? "Sync is still pending."
        : "Grammar progress synced.";
    });
});
setInterval(() => {
  if (ready && !session && !working) render();
}, 60000);
await guarded(boot);
