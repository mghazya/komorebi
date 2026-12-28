// Local Postgres/WASM test only; never connects to Supabase.
// npm install --prefix /tmp/komorebi-grammar-sql-test --ignore-scripts @electric-sql/pglite
import fs from "node:fs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import {
  grammarState,
  emptyGrammar,
  createGrammarSession,
  activeQuestion,
  answerGrammar,
  advanceGrammar,
  completionEvents,
} from "../grammar.mjs";
const modulePath =
  process.env.PGLITE_MODULE ||
  "/tmp/komorebi-grammar-sql-test/node_modules/@electric-sql/pglite/dist/index.js";
const { PGlite } = await import(pathToFileURL(modulePath));
const db = await PGlite.create();
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222";
const bank = JSON.parse(
  fs.readFileSync(new URL("../data/grammar-pilot-bank.json", import.meta.url)),
);
const checks = [];
const now = Date.now();
try {
  await db.exec(
    `create schema auth; create role anon; create role authenticated; create table auth.users(id uuid primary key); insert into auth.users values('${a}'),('${b}'); create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid'; grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon; create table public.learner_progress(user_id uuid primary key,profile jsonb); insert into public.learner_progress values('${a}','{"progress":{"kanji:一":{"stage":4,"availableAt":1700000000000}}}');`,
  );
  const sql1 = fs.readFileSync(
    new URL(
      "../supabase/migrations/20261116_grammar_pilot.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const sql2 = fs.readFileSync(
    new URL(
      "../supabase/migrations/20261223_grammar_packs_2_4.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const sql3 = fs.readFileSync(
    new URL(
      "../supabase/migrations/20261223_grammar_packs_5_7.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await db.exec(sql1);
  await db.exec(sql2);
  await db.exec(sql3);
  await db.exec(sql3);
  checks.push("migrations install and rerun");
  await db.exec(
    `set role authenticated; select set_config('request.jwt.claim.sub','${a}',false);`,
  );
  const rpc = async (events, revision) =>
    (
      await db.query(
        "select * from public.append_grammar_events($1::jsonb,$2::bigint)",
        [JSON.stringify(events), revision],
      )
    ).rows[0];
  let s = createGrammarSession(
    bank,
    emptyGrammar(),
    "enroll",
    "account:" + a,
    now,
    "sql-session",
  );
  while (!s.finishedAt) {
    s = answerGrammar(s, activeQuestion(s).correctChoice);
    s = advanceGrammar(s, now);
  }
  const events = completionEvents(s);
  let row = await rpc(events, 0);
  assert.equal(row.revision, 1);
  assert.equal(grammarState(row.document)["grammar:wa-desu"].step, 2);
  checks.push("enrollment stored and reducible");
  row = await rpc(events, 1);
  assert.equal(row.revision, 1);
  checks.push("retry does not append or bump revision");
  await assert.rejects(rpc(events, 0), (e) => e.code === "PT409");
  checks.push("stale expected revision rejects");
  const duplicate = structuredClone(events);
  duplicate[0].answers[0].correct = false;
  duplicate[0].answers[0].followUpCorrect = true;
  await assert.rejects(rpc(duplicate, 1), /reused/);
  checks.push("immutable ID collision rejects");
  await assert.rejects(
    rpc(
      [
        {
          id: "bad",
          type: "attempt",
          patternId: "grammar:wa-desu",
          at: now,
          version: 0,
          targetDueAt: 0,
          mode: "enroll",
          answers: [
            { questionId: "q1", correct: false, followUpCorrect: null },
            { questionId: "q2", correct: true, followUpCorrect: null },
          ],
        },
      ],
      1,
    ),
    /Incomplete/,
  );
  checks.push("incomplete attempts reject");
  const bank2 = JSON.parse(
    fs.readFileSync(
      new URL("../data/grammar-review-bank-2.json", import.meta.url),
    ),
  );
  let s2 = createGrammarSession(
    bank2,
    row.document,
    "enroll",
    "account:" + a,
    now,
    "sql-session-pack2",
  );
  while (!s2.finishedAt) {
    s2 = answerGrammar(s2, activeQuestion(s2).correctChoice);
    s2 = advanceGrammar(s2, now);
  }
  row = await rpc(completionEvents(s2), 1);
  assert.equal(row.revision, 2);
  assert.equal(grammarState(row.document)["grammar:ka-question"].step, 2);
  checks.push("Pack 2–4 patterns accepted and reducible");
  const bank5 = JSON.parse(
    fs.readFileSync(
      new URL("../data/grammar-review-bank-5.json", import.meta.url),
    ),
  );
  let s5 = createGrammarSession(
    bank5,
    row.document,
    "enroll",
    "account:" + a,
    now,
    "sql-session-pack5",
  );
  while (!s5.finishedAt) {
    s5 = answerGrammar(s5, activeQuestion(s5).correctChoice);
    s5 = advanceGrammar(s5, now);
  }
  row = await rpc(completionEvents(s5), 2);
  assert.equal(row.revision, 3);
  assert.equal(grammarState(row.document)["grammar:de-action"].step, 2);
  checks.push("Pack 5–7 patterns accepted and reducible");
  await assert.rejects(
    rpc(
      [
        {
          id: "unscheduled-pack8",
          type: "exposure",
          patternId: "grammar:interrogative-nani",
          questionId: "question:interrogative-nani-1",
          role: "primary",
          at: now,
        },
      ],
      3,
    ),
    /Invalid grammar event/,
  );
  checks.push("unscheduled Pack 8+ patterns rejected");
  await assert.rejects(
    db.query("update public.grammar_review_state set document=$1::jsonb", [
      JSON.stringify(emptyGrammar()),
    ]),
    /permission denied/,
  );
  checks.push("old clients cannot overwrite grammar document");
  await db.exec(`select set_config('request.jwt.claim.sub','${b}',false);`);
  assert.equal(
    (await db.query("select * from public.grammar_review_state")).rows.length,
    0,
  );
  await rpc([], 0);
  assert.equal(
    (await db.query("select * from public.grammar_review_state")).rows.length,
    1,
  );
  checks.push("RLS isolates accounts and RPC derives owner");
  await db.exec(
    `reset role; set role anon; select set_config('request.jwt.claim.sub','',false);`,
  );
  await assert.rejects(rpc([], 0), /permission denied/);
  checks.push("anonymous RPC denied");
  await db.exec("reset role");
  assert.deepEqual(
    (await db.query("select profile from public.learner_progress")).rows[0]
      .profile,
    { progress: { "kanji:一": { stage: 4, availableAt: 1700000000000 } } },
  );
  checks.push("core learner progress untouched");
  console.log(
    JSON.stringify(
      { ok: true, runtime: "PGlite local PostgreSQL", checks },
      null,
      2,
    ),
  );
} finally {
  await db.close();
}
