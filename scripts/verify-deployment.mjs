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
 */
const base = (process.argv[2] || '').replace(/\/$/, '');
const production = process.argv.includes('--production');
if (!/^https?:\/\//.test(base)) {
  console.error('Usage: node scripts/verify-deployment.mjs <base-url> [--production]');
  process.exit(2);
}

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

async function get(path, init) {
  try { return await fetch(base + path, { redirect: 'manual', ...init }); }
  catch (e) { return { status: 0, headers: new Headers(), text: async () => '', json: async () => null, error: e.message }; }
}

const PUBLIC = ['/', '/about.html', '/pricing.html', '/portfolio.html', '/process.html', '/contact.html',
  '/book.html', '/blog.html', '/privacy.html', '/terms.html', '/services/dentist-websites.html',
  '/services/church-websites.html', '/resources/local-seo-guide.html', '/portfolio/bouquetscl.html',
  '/assets/js/main.js', '/assets/js/forms.js', '/assets/css/components.css', '/sitemap.xml', '/robots.txt'];
const INTERNAL = ['/outreach/prospects.csv', '/outreach/lead-tracker.csv', '/agency/README.md', '/crm/Code.gs',
  '/crm/CRM_Inquiries.gs', '/docs/AuditReport.md', '/README.md', '/ROADMAP.md', '/design-system.html',
  '/assets/brand/invoice-template.html', '/assets/brand/proposal-template.html', '/src/inquiry-core.js',
  '/functions/api/inquiry.js', '/.github/workflows/ci.yml', '/package.json'];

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
