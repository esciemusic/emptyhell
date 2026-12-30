import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

test('public shell carries share metadata pointing at the live URL', () => {
  assert.match(html, /<meta name="description" content="EMPTYHELL — the ESCIE virtual world\./);
  assert.match(html, /<link rel="canonical" href="https:\/\/esciemusic\.github\.io\/emptyhell\/">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/esciemusic\.github\.io\/emptyhell\/">/);
  assert.match(html, /<meta property="og:title" content="EMPTYHELL — ESCIE">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
});

test('public shell metadata promises no unreleased material', () => {
  const head = html.slice(0, html.indexOf('</head>'));
  assert.doesNotMatch(head, /coming soon|loading\.\.\.|placeholder/i);
});

test('public shell is accessible without JavaScript and to keyboard users', () => {
  assert.match(html, /<link rel="icon" href="data:image\/svg\+xml,/);
  assert.match(html, /<noscript>/);
  assert.match(html, /id="loading"[^>]*role="status"/);
  assert.match(html, /id="pause"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="pause-title"/);
  assert.match(html, /id="interaction-panel"[^>]*role="dialog"/);
  assert.match(html, /id="map-overlay"[^>]*role="dialog"/);
  assert.match(html, /<button type="button" id="touch-pause"/);
});
