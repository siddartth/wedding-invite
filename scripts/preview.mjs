#!/usr/bin/env node
// Serves dist/ locally, like GitHub Pages would. Usage: npm run preview  (PORT=8080 to change the port)
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../src/lib/config.mjs';

const DIST = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT ?? 4173);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp3': 'audio/mpeg',
  '.ics': 'text/calendar; charset=utf-8',
};

if (!existsSync(DIST)) {
  console.error('dist/ does not exist yet. Run "npm run build" first.');
  process.exit(1);
}

createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  let file = path.join(DIST, decodeURIComponent(pathname));
  if (!file.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!pathname.endsWith('/')) {
      res.writeHead(301, { Location: `${pathname}/` }).end();
      return;
    }
    file = path.join(file, 'index.html');
  }
  const found = existsSync(file) && statSync(file).isFile();
  const target = found ? file : path.join(DIST, '404.html');
  res.writeHead(found ? 200 : 404, {
    'Content-Type': TYPES[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  res.end(readFileSync(target));
}).listen(PORT, () => {
  console.log(`Previewing the invite at http://localhost:${PORT}/  (Ctrl+C to stop)`);
});
