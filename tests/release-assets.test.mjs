import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isPublished,
  publish,
  readReleaseTag,
  stampReleaseAssets,
  verifyReleaseAssets,
} from '../scripts/release-assets.mjs';
import {
  assertLiveAssetTags,
  resolveVerificationConfig,
} from '../scripts/verify-live-production.mjs';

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

function withStampedWorkspace(files, tag, fn) {
  const tmpDir = createTempWorkspace(files);
  try {
    stampReleaseAssets({ rootDir: tmpDir, tag });
    return fn(tmpDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('verifyReleaseAssets passes on a freshly stamped workspace and rejects structural violations', () => {
  const baseFiles = {
    'index.html': BASE_HTML,
    'style.css': 'body {}',
    'app.mjs': `import { x } from './engine.mjs';\nimport { CFG } from './config.js';\nconsole.log(x, CFG);\n`,
    'engine.mjs': `export const x = 1;\n`,
    'config.js': `export const CFG = {};\n`,
  };

  // 1. Freshly stamped workspace passes
  withStampedWorkspace(baseFiles, '20261206-v1', (dir) => {
    const report = verifyReleaseAssets({ rootDir: dir });
    assert.equal(report.ok, true);
    assert.equal(report.tag, '20261206-v1');
    assert.deepEqual(report.modules, ['./app.mjs', './config.js', './engine.mjs']);
    assert.deepEqual(report.errors, []);
  });

  // 2. Leftover ?v= in any browser module fails (both static and dynamic/string)
  withStampedWorkspace(baseFiles, '20261206-v1', (dir) => {
    fs.writeFileSync(
      path.join(dir, 'app.mjs'),
      `import { x } from './engine.mjs?v=20261206-v1';\nimport { CFG } from './config.js';\nconsole.log(x, CFG);\n`,
      'utf8',
    );
    assert.throws(() => verifyReleaseAssets({ rootDir: dir }), /\?v=/);
  });

  // 3. Unmapped imported browser module fails
  withStampedWorkspace(baseFiles, '20261206-v1', (dir) => {
    fs.writeFileSync(path.join(dir, 'extra.mjs'), 'export const extra = 1;\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'engine.mjs'),
      `import { extra } from './extra.mjs';\nexport const x = extra;\n`,
      'utf8',
    );
    assert.throws(() => verifyReleaseAssets({ rootDir: dir }), /extra\.mjs/);
  });

  // 4. Mismatched tag between style.css, app.mjs, and importmap fails
  withStampedWorkspace(baseFiles, '20261206-v1', (dir) => {
    const htmlPath = path.join(dir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8').replace('./style.css?v=20261206-v1', './style.css?v=20261109-old');
    fs.writeFileSync(htmlPath, html, 'utf8');
    assert.throws(() => verifyReleaseAssets({ rootDir: dir }), /mismatch/i);
  });

  withStampedWorkspace(baseFiles, '20261206-v1', (dir) => {
    const htmlPath = path.join(dir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8').replace('"./engine.mjs?v=20261206-v1"', '"./engine.mjs?v=20261109-old"');
    fs.writeFileSync(htmlPath, html, 'utf8');
    assert.throws(() => verifyReleaseAssets({ rootDir: dir }), /expected "\.\/engine\.mjs\?v=20261206-v1"/);
  });

  // 5. Tampered importmap or stale CSP hash fails
  withStampedWorkspace(baseFiles, '20261206-v1', (dir) => {
    const htmlPath = path.join(dir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8').replace('"./engine.mjs?v=20261206-v1"', '"./engine.mjs?v=20261206-v1" ');
    fs.writeFileSync(htmlPath, html, 'utf8');
    assert.throws(() => verifyReleaseAssets({ rootDir: dir }), /sha256|hash/i);
  });

  // 6. unsafe-inline in script-src fails
  withStampedWorkspace(baseFiles, '20261206-v1', (dir) => {
    const htmlPath = path.join(dir, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8').replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
    fs.writeFileSync(htmlPath, html, 'utf8');
    assert.throws(() => verifyReleaseAssets({ rootDir: dir }), /unsafe-inline/i);
  });

  // 7. CSP meta tag with content attribute before http-equiv works
  const reorderedCspHtml = BASE_HTML.replace(
    '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\';">',
    '<meta content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\';" http-equiv="Content-Security-Policy">',
  );
  withStampedWorkspace({ ...baseFiles, 'index.html': reorderedCspHtml }, '20261206-v1', (dir) => {
    const report = verifyReleaseAssets({ rootDir: dir });
    assert.equal(report.ok, true);
  });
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

test('CRLF index.html produces LF SHA-256 hash and passes verification on both CRLF and LF copies', () => {
  const crlfHtml = BASE_HTML.replace(/\n/g, '\r\n');
  const lfHash = withStampedWorkspace(
    {
      'index.html': BASE_HTML,
      'style.css': 'body {}',
      'app.mjs': `import { x } from './engine.mjs';\nconsole.log(x);\n`,
      'engine.mjs': `export const x = 1;\n`,
    },
    '20261206-eol',
    (lfDir) => verifyReleaseAssets({ rootDir: lfDir }).hash,
  );

  withStampedWorkspace(
    {
      'index.html': crlfHtml,
      'style.css': 'body {}',
      'app.mjs': `import { x } from './engine.mjs';\nconsole.log(x);\n`,
      'engine.mjs': `export const x = 1;\n`,
    },
    '20261206-eol',
    (crlfDir) => {
      const crlfReport = verifyReleaseAssets({ rootDir: crlfDir });
      assert.equal(crlfReport.ok, true);
      assert.equal(crlfReport.hash, lfHash, 'CRLF working copy must produce the same CSP hash as LF');

      const htmlPath = path.join(crlfDir, 'index.html');
      const lfNormalized = fs.readFileSync(htmlPath, 'utf8').replace(/\r\n/g, '\n');
      fs.writeFileSync(htmlPath, lfNormalized, 'utf8');
      const lfReport = verifyReleaseAssets({ rootDir: crlfDir });
      assert.equal(lfReport.ok, true);
      assert.equal(lfReport.hash, lfHash);
    },
  );
});

test('import extraction ignores non-import string literals and flags ?v= in dynamic imports without false positives', () => {
  withStampedWorkspace(
    {
      'index.html': BASE_HTML,
      'style.css': 'body {}',
      'app.mjs': [
        `import { x } from './engine.mjs';`,
        `export const msg = "from './fake.mjs'";`,
        `export const docsUrl = 'https://example.com/guide?v=2';`,
        `console.log(x, msg, docsUrl);`,
      ].join('\n'),
      'engine.mjs': `export const x = 1;\n`,
    },
    '20261206-imports',
    (dir) => {
      const report = verifyReleaseAssets({ rootDir: dir });
      assert.deepEqual(report.modules, ['./app.mjs', './engine.mjs']);

      // Dynamic import with template literal ?v= must fail
      fs.writeFileSync(
        path.join(dir, 'engine.mjs'),
        'export async function load(t) { return import(`./extra.mjs?v=${t}`); }\n',
        'utf8',
      );
      assert.throws(() => verifyReleaseAssets({ rootDir: dir }), /\?v=/);
    },
  );
});

test('handles inline <script type="module"> in head, case-insensitive CSP keywords, and rejects invalid CLI flags', () => {
  const inlineHeadHtml = `<!doctype html>
<html>
<head>
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'SELF';">
  <link rel="stylesheet" href="./style.css?v=old">
  <script type="text/javascript">/* noop */</script><script type="module" src="./app.mjs?v=old"></script>
</head>
<body></body>
</html>`;

  withStampedWorkspace(
    {
      'index.html': inlineHeadHtml,
      'style.css': 'body {}',
      'app.mjs': `console.log('ok');\n`,
    },
    '20261206-head',
    (dir) => {
      const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
      assert.ok(html.indexOf('<script type="importmap">') < html.indexOf('<script type="module"'));
      assert.equal(verifyReleaseAssets({ rootDir: dir }).ok, true);

      // Case-insensitive 'UNSAFE-INLINE' must fail verification
      fs.writeFileSync(
        path.join(dir, 'index.html'),
        html.replace("'SELF'", "'SELF' 'UNSAFE-INLINE'"),
        'utf8',
      );
      assert.throws(() => verifyReleaseAssets({ rootDir: dir }), /unsafe-inline/i);
    },
  );

  // Unknown CLI flag or missing flag value must exit non-zero
  assert.throws(
    () => execFileSync(process.execPath, ['scripts/release-assets.mjs', 'verify', '--bogus'], { stdio: 'pipe' }),
    /Command failed/,
  );
  assert.throws(
    () => execFileSync(process.execPath, ['scripts/release-assets.mjs', 'verify', '--root'], { stdio: 'pipe' }),
    /Command failed/,
  );
});

test('resolveVerificationConfig reads expected tag from entry HTML and honors CLI/env overrides', () => {
  const baseFiles = {
    'index.html': BASE_HTML,
    'style.css': 'body {}',
    'app.mjs': `import { x } from './engine.mjs';\nconsole.log(x);\n`,
    'engine.mjs': `export const x = 1;\n`,
  };
  withStampedWorkspace(baseFiles, '20261206-live-check', (dir) => {
    const defaults = resolveVerificationConfig({ rootDir: dir, argv: [], env: {} });
    assert.equal(defaults.expectedTag, '20261206-live-check');
    assert.equal(defaults.expectedQuery, '?v=20261206-live-check');
    assert.match(defaults.liveUrl, /^https:\/\//);
    assert.ok(defaults.chromePath.length > 0);

    const fromEnv = resolveVerificationConfig({
      rootDir: dir,
      argv: [],
      env: {
        KOMOREBI_LIVE_URL: 'http://127.0.0.1:8080/',
        KOMOREBI_CHROME_PATH: '/custom/env/chrome',
      },
    });
    assert.equal(fromEnv.liveUrl, 'http://127.0.0.1:8080/');
    assert.equal(fromEnv.chromePath, '/custom/env/chrome');

    const fromCli = resolveVerificationConfig({
      rootDir: dir,
      argv: ['--url', 'https://preview.example.com/', '--chrome', '/custom/cli/chrome'],
      env: {
        KOMOREBI_LIVE_URL: 'http://127.0.0.1:8080/',
        KOMOREBI_CHROME_PATH: '/custom/env/chrome',
      },
    });
    assert.equal(fromCli.liveUrl, 'https://preview.example.com/');
    assert.equal(fromCli.chromePath, '/custom/cli/chrome');

    const withTagOverride = resolveVerificationConfig({
      rootDir: dir,
      argv: ['--tag', '20261206-override', '--browser', '/custom/browser'],
      env: {},
    });
    assert.equal(withTagOverride.expectedTag, '20261206-override');
    assert.equal(withTagOverride.expectedQuery, '?v=20261206-override');
    assert.equal(withTagOverride.chromePath, '/custom/browser');

    for (const badArgv of [['--url'], ['--chrome'], ['--browser'], ['--tag'], ['--unknown'], ['positional']]) {
      assert.throws(() => resolveVerificationConfig({ rootDir: dir, argv: badArgv, env: {} }));
    }
  });
});

test('assertLiveAssetTags verifies live script and style tags match expected release tag', () => {
  assert.doesNotThrow(() =>
    assertLiveAssetTags(
      {
        scriptSrc: './app.mjs?v=20261206-live-check',
        styleHref: './style.css?v=20261206-live-check',
      },
      '20261206-live-check',
    ),
  );

  assert.throws(
    () =>
      assertLiveAssetTags(
        {
          scriptSrc: './app.mjs?v=20261107-context-word-help',
          styleHref: './style.css?v=20261206-live-check',
        },
        '20261206-live-check',
      ),
    /\?v=20261206-live-check/,
  );

  assert.throws(
    () =>
      assertLiveAssetTags(
        {
          scriptSrc: './app.mjs?v=20261206-live-check',
          styleHref: './style.css?v=stale',
        },
        '20261206-live-check',
      ),
    /\?v=20261206-live-check/,
  );

  // Exact query-parameter matching must reject prefix collisions
  assert.doesNotThrow(() =>
    assertLiveAssetTags(
      {
        scriptSrc: 'https://mghazya.github.io/komorebi/app.mjs?v=v1',
        styleHref: './style.css?v=v1',
      },
      'v1',
    ),
  );

  for (const collision of ['v1-old', 'v10']) {
    assert.throws(
      () =>
        assertLiveAssetTags(
          {
            scriptSrc: `./app.mjs?v=${collision}`,
            styleHref: './style.css?v=v1',
          },
          'v1',
        ),
      /\?v=v1/,
    );
    assert.throws(
      () =>
        assertLiveAssetTags(
          {
            scriptSrc: './app.mjs?v=v1',
            styleHref: `./style.css?v=${collision}`,
          },
          'v1',
        ),
      /\?v=v1/,
    );
  }
});

function listRelativeFiles(rootDir) {
  const results = [];
  function walk(currentDir) {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        results.push(path.relative(rootDir, fullPath).split(path.sep).join('/'));
      }
    }
  }
  if (fs.existsSync(rootDir)) {
    walk(rootDir);
  }
  return results.sort();
}

test('publish copies reachable browser modules and fixed deploy assets while excluding repo-only files', () => {
  const rootDir = createTempWorkspace({
    'index.html': BASE_HTML,
    'style.css': 'body { color: black; }',
    'sw.js': "self.addEventListener('push', () => {});\n",
    'manifest.webmanifest': '{"name":"Komorebi"}\n',
    'favicon.svg': '<svg></svg>\n',
    'icons/icon-192.png': 'PNGDATA',
    'data/level-1.json': '{"level":1}\n',
    'data/radicals/rad-1.svg': '<svg id="rad-1"></svg>\n',
    'app.mjs': `import { run } from './engine.mjs';\nimport { CFG } from './config.js';\nrun(CFG);\n`,
    'engine.mjs': `import { helper } from './lib/helper.mjs';\nexport const run = (c) => helper(c);\n`,
    'lib/helper.mjs': `export const helper = (c) => c;\n`,
    'config.js': `export const CFG = {};\n`,
    // Repo-only files sitting beside published files
    'server.mjs': `import http from 'node:http';\n`,
    'unused.mjs': `export const unused = true;\n`,
    'README.md': '# Repo readme\n',
    'GLOSSARY.md': '# Glossary\n',
    'package.json': '{"name":"fixture","private":true}\n',
    'tests/sample.test.mjs': `import '../app.mjs';\n`,
    'scripts/tool.mjs': `console.log('tool');\n`,
    '.scratch/spec.md': '# Spec\n',
    'docs/guide.md': '# Guide\n',
    'authoring/context-coverage-checklist.json': '[]\n',
  });
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-assets-out-'));
  try {
    publish(rootDir, outDir);

    assert.deepEqual(listRelativeFiles(outDir), [
      'app.mjs',
      'config.js',
      'data/level-1.json',
      'data/radicals/rad-1.svg',
      'engine.mjs',
      'favicon.svg',
      'icons/icon-192.png',
      'index.html',
      'lib/helper.mjs',
      'manifest.webmanifest',
      'style.css',
      'sw.js',
    ]);

    assert.equal(
      fs.readFileSync(path.join(outDir, 'sw.js'), 'utf8'),
      "self.addEventListener('push', () => {});\n",
    );
    assert.equal(
      fs.readFileSync(path.join(outDir, 'data/radicals/rad-1.svg'), 'utf8'),
      '<svg id="rad-1"></svg>\n',
    );
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('publish automatically includes a newly imported module and fails when a reachable module is missing', () => {
  const rootDir = createTempWorkspace({
    'index.html': BASE_HTML,
    'style.css': 'body {}',
    'app.mjs': `import { x } from './engine.mjs';\nconsole.log(x);\n`,
    'engine.mjs': `export const x = 1;\n`,
  });
  const outDir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'release-assets-out1-'));
  const outDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'release-assets-out2-'));
  const outDir3 = fs.mkdtempSync(path.join(os.tmpdir(), 'release-assets-out3-'));
  try {
    publish(rootDir, outDir1);
    assert.ok(!fs.existsSync(path.join(outDir1, 'feature/new-mod.mjs')));

    // Add a new module and import it from engine.mjs — no list to edit
    fs.mkdirSync(path.join(rootDir, 'feature'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'feature/new-mod.mjs'), 'export const y = 2;\n', 'utf8');
    fs.writeFileSync(
      path.join(rootDir, 'engine.mjs'),
      `import { y } from './feature/new-mod.mjs';\nexport const x = y;\n`,
      'utf8',
    );

    publish(rootDir, outDir2);
    assert.ok(fs.existsSync(path.join(outDir2, 'feature/new-mod.mjs')));

    // Importing a missing module must fail with an error naming the module
    fs.writeFileSync(
      path.join(rootDir, 'engine.mjs'),
      `import { ghost } from './feature/missing-mod.mjs';\nexport const x = ghost;\n`,
      'utf8',
    );
    assert.throws(
      () => publish(rootDir, outDir3),
      /missing-mod\.mjs/,
    );
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
    fs.rmSync(outDir1, { recursive: true, force: true });
    fs.rmSync(outDir2, { recursive: true, force: true });
    fs.rmSync(outDir3, { recursive: true, force: true });
  }
});

test('verifyReleaseAssets passes on a fresh publish output of a stamped fixture and fails if an importmap target is missing', () => {
  const baseFiles = {
    'index.html': BASE_HTML,
    'style.css': 'body {}',
    'sw.js': "self.addEventListener('push', () => {});\n",
    'manifest.webmanifest': '{"name":"Komorebi"}\n',
    'favicon.svg': '<svg></svg>\n',
    'app.mjs': `import { x } from './engine.mjs';\nimport { CFG } from './config.js';\nconsole.log(x, CFG);\n`,
    'engine.mjs': `export const x = 1;\n`,
    'config.js': `export const CFG = {};\n`,
    'server.mjs': `import http from 'node:http';\n`,
  };
  withStampedWorkspace(baseFiles, '20261215-pub', (rootDir) => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-assets-verify-out-'));
    try {
      publish(rootDir, outDir);

      const report = verifyReleaseAssets({ rootDir: outDir });
      assert.equal(report.ok, true);
      assert.equal(report.tag, '20261215-pub');
      assert.deepEqual(report.modules, ['./app.mjs', './config.js', './engine.mjs']);

      // Removing a module targeted by the importmap from the output must fail verify
      fs.rmSync(path.join(outDir, 'engine.mjs'));
      assert.throws(() => verifyReleaseAssets({ rootDir: outDir }), /engine\.mjs/);
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });
});

test('isPublished agrees with publish for published, excluded, and non-existent paths, normalizes separators, and rejects traversal', () => {
  const rootDir = createTempWorkspace({
    'index.html': BASE_HTML,
    'style.css': 'body {}',
    'sw.js': "self.addEventListener('push', () => {});\n",
    'manifest.webmanifest': '{"name":"Komorebi"}\n',
    'favicon.svg': '<svg></svg>\n',
    'icons/icon-192.png': 'PNGDATA',
    'data/radicals/rad-1.svg': '<svg></svg>\n',
    'app.mjs': `import { helper } from './lib/helper.mjs';\nconsole.log(helper);\n`,
    'lib/helper.mjs': `export const helper = 1;\n`,
    'server.mjs': `import http from 'node:http';\n`,
    'unused.mjs': `export const unused = true;\n`,
    'README.md': '# Repo\n',
    'tests/sample.test.mjs': `import '../app.mjs';\n`,
    'authoring/context-coverage-checklist.json': '[]\n',
  });
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-assets-ispub-out-'));
  try {
    publish(rootDir, outDir);
    const publishedFiles = listRelativeFiles(outDir);

    for (const relPath of publishedFiles) {
      assert.equal(isPublished(rootDir, relPath), true, `Expected ${relPath} to be published`);
    }

    // Leading /, ./, and Windows separators
    assert.equal(isPublished(rootDir, '/app.mjs'), true);
    assert.equal(isPublished(rootDir, './app.mjs'), true);
    assert.equal(isPublished(rootDir, './lib/helper.mjs'), true);
    assert.equal(isPublished(rootDir, '/sw.js'), true);
    assert.equal(isPublished(rootDir, 'data\\radicals\\rad-1.svg'), true);
    assert.equal(isPublished(rootDir, '\\data\\radicals\\rad-1.svg'), true);

    // Excluded files
    const excluded = [
      'server.mjs',
      '/server.mjs',
      './unused.mjs',
      'README.md',
      'tests/sample.test.mjs',
      'authoring/context-coverage-checklist.json',
    ];
    for (const relPath of excluded) {
      assert.equal(isPublished(rootDir, relPath), false, `Expected ${relPath} to be excluded`);
    }

    // Non-existent files & directories
    for (const missing of ['data/does-not-exist.json', 'missing.mjs', 'icons', '', '/', '.']) {
      assert.equal(isPublished(rootDir, missing), false, `Expected ${JSON.stringify(missing)} to be false`);
    }

    // Path traversal attempts must be rejected
    for (const traversal of ['../app.mjs', 'data/../app.mjs', '/../app.mjs', './../app.mjs', 'data\\..\\index.html']) {
      assert.equal(isPublished(rootDir, traversal), false, `Expected traversal ${JSON.stringify(traversal)} to be rejected`);
    }
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('CLI supports publish <outDir> [--root <dir>] and rejects missing outDir', () => {
  const baseFiles = {
    'index.html': BASE_HTML,
    'style.css': 'body {}',
    'sw.js': "self.addEventListener('push', () => {});\n",
    'app.mjs': `import { x } from './engine.mjs';\nconsole.log(x);\n`,
    'engine.mjs': `export const x = 1;\n`,
    'server.mjs': `import http from 'node:http';\n`,
  };
  withStampedWorkspace(baseFiles, '20261215-cli', (rootDir) => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-assets-cli-pub-'));
    try {
      const pubOut = execFileSync(
        process.execPath,
        ['scripts/release-assets.mjs', 'publish', outDir, '--root', rootDir],
        { encoding: 'utf8' },
      );
      const pubJson = JSON.parse(pubOut);
      assert.equal(pubJson.ok, true);
      assert.deepEqual(listRelativeFiles(outDir), [
        'app.mjs',
        'engine.mjs',
        'index.html',
        'style.css',
        'sw.js',
      ]);

      const verifyOut = execFileSync(
        process.execPath,
        ['scripts/release-assets.mjs', 'verify', '--root', outDir],
        { encoding: 'utf8' },
      );
      const verifyJson = JSON.parse(verifyOut);
      assert.equal(verifyJson.ok, true);
      assert.equal(verifyJson.tag, '20261215-cli');

      assert.throws(
        () =>
          execFileSync(
            process.execPath,
            ['scripts/release-assets.mjs', 'publish', '--root', rootDir],
            { stdio: 'pipe' },
          ),
        /Command failed/,
      );
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });
});
