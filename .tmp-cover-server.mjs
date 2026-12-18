// Temp cover renderer: serves one 4:3 cover page per design on :4311.
// Screenshots of these pages are uploaded to ImgBB by .tmp-seed-products.mjs.
// Deleted after the seeding run.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { COVERS, coverSvg } from './.tmp-covers.mjs';

const byKey = new Map(COVERS.map((c, i) => [c.key, { cover: c, index: i }]));

const html = (cover) => `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; background: #000; }
  body { width: 1200px; height: 900px; overflow: hidden; }
  svg { width: 1200px; height: 900px; display: block; }
</style></head><body>${coverSvg(cover)}</body></html>`;

createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  // static PNG serving for the browser-upload probe: /img/<name>.png
  if (url.startsWith('/img/')) {
    const name = url.slice(4).replace(/[^a-z0-9._-]/gi, '');
    try {
      const buf = readFileSync(new URL(`./.tmp-img/${name}`, import.meta.url));
      res.writeHead(200, { 'content-type': 'image/png' });
      return res.end(buf);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('not found');
    }
  }
  const key = url.slice(1);
  const hit = byKey.get(key);
  if (!hit) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    return res.end('unknown cover: ' + key);
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html(hit.cover));
}).listen(4311, () => console.log('cover renderer on http://localhost:4311/<key>'));
