const { createServer } = require('node:http');
const { readFile } = require('node:fs');
const { join, extname } = require('node:path');
const port = Number(process.env.PORT || 5173);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
};
const allowed =
  /^\/(index\.html|[a-z]+\.js|style\.css|art\/[a-z]+\.svg|fonts\/[a-z]+\.woff2|music\/[a-z]+\.js)$/;
createServer((req, res) => {
  let path = req.url.split('?')[0];
  if (path === '/') path = '/index.html';
  if (!allowed.test(path)) return res.writeHead(404).end();
  readFile(join(__dirname, '..', path), (err, data) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': types[extname(path)],
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}).listen(port, '127.0.0.1', () => console.log('OTOGE  http://127.0.0.1:' + port + '/'));
