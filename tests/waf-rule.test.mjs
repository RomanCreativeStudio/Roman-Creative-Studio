import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { wafExpression, wafMatches, servedForms } from '../scripts/waf-rule.mjs';
import { isInternalPath, PUBLIC_ROOT_FILES } from '../src/site-policy.js';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
// Every path that has existed on any fetched ref: old deployments contain them.
const allPaths = [...new Set(git('log', '--all', '--format=', '--name-only').split('\n').filter(Boolean))];
const headPaths = git('ls-tree', '-r', '--name-only', 'HEAD').split('\n').filter(Boolean);
const ALWAYS_PUBLIC = new Set(['/_headers', '/_redirects', '/CNAME']); // Pages config, not served as files

test('expression fits the Cloudflare rule length limit', () => {
  assert.ok(wafExpression().length < 4096, `length ${wafExpression().length}`);
});

test('every internal path in Git history is blocked, in every form Pages serves it', () => {
  const gaps = [];
  for (const f of allPaths) {
    if (ALWAYS_PUBLIC.has('/' + f) || !isInternalPath('/' + f)) continue;
    for (const form of servedForms(f)) if (!wafMatches(form)) gaps.push(form);
  }
  assert.deepEqual(gaps, [], 'internal paths the WAF rule would let through');
  assert.ok(allPaths.length >= headPaths.length);
});

test('no current public file is blocked (the rule must not break the site)', () => {
  const blocked = [];
  for (const f of headPaths) {
    if (ALWAYS_PUBLIC.has('/' + f) || isInternalPath('/' + f)) continue;
    for (const form of servedForms(f)) if (wafMatches(form)) blocked.push(form);
  }
  for (const f of PUBLIC_ROOT_FILES) if (!ALWAYS_PUBLIC.has('/' + f) && wafMatches('/' + f)) blocked.push('/' + f);
  for (const p of ['/', '/contact', '/api/inquiry', '/api/health', '/assets/brand/favicon.svg', '/.well-known/security.txt'])
    if (wafMatches(p)) blocked.push(p);
  assert.deepEqual(blocked, []);
});

test('known-sensitive examples and bypass attempts are blocked', () => {
  for (const p of ['/outreach/prospects.csv', '/OUTREACH/Prospects.CSV', '/design-system', '/design-system/',
    '/assets/brand/invoice-template', '/assets/brand/proposal-template.html', '/agency/', '//outreach/prospects.csv',
    '/crm/Code.gs', '/.github/workflows/ci.yml', '/README.md', '/wrangler.jsonc', '/package.json', '/.dev.vars'])
    assert.ok(wafMatches(p), p);
});
