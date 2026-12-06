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
