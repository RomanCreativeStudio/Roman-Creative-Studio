// scripts/rollback-guard.mjs: pre-containment commits are UNSAFE rollback targets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const run = (ref) => spawnSync(process.execPath, ['scripts/rollback-guard.mjs', ref], { encoding: 'utf8' });

test('current tree is a safe rollback target', () => {
  assert.equal(run('HEAD').status, 0);
});

// These SHAs exist while reconstruction/phase-00 history is available; if a
// squash merge later drops them from the checkout, the tests skip.
test('pre-containment commits are unsafe (858a549 = last commit before Phase 00 engineering)', (t) => {
  const r = run('858a549');
  if (r.status === 2) return t.skip('commit not in this checkout');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /UNSAFE/);
});

test('commit with Pages middleware but before the rcs-1 Wrangler config is still unsafe', (t) => {
  const r = run('bd69b45');
  if (r.status === 2) return t.skip('commit not in this checkout');
  assert.equal(r.status, 1);
});
