// Local preview: serves public/ and runs api/picks.js.
//   npm run dev                      shared picks, kept in memory until you stop the server
//   PICKS_STORE=none npm run dev     no picks store, so the site falls back to per-browser picks
// If KV_REST_API_URL / KV_REST_API_TOKEN are set, the real store is used instead.
const http = require('http');
const fs = require('fs');
const path = require('path');

const hasStore = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
if (!hasStore && !process.env.PICKS_STORE) process.env.PICKS_STORE = 'memory';
const picks = require('../api/picks.js');

const ROOT = path.join(__dirname, '..', 'public');
const PORT = Number(process.env.PORT) || 3000;
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'};

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/picks') return picks(req, res);
  let file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
  if (!file.startsWith(ROOT)) { res.statusCode = 403; return res.end('Forbidden'); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(buf);
  });
}).listen(PORT, () => console.log('NeurIPS explorer on http://localhost:' + PORT + ' (picks: ' + (hasStore ? 'redis' : process.env.PICKS_STORE) + ')'));
