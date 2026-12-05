#!/usr/bin/env node
/**
 * scripts/dev-server.mjs
 * Local emulation of the Cloudflare Pages deployment for development and
 * end-to-end tests: static files + functions/_middleware.js +
 * functions/api/*.js, using the same code that runs on Cloudflare.
 *
 * A fake CRM endpoint is built in (POST /__fake_crm) so the full pipeline
 * can be exercised without credentials. Control it with:
 *   POST /__fake_crm/mode  body: "ok" | "fail" | "down"
 *   GET  /__fake_crm/records  -> records received so far
 *
 * Usage: node scripts/dev-server.mjs [port]   (default 8788)
 * Set CRM_WEBHOOK_URL / CRM_WEBHOOK_SECRET to forward to a real CRM instead.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onRequest as middleware } from '../functions/_middleware.js';
import { onRequest as inquiry } from '../functions/api/inquiry.js';
import { onRequestGet as health } from '../functions/api/health.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// STATIC_DIR=dist serves the allowlist build (as Pages does after the
// build-settings change); default serves the repository root (as today).
const staticRoot = process.env.STATIC_DIR ? path.resolve(root, process.env.STATIC_DIR) : root;
const port = Number(process.argv[2] || process.env.PORT || 8788);
const origin = `http://localhost:${port}`;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.xml': 'application/xml', '.txt': 'text/plain', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.md': 'text/markdown', '.csv': 'text/csv', '.gs': 'text/plain'
};

let fakeMode = 'ok';
const fakeRecords = [];
const SECRET = process.env.CRM_WEBHOOK_SECRET || 'local-dev-secret-'.padEnd(40, 'x');

const env = {
  CRM_WEBHOOK_URL: process.env.CRM_WEBHOOK_URL || `${origin}/__fake_crm`,
  CRM_WEBHOOK_SECRET: SECRET,
  ALLOW_LOCALHOST: 'true',
  ASSETS: { fetch: async (u) => serveStatic(new URL(u).pathname) }
};

function serveStatic(pathname) {
  let p = decodeURIComponent(pathname);
  let file = path.join(staticRoot, p);
  if (!file.startsWith(staticRoot)) return new Response('Not Found', { status: 404 });
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file) && fs.existsSync(file + '.html')) file += '.html';
  if (!fs.existsSync(file)) {
    return new Response(fs.readFileSync(path.join(staticRoot, '404.html')), { status: 404, headers: { 'Content-Type': MIME['.html'] } });
  }
  return new Response(fs.readFileSync(file), { headers: { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' } });
}

async function fakeCrm(request, url) {
  if (url.pathname === '/__fake_crm/mode') { fakeMode = (await request.text()).trim(); return new Response('mode=' + fakeMode); }
  if (url.pathname === '/__fake_crm/records') return Response.json(fakeRecords);
  if (fakeMode === 'down') return new Response('Service Unavailable', { status: 503 });
  const body = await request.json();
  if (body.secret !== SECRET) return Response.json({ ok: false, error: 'unauthorized' });
  if (fakeMode === 'fail') return Response.json({ ok: false, error: 'server_error' });
  fakeRecords.push(body.record);
  return Response.json({ ok: true, id: body.record.id, duplicate: false });
}

// Minimal emulation of Cloudflare Pages `_headers` (path patterns, `*` splat).
function loadHeaderRules() {
  const rules = [];
  let current = null;
  for (const line of fs.readFileSync(path.join(root, '_headers'), 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { current = { re: new RegExp('^' + line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'), headers: [] }; rules.push(current); }
    else if (current) { const i = line.indexOf(':'); current.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]); }
  }
  return rules;
}
const headerRules = loadHeaderRules();

async function route(request) {
  const response = await routeInner(request);
  const { pathname } = new URL(request.url);
  const res = new Response(response.body, response);
  for (const rule of headerRules) if (rule.re.test(pathname)) for (const [k, v] of rule.headers) res.headers.set(k, v);
  return res;
}

async function routeInner(request) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/__fake_crm')) return fakeCrm(request, url);
  const next = async () => {
    if (url.pathname === '/api/inquiry') return inquiry({ request, env });
    if (url.pathname === '/api/health') return health({ request, env });
    return serveStatic(url.pathname);
  };
  return middleware({ request, env, next });
}

http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  // x-test-client-ip lets the e2e suite simulate distinct visitors (dev server only).
  headers.set('CF-Connecting-IP', req.headers['x-test-client-ip'] || req.socket.remoteAddress || '127.0.0.1');
  const request = new Request(origin + req.url, {
    method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks)
  });
  try {
    const response = await route(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    res.writeHead(500); res.end('dev-server error: ' + e.message);
  }
}).listen(port, () => console.log(`RCS dev server on ${origin} (fake CRM: ${env.CRM_WEBHOOK_URL.includes('__fake_crm')})`));
