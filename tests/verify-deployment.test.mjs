// verify-deployment.mjs must tell an allowlist (dist/) deployment from one
// that published the repository root, so rollback targets can be checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = 'dist-verify-test';

function serve(port, env) {
  const p = spawn(process.execPath, ['scripts/dev-server.mjs', String(port)], { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' });
  return p;
}
async function ready(port) {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`http://localhost:${port}/`)).ok) return; } catch (_) {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('dev server did not start');
}
const verify = (port, ...flags) => spawnSync(process.execPath, ['scripts/verify-deployment.mjs', `http://localhost:${port}`, ...flags], { cwd: root, encoding: 'utf8' });

test('build writes a containment marker; verify distinguishes dist from root builds', async (t) => {
  const b = spawnSync(process.execPath, ['scripts/build-public.mjs', OUT], { cwd: root, encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  const info = JSON.parse(fs.readFileSync(path.join(root, OUT, 'build-info.json'), 'utf8'));
  assert.equal(info.containment, 'dist-allowlist');
  const routes = JSON.parse(fs.readFileSync(path.join(root, OUT, '_routes.json'), 'utf8'));
  assert.deepEqual(routes.include, ['/api/*'], 'Functions only on /api/* in the allowlist build');

  const rootSrv = serve(8795, {});
  const distSrv = serve(8796, { STATIC_DIR: OUT });
  t.after(() => { rootSrv.kill(); distSrv.kill(); fs.rmSync(path.join(root, OUT), { recursive: true, force: true }); });
  await Promise.all([ready(8795), ready(8796)]);

  const r = verify(8795, '--require-dist');
  assert.equal(r.status, 1, 'a root-published deployment is not a safe rollback target');
  assert.match(r.stdout, /NOT an allowlist build/);
  assert.match(r.stdout, /✓ internal \/outreach\/prospects\.csv/, 'middleware still blocks internal paths');

  const d = verify(8796, '--require-dist');
  assert.equal(d.status, 0, d.stdout);
  assert.match(d.stdout, /Build: allowlist dist\//);

  const g = verify(8796, '--expect-gate');
  assert.equal(g.status, 1, 'an open site must not be reported as gated');
  assert.match(g.stdout, /NOT GATED/);
});
