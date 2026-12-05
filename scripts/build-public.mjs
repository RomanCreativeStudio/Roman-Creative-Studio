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

// Containment self-check: refuse to build a tree that would deploy without
// the controls that keep internal files private (so a careless revert fails
// the Cloudflare build instead of shipping an exposing deployment).
const read = (rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch (_) { return ''; } };
const missing = [];
if (!/isInternalPath/.test(read('functions/_middleware.js'))) missing.push('functions/_middleware.js (edge block of internal paths)');
if (!['/outreach/', '/agency/', '/crm/'].every((p) => read('src/site-policy.js').includes(`'${p}'`))) missing.push('src/site-policy.js internal prefixes');
if (!/"directory"\s*:\s*"\.\/dist"/.test(read('wrangler.jsonc'))) missing.push('wrangler.jsonc assets.directory "./dist" (rcs-1 Worker)');
if (missing.length && process.env.ALLOW_UNSAFE_BUILD !== 'true') {
  console.error('Refusing to build: containment controls missing:\n  ' + missing.join('\n  '));
  process.exit(1);
}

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

// Deployment marker: lets verify-deployment.mjs (and anyone choosing a
// rollback target) tell an allowlist-built deployment from an older one that
// published the repository root. Contains no secrets.
let commit = process.env.CF_PAGES_COMMIT_SHA || process.env.WORKERS_CI_COMMIT_SHA || '';
if (!commit) { try { commit = (await import('node:child_process')).execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (_) { commit = 'unknown'; } }
fs.writeFileSync(path.join(out, 'build-info.json'), JSON.stringify({
  containment: 'dist-allowlist', commit, branch: process.env.CF_PAGES_BRANCH || process.env.WORKERS_CI_BRANCH || '', builtAt: new Date().toISOString()
}, null, 2) + '\n');

// Functions routing for the allowlist build: dist/ holds no internal files,
// so the edge middleware is no longer needed on static paths. Invoking
// Functions only for /api/* keeps static pages within no Functions quota
// (Free plan daily request limit) and means "Fail Open" can never expose
// anything. Root-directory builds get no _routes.json, so the middleware
// still runs on every path there.
fs.writeFileSync(path.join(out, '_routes.json'), JSON.stringify({ version: 1, include: ['/api/*'], exclude: [] }, null, 2) + '\n');

const leaks = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs);
    else {
      const rel = '/' + path.relative(out, abs).split(path.sep).join('/');
      if (!['/_headers', '/_redirects', '/_routes.json', '/CNAME'].includes(rel) && isInternalPath(rel)) leaks.push(rel);
    }
  }
};
walk(out);
if (leaks.length) {
  console.error('Refusing to build: internal files in dist/:\n  ' + leaks.join('\n  '));
  process.exit(1);
}
console.log(`Built ${path.relative(root, out)}/ from ${n} allowlisted entries.`);
