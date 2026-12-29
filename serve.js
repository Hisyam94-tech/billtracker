// Local server for trying the app on this computer: node serve.js
const http = require('http');
const fs = require('fs');
const path = require('path');

const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

http.createServer((req, res) => {
  const name = path.basename(req.url.split('?')[0]) || 'index.html';
  fs.readFile(path.join(__dirname, name), (err, body) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(name)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  });
}).listen(8765, '127.0.0.1', () => console.log('Paid is running at http://127.0.0.1:8765'));
