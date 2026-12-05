#!/usr/bin/env node
/**
 * scripts/rollback-guard.mjs
 * Answers one question before any rollback: "would the deployment built
 * from this commit expose internal files?"
 *
 *   node scripts/rollback-guard.mjs <commit-sha>
 *
 * Exit 0 = SAFE (containment present), 1 = UNSAFE, 2 = cannot tell.
 * Every Cloudflare deployment lists the commit it was built from
 * (Pages → Deployments; Workers → Deployments/Versions). Run this on that
 * commit BEFORE clicking "Rollback". Content-based, so it works for squash
 * or rebase merges where commit ancestry is lost.
 */
import { execFileSync } from 'node:child_process';

const ref = process.argv[2];
if (!ref) { console.error('Usage: node scripts/rollback-guard.mjs <commit-sha>'); process.exit(2); }

function show(path) {
  try { return execFileSync('git', ['show', `${ref}:${path}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (_) { return null; }
}
try { execFileSync('git', ['cat-file', '-e', `${ref}^{commit}`], { stdio: 'ignore' }); }
catch (_) { console.error(`Unknown commit ${ref}. Run "git fetch origin" first.`); process.exit(2); }

const checks = [];
const add = (name, ok, why) => checks.push({ name, ok, why });

const middleware = show('functions/_middleware.js');
add('Pages: edge middleware blocks internal paths', Boolean(middleware && /isInternalPath/.test(middleware)),
  'without functions/_middleware.js a root-directory Pages build serves agency/, crm/, outreach/ ...');

const policy = show('src/site-policy.js');
add('Pages: site policy covers outreach/, agency/, crm/', Boolean(policy && ['/outreach/', '/agency/', '/crm/'].every((p) => policy.includes(`'${p}'`))),
  'src/site-policy.js missing or incomplete');

const wrangler = show('wrangler.jsonc') || show('wrangler.json') || show('wrangler.toml');
add('Worker rcs-1: assets limited to dist/', Boolean(wrangler && /"directory"\s*:\s*"\.\/dist"|directory\s*=\s*"\.\/dist"/.test(wrangler)),
  'without a Wrangler config rcs-1 auto-configures assets directory "." (whole repository)');

const build = show('scripts/build-public.mjs');
add('Allowlist build script present', Boolean(build && /isInternalPath/.test(build)), 'scripts/build-public.mjs missing');

for (const c of checks) console.log(`${c.ok ? '✓' : '✗'} ${c.name}${c.ok ? '' : '  (' + c.why + ')'}`);
const safe = checks.every((c) => c.ok);
console.log(safe
  ? `\nSAFE (commit): ${ref} contains the containment controls. A Pages deployment keeps the files it was BUILT with, so also confirm the target deployment was built from dist/: node scripts/verify-deployment.mjs <deployment-url> --require-dist. After rolling back, run verify-deployment again.`
  : `\nUNSAFE: do NOT roll back to a deployment built from ${ref}; it would expose internal files. Roll forward with a fix instead (see docs/reconstruction/DEPLOYMENT.md §4).`);
process.exit(safe ? 0 : 1);
