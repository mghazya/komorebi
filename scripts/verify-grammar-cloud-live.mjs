/**
 * Live / Staging Supabase verification for the isolated Pack 1 grammar-review pilot.
 *
 * Verifies real Supabase Auth, RLS owner isolation, table privilege revocations,
 * append_grammar_events RPC, concurrent two-device CAS merges, offline outbox retry,
 * account-switch write rejection, and core learner_progress invariance.
 *
 * Usage:
 *   SUPABASE_URL="https://<staging-ref>.supabase.co" \
 *   SUPABASE_ANON_KEY="sb_publishable_..." \
 *   GRAMMAR_TEST_EMAIL_1="disposable1@example.com" \
 *   GRAMMAR_TEST_PASSWORD_1="..." \
 *   GRAMMAR_TEST_EMAIL_2="disposable2@example.com" \
 *   GRAMMAR_TEST_PASSWORD_2="..." \
 *   node scripts/verify-grammar-cloud-live.mjs
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCloudClient } from "../cloud.mjs";
import { createGrammarStore } from "../grammar-store.mjs";
import { grammarState } from "../grammar.mjs";

const ENV_FILE =
  process.env.KOMOREBI_STAGING_ENV ||
  path.join(os.homedir(), ".komorebi-staging.env");
if (fs.existsSync(ENV_FILE)) {
  const preExisting = new Set(Object.keys(process.env));
  for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (v && !preExisting.has(k)) process.env[k] = v;
    }
  }
}

const PROD_URL = "https://mijmxujlmwaymituexqu.supabase.co";
const FORBIDDEN_REAL_EMAILS = new Set([
  "mghazya@gmail.com",
  "danargading@gmail.com",
  "cybersfx12@gmail.com",
]);

const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
const anonKey = (process.env.SUPABASE_ANON_KEY || "").trim();
let email1 = (process.env.GRAMMAR_TEST_EMAIL_1 || "").trim().toLowerCase();
let pass1 = process.env.GRAMMAR_TEST_PASSWORD_1 || "";
let email2 = (process.env.GRAMMAR_TEST_EMAIL_2 || "").trim().toLowerCase();
let pass2 = process.env.GRAMMAR_TEST_PASSWORD_2 || "";

if (!url || !anonKey) {
  console.error(
    `Missing SUPABASE_URL or SUPABASE_ANON_KEY (checked environment and ${ENV_FILE}).`,
  );
  process.exit(2);
}

if (url.toLowerCase() === PROD_URL && process.env.ALLOW_PROD_DISPOSABLE !== "1") {
  throw new Error(
    "Refusing to run against production SUPABASE_URL in staging mode.",
  );
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

const serialLocks = {
  async request(_name, fn) {
    return await fn();
  },
};

const checks = [];
const runTag = `stg-${Date.now().toString(36)}`;
const now = Date.now();

// 1. Anonymous RPC & SELECT denial
{
  const resRpc = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/rpc/append_grammar_events`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ incoming: [], expected_revision: 0 }),
  });
  assert.ok(!resRpc.ok, "Anonymous append_grammar_events RPC must be denied");
  checks.push("anonymous RPC denied");
}

// Set up Device A and Device B for Disposable Account 1, plus Device C for Disposable Account 2
let deviceBOffline = false;
const realFetch = globalThis.fetch.bind(globalThis);
const deviceBFetch = async (...args) => {
  if (deviceBOffline) throw new TypeError("Simulated network outage");
  return realFetch(...args);
};

const storageA = makeMemoryStorage();
const storageB = makeMemoryStorage();
const storageC = makeMemoryStorage();

const cloudA = createCloudClient({ url, anonKey }, { storage: storageA, locks: serialLocks });
const cloudB = createCloudClient(
  { url, anonKey },
  { storage: storageB, locks: serialLocks, fetch: deviceBFetch },
);
const cloudC = createCloudClient({ url, anonKey }, { storage: storageC, locks: serialLocks });

if (!email1 || !pass1 || !email2 || !pass2) {
  // Auto-provision two disposable staging users if open signup without email confirmation is enabled
  email1 = `pilot.disp1.${runTag}@example.com`;
  pass1 = `Disp!${crypto.randomBytes(12).toString("hex")}`;
  email2 = `pilot.disp2.${runTag}@example.com`;
  pass2 = `Disp!${crypto.randomBytes(12).toString("hex")}`;
  const up1 = await cloudA.signUp(email1, pass1);
  const up2 = await cloudC.signUp(email2, pass2);
  if (up1.requiresEmailConfirmation || up2.requiresEmailConfirmation) {
    throw new Error(
      "Staging project has Confirm Email enabled. Disable 'Confirm email' under Authentication -> Providers -> Email on staging, or add two pre-confirmed disposable test accounts to ~/.komorebi-staging.env.",
    );
  }
  await cloudA.signOut();
  await cloudC.signOut();
}

if (
  FORBIDDEN_REAL_EMAILS.has(email1) ||
  FORBIDDEN_REAL_EMAILS.has(email2) ||
  email1 === email2
) {
  throw new Error(
    "Refusing to run: test emails must be two distinct disposable accounts and never real learner accounts.",
  );
}

// Verify core learner_progress schema is also present or optional on staging
let coreSchemaPresent = true;
const sessionA = await cloudA.signIn(email1, pass1);
const sessionB = await cloudB.signIn(email1, pass1);
const sessionC = await cloudC.signIn(email2, pass2);

assert.equal(sessionA.user.id, sessionB.user.id, "Device A and B must share Account 1");
assert.notEqual(sessionA.user.id, sessionC.user.id, "Account 1 and Account 2 must be distinct");

let coreBefore1 = null;
let coreBefore2 = null;
try {
  coreBefore1 = await cloudA.loadProfile();
  coreBefore2 = await cloudC.loadProfile();
} catch {
  coreSchemaPresent = false;
}

// 2. Direct table INSERT/UPDATE/DELETE privilege denial for authenticated role
{
  const directWrite = await realFetch(`${url.replace(/\/+$/, "")}/rest/v1/grammar_review_state`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${sessionA.access_token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      user_id: sessionA.user.id,
      document: { schemaVersion: 1, events: [] },
      revision: 999,
    }),
  });
  assert.ok(!directWrite.ok, "Authenticated role must not have direct INSERT on grammar_review_state");
  checks.push("direct table overwrite denied by grants");
}

// 3. Create isolated grammar stores on Device A and Device B
let activeOwnerA = `account:${sessionA.user.id}`;
const storeA = createGrammarStore({
  owner: `account:${sessionA.user.id}`,
  cloud: cloudA,
  storage: storageA,
  locks: serialLocks,
  isCurrent: () => activeOwnerA === `account:${sessionA.user.id}`,
});
const storeB = createGrammarStore({
  owner: `account:${sessionB.user.id}`,
  cloud: cloudB,
  storage: storageB,
  locks: serialLocks,
  isCurrent: () => true,
});
const storeC = createGrammarStore({
  owner: `account:${sessionC.user.id}`,
  cloud: cloudC,
  storage: storageC,
  locks: serialLocks,
  isCurrent: () => true,
});

const initialDocA = await storeA.load();
const initialDocB = await storeB.load();
assert.equal(initialDocA.events.length, initialDocB.events.length);
const initialStateA = grammarState(initialDocA);

// 4. Device A appends exposure + answer + attempt (either enroll if step==0 or practice/review)
const targetPattern = "grammar:wa-desu";
const patState = initialStateA[targetPattern];
const modeA = patState.step === 0 ? "enroll" : "practice";
const evExposureA = {
  id: `${runTag}:devA:seen:q1`,
  type: "exposure",
  patternId: targetPattern,
  questionId: "question:wa-desu-1",
  role: "primary",
  at: now - 5000,
};
const evAttemptA = {
  id: `${runTag}:devA:attempt`,
  type: "attempt",
  patternId: targetPattern,
  mode: modeA,
  version: patState.version,
  targetDueAt: patState.nextReviewAt,
  at: now - 4000,
  answers: [
    { questionId: "question:wa-desu-1", correct: true, followUpCorrect: null },
    { questionId: "question:wa-desu-2", correct: true, followUpCorrect: null },
  ],
};

const resA = await storeA.append([evExposureA, evAttemptA]);
assert.equal(resA.pending, false, `Device A sync failed: ${resA.error || ""}`);
assert.ok(resA.document.events.some((e) => e.id === evAttemptA.id));
checks.push("Device A append_grammar_events synced");

// Idempotent duplicate replay on live RPC
const revBeforeDup = (await cloudA.loadGrammar()).revision;
const dupRes = await cloudA.appendGrammar([evExposureA, evAttemptA], revBeforeDup);
assert.equal(dupRes.revision, revBeforeDup, "Duplicate event batch must not increment revision");
checks.push("duplicate replay is a server no-op");

// 5. Concurrent Device B offline outbox + Device A intervening write -> CAS conflict & union merge
await storeB.load(); // cache latest on Device B
deviceBOffline = true;
const evOfflineB = {
  id: `${runTag}:devB:offline-practice`,
  type: "attempt",
  patternId: "grammar:no-modifier",
  mode: "practice",
  version: initialStateA["grammar:no-modifier"].version,
  targetDueAt: initialStateA["grammar:no-modifier"].nextReviewAt,
  at: now - 3000,
  answers: [
    { questionId: "question:no-modifier-1", correct: true, followUpCorrect: null },
    { questionId: "question:no-modifier-2", correct: false, followUpCorrect: true },
  ],
};
const offlineResB = await storeB.append([evOfflineB]);
assert.equal(offlineResB.pending, true, "Offline Device B must queue in durable outbox");
assert.equal(storeB.pending().length, 1, "Outbox must retain pending offline event");

// Simulate offline reload on Device B
const offlineReloadedB = await storeB.load();
assert.ok(
  offlineReloadedB.events.some((e) => e.id === evOfflineB.id),
  "Offline reload must include cached + outbox events",
);
checks.push("offline outbox survives reload");

// Meanwhile Device A writes a new event while Device B is still offline (bumping remote revision!)
const evInterveningA = {
  id: `${runTag}:devA:intervening`,
  type: "exposure",
  patternId: "grammar:ni-ga-arimasu",
  questionId: "question:ni-ga-arimasu-1",
  role: "primary",
  at: now - 2000,
};
const resInterveningA = await storeA.append([evInterveningA]);
assert.equal(resInterveningA.pending, false);

// Reconnect Device B and retry -> verifies union of both Device A and Device B events
deviceBOffline = false;
const retryResB = await storeB.retry();
assert.equal(retryResB.pending, false, `Offline reconnect sync failed: ${retryResB.error || ""}`);
assert.equal(storeB.pending().length, 0, "Outbox must clear after successful sync");
assert.ok(retryResB.document.events.some((e) => e.id === evInterveningA.id));
assert.ok(retryResB.document.events.some((e) => e.id === evOfflineB.id));
checks.push("two-device concurrent/offline merge preserves both devices");

// Explicit stale expected_revision CAS PT409 check on live RPC
{
  const currentRemote = await cloudA.loadGrammar();
  assert.ok(currentRemote.revision >= 1);
  await assert.rejects(
    () =>
      cloudA.appendGrammar(
        [
          {
            id: `${runTag}:stale-cas-probe`,
            type: "exposure",
            patternId: "grammar:wa-desu",
            questionId: "question:wa-desu-3",
            role: "primary",
            at: now - 1000,
          },
        ],
        currentRemote.revision - 1,
      ),
    (err) => err.code === "CONFLICT",
    "Stale expected_revision must return PT409 CONFLICT",
  );
  checks.push("live PT409 CAS conflict verified");
}

// 6. RLS Owner Isolation between Account 1 and Account 2
{
  const docC = await storeC.load();
  assert.equal(
    docC.events.some((e) => String(e.id).startsWith(runTag)),
    false,
    "Account 2 must never see Account 1's grammar events",
  );
  // Direct query filtering by Account 1's user_id using Account 2's JWT must return empty array
  const crossRead = await realFetch(
    `${url.replace(/\/+$/, "")}/rest/v1/grammar_review_state?user_id=eq.${encodeURIComponent(sessionA.user.id)}&select=document,revision`,
    {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${sessionC.access_token}`,
        Accept: "application/json",
      },
    },
  );
  const crossRows = await crossRead.json();
  assert.deepEqual(crossRows, [], "RLS must prevent Account 2 from reading Account 1 row");
  checks.push("RLS isolates Account 1 and Account 2");
}

// 6b. Packs 2–7 cloud sync accepted; unscheduled Pack 8+ rejected
{
  const p2Res = await storeC.append([
    {
      id: `${runTag}:pack2-exp`,
      type: "exposure",
      patternId: "grammar:ka-question",
      questionId: "question:ka-question-1",
      role: "primary",
      at: now - 600,
    },
    {
      id: `${runTag}:pack5-exp`,
      type: "exposure",
      patternId: "grammar:de-action",
      questionId: "question:de-action-1",
      role: "primary",
      at: now - 580,
    },
  ]);
  assert.equal(p2Res.pending, false, "Packs 2–7 events must sync to Supabase (ensure 20261223_grammar_packs_5_7.sql is applied)");
  assert.equal(
    grammarState(p2Res.document)["grammar:de-action"].exposed.includes("question:de-action-1"),
    true,
  );
  const loadedC = await cloudC.loadGrammar();
  await assert.rejects(
    () =>
      cloudC.appendGrammar(
        [
          {
            id: `${runTag}:pack8-blocked`,
            type: "exposure",
            patternId: "grammar:interrogative-nani",
            questionId: "question:interrogative-nani-1",
            role: "primary",
            at: now - 550,
          },
        ],
        loadedC.revision,
      ),
    (e) => e.status === 400 || /Invalid grammar event/.test(e.message),
  );
  checks.push("Packs 2–7 cloud sync accepted and Pack 8+ rejected");
}

// 7. Account-switch guard rejects writes on stale store instance
{
  activeOwnerA = `account:${sessionC.user.id}`;
  await assert.rejects(
    () =>
      storeA.append([
        {
          id: `${runTag}:after-switch`,
          type: "exposure",
          patternId: "grammar:wa-desu",
          questionId: "question:wa-desu-4",
          role: "primary",
          at: now - 500,
        },
      ]),
    /Account changed/,
  );
  checks.push("account-switch guard rejects stale writes");
}

// 8. Core learner_progress invariance (when learner_progress exists on staging)
if (coreSchemaPresent) {
  const coreAfter1 = await cloudA.loadProfile();
  const coreAfter2 = await cloudC.loadProfile();
  assert.deepEqual(coreAfter1, coreBefore1, "Account 1 core learner_progress must remain untouched");
  assert.deepEqual(coreAfter2, coreBefore2, "Account 2 core learner_progress must remain untouched");
  checks.push("core learner_progress untouched across cloud grammar operations");
} else {
  checks.push("staging has grammar_review_state isolated without learner_progress table");
}

await cloudA.signOut();
await cloudB.signOut();
await cloudC.signOut();

console.log(
  JSON.stringify(
    {
      ok: true,
      supabaseUrl: url,
      runTag,
      checks,
    },
    null,
    2,
  ),
);
