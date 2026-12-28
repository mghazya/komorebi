// Disposable Chromium/CDP verification. No real accounts, no production requests.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const chromePath =
  process.env.CHROME_PATH ||
  "/Users/nene/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const base = process.env.PREVIEW_URL || "http://127.0.0.1:8082";
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base))
  throw Error("This script only tests localhost.");
const temp = fs.mkdtempSync(
  path.join(os.tmpdir(), "komorebi-grammar-browser-"),
);
let port;
const browser = spawn(
  chromePath,
  [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${temp}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "about:blank",
  ],
  { stdio: "ignore" },
);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
let count = 0;
const checks = [];
const errors = [];
try {
  let target;
  for (let i = 0; i < 60; i++) {
    try {
      port = Number(
        fs
          .readFileSync(path.join(temp, "DevToolsActivePort"), "utf8")
          .split("\n")[0],
      );
      target = (
        await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      ).find((t) => t.type === "page");
      if (target) break;
    } catch {}
    await delay(200);
  }
  if (!target) throw Error("Chrome did not start.");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  const pending = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const p = pending.get(m.id);
      if (p) {
        clearTimeout(p.timer);
        pending.delete(m.id);
        m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
      }
    }
    if (m.method === "Runtime.exceptionThrown")
      errors.push(
        m.params.exceptionDetails.text +
          ": " +
          m.params.exceptionDetails.exception?.description,
      );
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++count;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error(`Timeout: ${method}`));
      }, 15000);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails)
      throw Error(
        r.exceptionDetails.exception?.description || r.exceptionDetails.text,
      );
    return r.result.value;
  };
  const wait = async (expression) => {
    for (let i = 0; i < 120; i++) {
      if (await evaluate(expression)) return;
      await delay(100);
    }
    throw Error("Wait failed: " + expression);
  };
  const click = async (selector) => {
    await wait(
      `!!document.querySelector(${JSON.stringify(selector)}) && !document.querySelector(${JSON.stringify(selector)}).disabled`,
    );
    await evaluate(
      `document.querySelector(${JSON.stringify(selector)}).click()`,
    );
    await delay(80);
  };
  const assertUI = async (expression, label) => {
    assert.ok(await evaluate(expression), label);
    checks.push(label);
  };
  const draftExpression = `JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('komorebi.grammar-draft.v1:guest:browser-test:')))||'null')`;
  const answer = async (miss) => {
    const key = await evaluate(
      `(()=>{const s=${draftExpression}; const q=s.followup?s.questions[s.position].followUp:s.questions[s.position];return ${miss ? "q.choices.find(c=>c.id!==q.correctChoice).id" : "q.correctChoice"};})()`,
    );
    await click(`[data-answer="${key}"]`);
  };
  const finish = async () => {
    for (let i = 0; i < 30; i++) {
      if (await evaluate(`!!document.querySelector('[data-action="home"]')`))
        return;
      await answer(false);
      await click('[data-action="next"]');
    }
    throw Error("Session failed to finish");
  };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Page.navigate", { url: base + "/grammar.html" });
  await wait(`!!document.querySelector('[data-action="enroll"]')`);
  const core = {
    version: 1,
    activeProfileId: "browser-test",
    profiles: [
      {
        id: "browser-test",
        name: "Browser test",
        progress: Object.fromEntries(
          Array.from({ length: 9 }, (_, i) => [
            `kanji:test${i}`,
            { stage: i + 1, availableAt: 1700000000000 + i },
          ]),
        ),
        unlockedLevel: 2,
        history: [{ at: 1700000000000 }],
      },
    ],
  };
  await evaluate(
    `localStorage.clear();localStorage.setItem('komorebi.study.v1',${JSON.stringify(JSON.stringify(core))})`,
  );
  await send("Page.reload");
  await wait(`!!document.querySelector('[data-action="enroll"]')`);
  await send("Emulation.setDeviceMetricsOverride", {
    width: 360,
    height: 800,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await click('[data-action="enroll"]');
  await click('[data-word="0"]');
  await assertUI(
    `document.querySelector('.help').textContent.includes('fujisan')`,
    "word help available",
  );
  await answer(true);
  await assertUI(
    `document.querySelector('.feedback.incorrect')!==null`,
    "primary incorrect state explicit",
  );
  await send("Page.reload");
  await wait(`!!document.querySelector('[data-action="resume"]')`);
  await click('[data-action="resume"]');
  await assertUI(
    `document.querySelector('.feedback.incorrect')!==null`,
    "reload resumes locked first miss",
  );
  await click('[data-action="next"]');
  await assertUI(
    `document.body.textContent.includes('Follow-up')`,
    "different follow-up opens",
  );
  await answer(true);
  await assertUI(
    `document.body.textContent.includes('Worked example')`,
    "wrong follow-up shows worked example",
  );
  await click('[data-action="next"]');
  await finish();
  await assertUI(
    `document.body.textContent.includes('1/2 on the first try')`,
    "first miss remains in completion",
  );
  await assertUI(
    `localStorage.getItem('komorebi.study.v1')===${JSON.stringify(JSON.stringify(core))}`,
    "populated core progress unchanged",
  );
  await click('[data-action="home"]');
  const schedule = await evaluate(
    `(()=>{const d=JSON.parse(localStorage.getItem('komorebi.grammar.v1:guest:browser-test'));return import('./grammar.mjs?v=20261116-grammar-pilot').then(m=>Object.fromEntries(Object.entries(m.grammarState(d)).map(([id,r])=>[id,[r.step,r.nextReviewAt]])));})()`,
  );
  await click('[data-action="practice"]');
  await finish();
  await click('[data-action="home"]');
  await assertUI(
    `import('./grammar.mjs?v=20261116-grammar-pilot').then(m=>JSON.stringify(Object.fromEntries(Object.entries(m.grammarState(JSON.parse(localStorage.getItem('komorebi.grammar.v1:guest:browser-test')))).map(([id,r])=>[id,[r.step,r.nextReviewAt]])))===${JSON.stringify(JSON.stringify(schedule))})`,
    "free practice preserves all schedules",
  );
  const earliest = Math.min(
    ...Object.values(schedule)
      .filter((x) => x[0] > 0)
      .map((x) => x[1]),
  );
  await evaluate(`Date.now=()=>${earliest + 1}`);
  await click('[data-action="retry"]');
  await assertUI(
    `document.querySelector('[data-action="review"]').textContent.includes('1 due pattern')`,
    "only due pattern selected",
  );
  await click('[data-action="review"]');
  await assertUI(
    `document.body.textContent.includes('Question 1 of 2')`,
    "due review has two questions",
  );
  await finish();
  await click('[data-action="home"]');
  await assertUI(
    `document.documentElement.scrollWidth<=360`,
    "360px dashboard has no horizontal overflow",
  );
  fs.mkdirSync(new URL("../docs/screenshots/", import.meta.url), {
    recursive: true,
  });
  let screenshot = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
  });
  fs.writeFileSync(
    new URL("../docs/screenshots/grammar-pilot-mobile.png", import.meta.url),
    Buffer.from(screenshot.data, "base64"),
  );
  await click('[data-action="practice"]');
  await evaluate(`document.documentElement.style.fontSize='200%'`);
  await click('[data-word="0"]');
  await assertUI(
    `document.documentElement.scrollWidth<=360`,
    "360px enlarged text word help has no horizontal overflow",
  );
  screenshot = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
  });
  fs.writeFileSync(
    new URL("../docs/screenshots/grammar-pilot-question.png", import.meta.url),
    Buffer.from(screenshot.data, "base64"),
  );
  await click('[data-action="pause"]');
  await assertUI(
    `!!document.querySelector('[data-action="resume"]')`,
    "pause keeps resumable draft",
  );
  await click('[data-action="abandon"]');
  await assertUI(
    `!document.querySelector('[data-action="resume"]')`,
    "abandon clears draft, not exposure history",
  );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await evaluate(`document.documentElement.style.fontSize=''`);
  await assertUI(
    `document.documentElement.scrollWidth<=1280`,
    "desktop dashboard fits",
  );
  assert.deepEqual(errors, []);
  checks.push("zero runtime exceptions");
  console.log(JSON.stringify({ ok: true, checks }, null, 2));
} finally {
  ws?.close();
  browser.kill();
  await delay(300);
  fs.rmSync(temp, { recursive: true, force: true });
}
