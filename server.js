import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import roomsHandler from './api/rooms.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const allowed = new Set(['/','/index.html','/styles.css','/app.js','/online.js','/online.css','/engine.js','/questions.js','/favicon.svg']);
const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml'};
const server = http.createServer(async (req,res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/rooms' || url.pathname === '/api/rooms.js') { await roomsHandler(req,res); return; }
  if (!allowed.has(url.pathname)) { res.writeHead(404); res.end('Not found'); return; }
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  try {
    const body = await readFile(path.join(root,file));
    res.writeHead(200, {'Content-Type':types[path.extname(file)] || 'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
    res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
});
const port = Number(process.env.PORT) || 3000;
server.listen(port, '0.0.0.0', () => console.log(`Rare Rivals is ready on port ${port}`));
