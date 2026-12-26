import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

test('public shell carries share metadata pointing at the live URL', () => {
  assert.match(html, /<meta name="description" content="EMPTYHELL — the ESCIE virtual world\./);
  assert.match(html, /<link rel="canonical" href="https:\/\/esciemusic\.github\.io\/emptyhell\/">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/esciemusic\.github\.io\/emptyhell\/">/);
  assert.match(html, /<meta property="og:title" content="EMPTYHELL — ESCIE">/);
  assert.match(html, /<meta name="twitter:card" content="summary">/);
});

test('public shell metadata promises no unreleased material', () => {
  const head = html.slice(0, html.indexOf('</head>'));
  assert.doesNotMatch(head, /coming soon|loading\.\.\.|placeholder/i);
});
