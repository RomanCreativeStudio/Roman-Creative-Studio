// Tests for src/site-policy.js and functions/_middleware.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isInternalPath } from '../src/site-policy.js';
import { onRequest } from '../functions/_middleware.js';

test('internal paths are blocked', () => {
  for (const p of [
    '/outreach/prospects.csv', '/agency/README.md', '/crm/Code.gs', '/docs/AuditReport.md',
    '/README.md', '/ROADMAP.md', '/design-system.html', '/assets/brand/invoice-template.html',
    '/assets/brand/BRAND-GUIDELINES.md', '/assets/brand/proposal-template.html', '/tests/inquiry.test.mjs',
    '/src/inquiry-core.js', '/functions/api/inquiry.js', '/.github/workflows/ci.yml', '/package.json',
    '/AGENCY/README.md', '/%61gency/README.md', '/assets/../outreach/prospects.csv', '//outreach/prospects.csv',
    '/anything.csv', '/x.md', '/.dev.vars'
  ]) assert.equal(isInternalPath(p), true, p);
});

test('public paths are served', () => {
  for (const p of [
    '/', '/index.html', '/contact.html', '/book', '/services/dentist-websites.html',
    '/portfolio/bouquetscl.html', '/resources/local-seo-guide.html', '/assets/js/main.js',
    '/assets/js/forms.js', '/assets/css/base.css', '/assets/brand/favicon.svg',
    '/assets/brand/og-image.jpg', '/assets/images/founder.jpg', '/sitemap.xml', '/robots.txt',
    '/.well-known/security.txt', '/site.webmanifest'
  ]) assert.equal(isInternalPath(p), false, p);
});

test('every public HTML page and asset it references is allowed', () => {
  const pages = fs.readdirSync('.').filter((f) => f.endsWith('.html') && f !== 'design-system.html');
  for (const p of pages) {
    assert.equal(isInternalPath('/' + p), false, p);
    const html = fs.readFileSync(p, 'utf8');
    for (const m of html.matchAll(/(?:href|src)="((?:\/)?assets\/[^"?#]+)/g)) {
      assert.equal(isInternalPath('/' + m[1].replace(/^\//, '')), false, `${p} -> ${m[1]}`);
    }
  }
});

function ctx(path, host = 'romancreativestudio.co') {
  return {
    request: new Request(`https://${host}${path}`),
    env: { ASSETS: { fetch: async () => new Response('<h1>404 page</h1>', { status: 200 }) } },
    next: async () => new Response('ok', { status: 200 })
  };
}

test('middleware returns 404 page for internal files', async () => {
  const res = await onRequest(ctx('/outreach/prospects.csv'));
  assert.equal(res.status, 404);
  assert.match(await res.text(), /404 page/);
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex');
});

test('middleware passes public files and API through', async () => {
  assert.equal((await onRequest(ctx('/contact.html'))).status, 200);
  assert.equal((await onRequest(ctx('/api/inquiry'))).status, 200);
});

test('preview hosts get noindex, production does not', async () => {
  assert.equal((await onRequest(ctx('/', 'abc.roman-creative-studio.pages.dev'))).headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal((await onRequest(ctx('/'))).headers.get('X-Robots-Tag'), null);
});
