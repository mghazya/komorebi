import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  readReleaseTag,
  stampReleaseAssets,
  verifyReleaseAssets,
} from '../scripts/release-assets.mjs';

test('stampReleaseAssets rejects empty or malformed release tags', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-assets-tag-'));
  try {
    for (const badTag of ['', '   ', null, undefined, '2026 12 06', 'v1?foo=bar', 'v1/2', 'v1#hash']) {
      assert.throws(
        () => stampReleaseAssets({ rootDir: tmpDir, tag: badTag }),
        /invalid release tag/i,
        `Expected tag ${JSON.stringify(badTag)} to be rejected`,
      );
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readReleaseTag extracts unified tag from entry HTML and rejects missing or mismatched tags', () => {
  const validHtml = `<!doctype html>
<html>
<head>
  <link rel="stylesheet" href="./style.css?v=20261206-release">
</head>
<body>
  <script type="module" src="./app.mjs?v=20261206-release"></script>
</body>
</html>`;
  assert.equal(readReleaseTag({ html: validHtml }), '20261206-release');

  const mismatchedHtml = `<!doctype html>
<html>
<head>
  <link rel="stylesheet" href="./style.css?v=20261109-old">
</head>
<body>
  <script type="module" src="./app.mjs?v=20261206-new"></script>
</body>
</html>`;
  assert.throws(() => readReleaseTag({ html: mismatchedHtml }), /mismatch/i);
});

function createTempWorkspace(files) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-assets-ws-'));
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(tmpDir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf8');
  }
  return tmpDir;
}

const BASE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';">
  <link rel="stylesheet" href="./style.css?v=old-tag">
</head>
<body>
  <script type="module" src="./app.mjs?v=old-tag"></script>
