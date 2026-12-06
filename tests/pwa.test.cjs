const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { docs } = require('./game-helper.cjs');

test('web app manifest and icons are complete and match TCHK brand colours', () => {
  const manifestPath = join(docs, 'manifest.webmanifest');
  assert.ok(existsSync(manifestPath), 'manifest.webmanifest exists');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.theme_color, '#67b69f');
  assert.equal(manifest.background_color, '#67b69f');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 4);
  for (const icon of manifest.icons) {
    const filePath = join(docs, icon.src.replace(/^\.\//, ''));
    assert.ok(existsSync(filePath), icon.src);
    const bytes = readFileSync(filePath);
    // PNG magic bytes: 89 50 4E 47
    assert.deepEqual([...bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], icon.src);
  }
  const appleIcon = join(docs, 'icons/apple-touch-icon.png');
  assert.ok(existsSync(appleIcon), 'apple-touch-icon.png exists');
  assert.deepEqual([...readFileSync(appleIcon).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
});

test('service worker precaches every story, media file, and key offline page', () => {
  const sw = readFileSync(join(docs, 'sw.js'), 'utf8');
  assert.match(sw, /const CACHE_NAME = 'stop-kadr-[a-f0-9]{12}';/);
  for (const required of [
    '"./"',
    '"./index.html"',
    '"./focus.html"',
    '"./cooper.html"',
    '"./for-adults.html"',
    '"./stroke.html"',
    '"./comic-infection.html"',
    '"./comic-infection.css"',
    '"./assets/comic-infection/panel-1.webp"',
    '"./assets/comic-infection/panel-8.webp"',
    '"./manifest.webmanifest"',
    '"./pwa.js"',
    '"./game/catalog.js"',
    '"./game/stories/money.js"',
    '"./assets/game-danya-ask.mp3"',
    '"./assets/rehearsal.mp4"',
    '"./icons/icon-192.png"',
    '"./icons/icon-maskable-512.png"',
  ]) {
    assert.ok(sw.includes(required), 'sw.js precaches ' + required);
  }
  assert.match(sw, /status:\s*206/);
});
