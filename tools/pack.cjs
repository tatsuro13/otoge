// Store the bed and isolated pad voices together for offline play.
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tracks } = require('../tracks.js');
function encode(id, source, part) {
  const input = readFileSync(join(process.argv[2], id + '-' + part + '.mp3'));
  const data = Buffer.alloc(input.length);
  let state = source;
  for (let i = 0; i < input.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    data[input.length - 1 - i] = input[i] ^ (state >>> 24);
  }
  return data.toString('base64');
}
for (const { id, source } of tracks) {
  writeFileSync(
    join(process.argv[3] || join(__dirname, '../music'), id + '.js'),
    'loadBank("' +
      id +
      '","' +
      encode(id, source, 'backing') +
      '","' +
      encode(id, source, 'kit') +
      '");\n',
  );
}
