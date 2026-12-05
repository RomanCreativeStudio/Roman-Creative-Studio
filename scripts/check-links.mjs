#!/usr/bin/env node
/**
 * scripts/check-links.mjs
 * Static internal-link checker for the public site. Walks the public pages
 * (same allowlist as scripts/build-public.sh), resolves every relative
 * href/src, and fails if a target file or #fragment is missing. External
 * links are listed but not fetched (no network needed in CI).
 *
 * Usage: node scripts/check-links.mjs [rootDir]
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname), '..'));
const PUBLIC_DIRS = ['services', 'resources', 'portfolio'];

function publicPages() {
  const pages = fs.readdirSync(root).filter((f) => f.endsWith('.html') && f !== 'design-system.html');
  for (const d of PUBLIC_DIRS) {
    const dir = path.join(root, d);
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith('.html')) pages.push(path.join(d, f));
  }
  return pages.sort();
}

const idCache = new Map();
function idsOf(file) {
  if (!idCache.has(file)) {
    const html = fs.readFileSync(file, 'utf8');
    idCache.set(file, new Set([...html.matchAll(/\sid=["']([^"']+)["']/g)].map((m) => m[1])));
  }
  return idCache.get(file);
}

const broken = [];
const external = new Set();
let checked = 0;
for (const page of publicPages()) {
  const abs = path.join(root, page);
  const html = fs.readFileSync(abs, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  for (const m of html.matchAll(/\s(?:href|src)=["']([^"']+)["']/g)) {
    const url = m[1].trim();
    if (/^(mailto:|tel:|data:|javascript:)/i.test(url)) continue;
    if (/^(https?:)?\/\//i.test(url)) { external.add(url); continue; }
    checked++;
    const [p, frag] = url.split('#');
    const clean = p.split('?')[0];
    let target = clean === '' ? abs
      : clean.startsWith('/') ? path.join(root, clean) : path.resolve(path.dirname(abs), clean);
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
    if (!fs.existsSync(target)) { broken.push(`${page}: ${url} (missing file)`); continue; }
    if (frag && target.endsWith('.html') && !idsOf(target).has(frag)) broken.push(`${page}: ${url} (missing #${frag})`);
  }
}

console.log(`Checked ${checked} internal links across ${publicPages().length} public pages; ${external.size} unique external links not fetched.`);
if (broken.length) {
  console.error(`\n${broken.length} broken internal link(s):`);
  for (const b of broken) console.error('  ✗ ' + b);
  process.exit(1);
}
console.log('No broken internal links.');
