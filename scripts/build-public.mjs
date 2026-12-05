#!/usr/bin/env node
/**
 * scripts/build-public.mjs
 * Builds dist/ containing ONLY allowlisted public website files
 * (src/site-policy.js). Recommended Cloudflare Pages settings:
 *   Build command:          node scripts/build-public.mjs
 *   Build output directory: dist
 * Pages Functions are still read from functions/ at the project root.
 * Fails if anything in dist/ would be classified as internal.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PUBLIC_ROOT_FILES, PUBLIC_DIRS, PUBLIC_BRAND_FILES, isInternalPath } from '../src/site-policy.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, process.argv[2] || 'dist');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const copy = (rel) => {
  const src = path.join(root, rel);
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
  fs.cpSync(src, path.join(out, rel), { recursive: true });
  return 1;
};

let n = 0;
for (const f of [...PUBLIC_ROOT_FILES, ...PUBLIC_DIRS, ...PUBLIC_BRAND_FILES]) n += copy(f);

const leaks = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs);
    else {
      const rel = '/' + path.relative(out, abs).split(path.sep).join('/');
      if (!['/_headers', '/_redirects', '/CNAME'].includes(rel) && isInternalPath(rel)) leaks.push(rel);
    }
  }
};
walk(out);
if (leaks.length) {
  console.error('Refusing to build: internal files in dist/:\n  ' + leaks.join('\n  '));
  process.exit(1);
}
console.log(`Built ${path.relative(root, out)}/ from ${n} allowlisted entries.`);
