const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('browser scripts share a global scope and load the score before building charts', () => {
  const read = (name) => readFileSync(join(__dirname, '..', name), 'utf8');
  const scripts = Array.from(read('index.html').matchAll(/<script defer src="([^"]+)"/g), (m) => m[1]);
  const combined = (names) => names.map(read).join('\n');
  // Parse, without running the DOM code, to catch conflicting global declarations.
  assert.doesNotThrow(() => new Function(combined(scripts)));
  const core = scripts.slice(0, scripts.indexOf('tracks.js') + 1);
  const start = new Function('module', combined(core) + '\nreturn makeChart(tracks[0],1);');
  assert.ok(start(undefined).length > 0);
});