</body>
</html>
`;

test('discovering browser module graph walks static relative .mjs and .js imports from app.mjs and excludes non-browser files', () => {
  const tmpDir = createTempWorkspace({
    'index.html': BASE_HTML,
    'style.css': 'body {}',
    'app.mjs': `import { x } from './engine.mjs';\nimport { CFG } from './config.js';\nconsole.log(x, CFG);\n`,
    'engine.mjs': `import { R } from './kanji-readings.mjs';\nexport const x = R;\n`,
    'kanji-readings.mjs': `export const R = 1;\n`,
    'config.js': `export const CFG = {};\n`,
    'server.mjs': `import http from 'node:http';\n`,
    'sw.js': `self.addEventListener('push', () => {});\n`,
    'unused.mjs': `export const unused = true;\n`,
    'tests/sample.test.mjs': `import '../app.mjs';\n`,
    'scripts/helper.mjs': `console.log('helper');\n`,
  });
  try {
    const result = stampReleaseAssets({ rootDir: tmpDir, tag: '20261206-v1' });
    assert.deepEqual(result.modules, [
      './app.mjs',
      './config.js',
      './engine.mjs',
      './kanji-readings.mjs',
    ]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('stampReleaseAssets stamps style.css, app.mjs, sorted importmap in head, and exact CSP sha256 hash idempotently', () => {
  const tmpDir = createTempWorkspace({
    'index.html': BASE_HTML,
    'style.css': 'body {}',
    'app.mjs': `import { x } from './engine.mjs';\nimport { CFG } from './config.js';\nconsole.log(x, CFG);\n`,
    'engine.mjs': `export const x = 1;\n`,
    'config.js': `export const CFG = {};\n`,
  });
  try {
    const first = stampReleaseAssets({ rootDir: tmpDir, tag: '20261206-v1' });
    assert.equal(first.ok, true);
    assert.equal(first.tag, '20261206-v1');

    // Re-stamp same tag, then new tag — must remain idempotent with no duplicate importmaps or sha256 tokens
    stampReleaseAssets({ rootDir: tmpDir, tag: '20261206-v1' });
    stampReleaseAssets({ rootDir: tmpDir, tag: '20261207-v2' });

    const html = fs.readFileSync(path.join(tmpDir, 'index.html'), 'utf8');
    assert.equal(readReleaseTag({ html }), '20261207-v2');
    assert.match(html, /href="\.\/style\.css\?v=20261207-v2"/);
    assert.match(html, /src="\.\/app\.mjs\?v=20261207-v2"/);

    const importMapMatches = [...html.matchAll(/<script\s+type="importmap">([\s\S]*?)<\/script>/g)];
    assert.equal(importMapMatches.length, 1, 'Expected exactly one <script type="importmap"> block');

    const headEnd = html.indexOf('</head>');
    const importMapPos = html.indexOf('<script type="importmap">');
    const appScriptPos = html.indexOf('<script type="module"');
    assert.ok(importMapPos !== -1 && importMapPos < headEnd, 'Import map must be inside <head>');
    assert.ok(importMapPos < appScriptPos, 'Import map must appear before module script');

    const innerText = importMapMatches[0][1];
    const parsedMap = JSON.parse(innerText);
    assert.deepEqual(Object.keys(parsedMap.imports), ['./app.mjs', './config.js', './engine.mjs']);
    assert.deepEqual(parsedMap.imports, {
      './app.mjs': './app.mjs?v=20261207-v2',
      './config.js': './config.js?v=20261207-v2',
      './engine.mjs': './engine.mjs?v=20261207-v2',
    });

    const expectedHash = `'sha256-${crypto.createHash('sha256').update(innerText, 'utf8').digest('base64')}'`;
    const cspMatch = html.match(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*content="([^"]*)"/i);
    assert.ok(cspMatch, 'CSP meta tag must exist');
    const scriptSrc = cspMatch[1].split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src'));
    assert.ok(scriptSrc, 'script-src directive must exist');
    assert.ok(scriptSrc.includes("'self'"), "script-src must retain 'self'");
    assert.ok(!scriptSrc.includes("'unsafe-inline'"), "script-src must never include 'unsafe-inline'");
    const shaTokens = scriptSrc.match(/'sha256-[^']+'/g) || [];
    assert.deepEqual(shaTokens, [expectedHash]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('verifyReleaseAssets passes on a freshly stamped workspace and rejects structural violations', () => {
  const baseFiles = {
    'index.html': BASE_HTML,
    'style.css': 'body {}',
    'app.mjs': `import { x } from './engine.mjs';\nimport { CFG } from './config.js';\nconsole.log(x, CFG);\n`,
    'engine.mjs': `export const x = 1;\n`,
    'config.js': `export const CFG = {};\n`,
  };

  // 1. Freshly stamped workspace passes
  const validDir = createTempWorkspace(baseFiles);
  try {
    stampReleaseAssets({ rootDir: validDir, tag: '20261206-v1' });
    const report = verifyReleaseAssets({ rootDir: validDir });
    assert.equal(report.ok, true);
    assert.equal(report.tag, '20261206-v1');
    assert.deepEqual(report.modules, ['./app.mjs', './config.js', './engine.mjs']);
    assert.deepEqual(report.errors, []);
  } finally {
    fs.rmSync(validDir, { recursive: true, force: true });
  }

  // 2. Leftover ?v= in any browser module fails
  const leakyDir = createTempWorkspace(baseFiles);
  try {
    stampReleaseAssets({ rootDir: leakyDir, tag: '20261206-v1' });
    fs.writeFileSync(
      path.join(leakyDir, 'app.mjs'),
      `import { x } from './engine.mjs?v=20261206-v1';\nimport { CFG } from './config.js';\nconsole.log(x, CFG);\n`,
      'utf8',
    );
    assert.throws(() => verifyReleaseAssets({ rootDir: leakyDir }), /\?v=/);
  } finally {
    fs.rmSync(leakyDir, { recursive: true, force: true });
  }

  // 3. Unmapped imported browser module fails
  const unmappedDir = createTempWorkspace(baseFiles);
  try {
    stampReleaseAssets({ rootDir: unmappedDir, tag: '20261206-v1' });
    fs.writeFileSync(path.join(unmappedDir, 'extra.mjs'), 'export const extra = 1;\n', 'utf8');
    fs.writeFileSync(
      path.join(unmappedDir, 'engine.mjs'),
      `import { extra } from './extra.mjs';\nexport const x = extra;\n`,
      'utf8',
    );
    assert.throws(() => verifyReleaseAssets({ rootDir: unmappedDir }), /extra\.mjs/);
  } finally {
    fs.rmSync(unmappedDir, { recursive: true, force: true });
  }

  // 4. Mismatched tag between style.css, app.mjs, and importmap fails
  const mismatchDir = createTempWorkspace(baseFiles);
  try {
    stampReleaseAssets({ rootDir: mismatchDir, tag: '20261206-v1' });
    const htmlPath = path.join(mismatchDir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8').replace('./style.css?v=20261206-v1', './style.css?v=20261109-old');
    fs.writeFileSync(htmlPath, html, 'utf8');
    assert.throws(() => verifyReleaseAssets({ rootDir: mismatchDir }), /mismatch/i);
  } finally {
    fs.rmSync(mismatchDir, { recursive: true, force: true });
  }

  // 5. Tampered importmap or stale CSP hash fails
  const tamperedDir = createTempWorkspace(baseFiles);
  try {
    stampReleaseAssets({ rootDir: tamperedDir, tag: '20261206-v1' });
    const htmlPath = path.join(tamperedDir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8').replace('"./engine.mjs?v=20261206-v1"', '"./engine.mjs?v=20261206-v1" ');
    fs.writeFileSync(htmlPath, html, 'utf8');
    assert.throws(() => verifyReleaseAssets({ rootDir: tamperedDir }), /sha256|hash/i);
  } finally {
    fs.rmSync(tamperedDir, { recursive: true, force: true });
  }

  // 6. unsafe-inline in script-src fails
  const unsafeDir = createTempWorkspace(baseFiles);
  try {
    stampReleaseAssets({ rootDir: unsafeDir, tag: '20261206-v1' });
    const htmlPath = path.join(unsafeDir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8').replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
    fs.writeFileSync(htmlPath, html, 'utf8');
    assert.throws(() => verifyReleaseAssets({ rootDir: unsafeDir }), /unsafe-inline/i);
  } finally {
    fs.rmSync(unsafeDir, { recursive: true, force: true });
  }
});

test('CLI supports stamp and verify subcommands against --root', () => {
  const tmpDir = createTempWorkspace({
    'index.html': BASE_HTML,
    'style.css': 'body {}',
    'app.mjs': `import { x } from './engine.mjs';\nconsole.log(x);\n`,
    'engine.mjs': `export const x = 1;\n`,
  });
  try {
    const stampOut = execFileSync(
      process.execPath,
      ['scripts/release-assets.mjs', 'stamp', '20261206-cli', '--root', tmpDir],
      { encoding: 'utf8' },
    );
    const stampJson = JSON.parse(stampOut);
    assert.equal(stampJson.ok, true);
    assert.equal(stampJson.tag, '20261206-cli');

    const verifyOut = execFileSync(
      process.execPath,
      ['scripts/release-assets.mjs', 'verify', '--root', tmpDir],
      { encoding: 'utf8' },
    );
    const verifyJson = JSON.parse(verifyOut);
    assert.equal(verifyJson.ok, true);
    assert.equal(verifyJson.tag, '20261206-cli');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
