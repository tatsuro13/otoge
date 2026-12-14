// Ship only files used by the browser and the font licenses.
const { copyFileSync, mkdirSync, rmSync } = require('node:fs');
const { join, dirname } = require('node:path');
const { tracks } = require('../tracks.js');

const root = join(__dirname, '..');
const output = join(root, 'dist');
const files = [
  'index.html',
  'style.css',
  'accents.js',
  'score.js',
  'tracks.js',
  'audio.js',
  'engine.js',
  'display.js',
  'game.js',
  'art/grain.svg',
  'art/mark.svg',
  'fonts/archivo.woff2',
  'fonts/archivo-LICENSE.txt',
  'fonts/plex.woff2',
  'fonts/plex-LICENSE.txt',
  'music/voices.js',
  ...tracks.flatMap(({ id }) => [`art/${id}.svg`, `music/${id}.js`]),
];

rmSync(output, { recursive: true, force: true });
for (const file of files) {
  const dest = join(output, file);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(root, file), dest);
}
console.log(`Copied ${files.length} files to dist/`);
