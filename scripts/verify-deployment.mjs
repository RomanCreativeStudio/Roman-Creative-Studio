#!/usr/bin/env node
/**
 * scripts/verify-deployment.mjs
 * Repeatable, read-only post-deployment verification. Submits NO real
 * inquiries and stores nothing.
 *
 * Usage:
 *   node scripts/verify-deployment.mjs https://<hash>.roman-creative-studio.pages.dev
 *   node scripts/verify-deployment.mjs https://romancreativestudio.co --production
 *
 * --production additionally requires: CRM webhook configured, HSTS + CSP
 * present, and http:// → https:// redirect.
 * --require-dist fails unless the deployment was built by
 * scripts/build-public.mjs (has /build-info.json). Use it to confirm the
 * build-settings change, and before choosing a rollback target.
 * --expect-gate checks the URL is closed by Cloudflare Access (or disabled):
 * every probe must be refused without serving content. Run it WITHOUT a
 * service token.
 *
 * Previews behind Cloudflare Access: set CF_ACCESS_CLIENT_ID and
 * CF_ACCESS_CLIENT_SECRET (an Access service token) to run the full checks.
 */
const base = (process.argv[2] || '').replace(/\/$/, '');
const production = process.argv.includes('--production');
const requireDist = process.argv.includes('--require-dist');
const expectGate = process.argv.includes('--expect-gate');
const accessHeaders = process.env.CF_ACCESS_CLIENT_ID && !expectGate
  ? { 'CF-Access-Client-Id': process.env.CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': process.env.CF_ACCESS_CLIENT_SECRET || '' }
  : {};
if (!/^https?:\/\//.test(base)) {
  console.error('Usage: node scripts/verify-deployment.mjs <base-url> [--production]');
  process.exit(2);
}

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

async function get(path, init) {
  try { return await fetch(base + path, { redirect: 'manual', ...init, headers: { ...accessHeaders, ...(init && init.headers) } }); }
  catch (e) { return { status: 0, headers: new Headers(), text: async () => '', json: async () => null, error: e.message }; }
}

const PUBLIC = ['/', '/about.html', '/pricing.html', '/portfolio.html', '/process.html', '/contact.html',
  '/book.html', '/blog.html', '/privacy.html', '/terms.html', '/services/dentist-websites.html',
  '/services/church-websites.html', '/resources/local-seo-guide.html', '/portfolio/bouquetscl.html',
  '/assets/js/main.js', '/assets/js/forms.js', '/assets/css/components.css', '/sitemap.xml', '/robots.txt'];
const INTERNAL = ['/outreach/prospects.csv', '/outreach/lead-tracker.csv', '/agency/README.md', '/crm/Code.gs',
  '/crm/CRM_Inquiries.gs', '/docs/AuditReport.md', '/README.md', '/ROADMAP.md', '/design-system.html',
  '/assets/brand/invoice-template.html', '/assets/brand/proposal-template.html', '/src/inquiry-core.js',
  '/functions/api/inquiry.js', '/.github/workflows/ci.yml', '/package.json',
  '/design-system', '/assets/brand/invoice-template', '/wrangler.jsonc', '//outreach/prospects.csv'];

if (expectGate) {
  // Access answers 302 to *.cloudflareaccess.com (browsers) or 401/403;
  // a disabled workers.dev URL answers 404 or fails to connect.
  for (const p of ['/', '/outreach/prospects.csv', '/crm/Code.gs', '/agency/README.md', '/design-system']) {
    const r = await get(p);
    const loc = (r.headers.get && r.headers.get('location')) || '';
    const gated = r.status === 0 || [401, 403, 404].includes(r.status) ||
      ([301, 302, 303, 307, 308].includes(r.status) && /cloudflareaccess\.com|\/cdn-cgi\/access\//.test(loc));
    check(`gated ${p}`, gated, `got ${r.status} ${loc}`);
  }
  for (const r of results) console.log(`${r.ok ? '✓' : '✗'} ${r.name}${r.ok ? '' : '  (' + r.detail + ')'}`);
  const bad = results.filter((r) => !r.ok).length;
  console.log(`\n${bad ? 'NOT GATED' : 'GATED'}: ${base}`);
  process.exit(bad ? 1 : 0);
}

const info = await get('/build-info.json');
let bi = null; try { bi = info.status === 200 ? await info.json() : null; } catch (_) {}
const distBuilt = Boolean(bi && bi.containment === 'dist-allowlist');
console.log(distBuilt
  ? `Build: allowlist dist/ (commit ${bi.commit}, built ${bi.builtAt})`
  : 'Build: NOT an allowlist build (repository root published; protection depends on middleware/WAF)');
if (requireDist) check('deployment built from dist/ allowlist (/build-info.json)', distBuilt, `got ${info.status}`);

for (const p of PUBLIC) {
  const r = await get(p);
  check(`public ${p} → 200`, r.status === 200, `got ${r.status}`);
}
for (const p of INTERNAL) {
  const r = await get(p);
  check(`internal ${p} → not served`, r.status === 404 || r.status === 403, `got ${r.status}`);
}

const home = await get('/');
for (const h of ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'content-security-policy']) {
  check(`header ${h}`, home.headers.get(h), home.headers.get(h) || 'missing');
}
if (production) check('header strict-transport-security', home.headers.get('strict-transport-security'));

const contact = await (await get('/contact.html')).text?.() || '';
check('contact page uses real form handler', /forms\.js/.test(contact) && /data-inquiry="contact"/.test(contact));
check('contact page has no simulated success script', !/success\.style\.display\s*=\s*'block'/.test(contact));

const health = await get('/api/health');
let hj = null; try { hj = await health.json(); } catch (_) {}
check('/api/health responds', health.status === 200 && hj && hj.ok, `got ${health.status}`);
if (hj) check('CRM webhook configured', hj.config && hj.config.crmWebhook, JSON.stringify(hj.config));

const wrongMethod = await get('/api/inquiry');
check('GET /api/inquiry → 405', wrongMethod.status === 405, `got ${wrongMethod.status}`);
const foreign = await get('/api/inquiry', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://verify.invalid' }, body: '{}'
});
check('foreign-origin POST → 403', foreign.status === 403, `got ${foreign.status}`);

if (production && base.startsWith('https://')) {
  const r = await fetch(base.replace('https://', 'http://') + '/', { redirect: 'manual' }).catch(() => null);
  check('http → https redirect', r && [301, 302, 307, 308].includes(r.status) && (r.headers.get('location') || '').startsWith('https://'),
    r ? `${r.status} ${r.headers.get('location')}` : 'no response');
}

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  const required = r.ok || r.name !== 'CRM webhook configured' || production;
  console.log(`${r.ok ? '✓' : required ? '✗' : '!'} ${r.name}${r.ok ? '' : '  (' + r.detail + ')'}`);
}
const hardFails = results.filter((r) => !r.ok && (production || r.name !== 'CRM webhook configured')).length;
console.log(`\n${results.length - failed}/${results.length} checks passed against ${base}`);
process.exit(hardFails ? 1 : 0);
