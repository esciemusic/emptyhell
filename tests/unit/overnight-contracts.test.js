import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8');
const main = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
const soundscape = readFileSync(new URL('../../src/audio/soundscape.js', import.meta.url), 'utf8');

test('pause panel promises only controls that exist', () => {
  // Pause has sound + resume. No map/systems/exit controls exist there,
  // so the shell must not advertise them (hide empty/not-ready surfaces).
  assert.doesNotMatch(html, /MAP \/ SYSTEMS \/ EXIT/);
  assert.match(html, /id="audio-mute"/);
  assert.match(html, /id="resume"/);
});

test('modal buttons meet the 44px tap floor', () => {
  assert.match(css, /\.map-head button\{width:44px;height:44px/);
  assert.match(css, /\.pause button,\.interaction-card button,\.map-head button\{[^}]*min-height:44px/);
});

test('railway runtime data is allowed into the HTTP cache', () => {
  // 203,885-byte JSON: cache:'no-store' forced a full re-download on
  // every visit. Default mode still revalidates with the host.
  assert.match(main, /fetch\('\.\/data\/first_sector_railway_runtime\.json'\)/);
  assert.doesNotMatch(main, /first_sector_railway_runtime\.json',\{cache:'no-store'\}/);
});

test('resize keeps the software-renderer render budget guard', () => {
  // Boot guards software renderers to pixelRatio 1; resize must not
  // silently raise it back toward 2.
  const resize = main.slice(main.indexOf("addEventListener('resize'"));
  assert.match(resize, /software: softwareRenderer/);
});

test('objective HUD writes are change-guarded for its live region', () => {
  assert.match(main, /valueChanged\(updateWorldStatus\.objectiveTitle, objective\.title\)/);
  assert.match(main, /valueChanged\(updateWorldStatus\.objectiveDetail, objectiveDetailText\)/);
});

test('map marker is written on open, not per frame', () => {
  // animate() is frozen while the map is open, so per-frame marker writes
  // only ever ran behind a closed map.
  assert.doesNotMatch(main, /lastMapPosition/);
  const toggle = main.slice(main.indexOf('function toggleMap'), main.indexOf('interactionClose.addEventListener'));
  assert.match(toggle, /mapPlayer\.style\.left/);
  assert.match(toggle, /mapPlayer\.style\.top/);
});

test('soundscape profile automation is not rewritten every frame', () => {
  assert.match(soundscape, /Math\.abs\(hour - lastProfileHour\) >= 0\.02/);
});

test('share metadata carries an og image at the live URL', () => {
  assert.match(html, /<meta property="og:image" content="https:\/\/esciemusic\.github\.io\/emptyhell\/og\.svg">/);
  assert.match(html, /<meta name="twitter:image" content="https:\/\/esciemusic\.github\.io\/emptyhell\/og\.svg">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
});
