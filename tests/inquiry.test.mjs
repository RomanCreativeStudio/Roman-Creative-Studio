// Unit tests for src/inquiry-core.js — run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateSubmission, handleInquiry, isAllowedOrigin, checkRateLimit,
  _resetMemoryRateLimit, InquiryError, CONSENT
} from '../src/inquiry-core.js';

const NOW = new Date('2026-12-07T15:00:00Z'); // a Monday
const started = NOW.getTime() - 30000;
const ENV = { CRM_WEBHOOK_URL: 'https://crm.example/exec', CRM_WEBHOOK_SECRET: 'x'.repeat(32) };

const contact = (o = {}) => ({
  type: 'contact', started_at: started, firstName: 'Jane', lastName: 'Smith',
  email: 'Jane@Example.com', organization: 'Bright Smile', orgType: 'dentist',
  message: 'We need a new website please.', sourcePage: '/contact.html', ...o
});
const booking = (o = {}) => ({
  type: 'booking', started_at: started, firstName: 'Jane', email: 'jane@example.com',
  organization: 'Bright Smile', preferredDate: '2026-12-09', preferredTime: 'morning', ...o
});

function req(body, { origin = 'https://romancreativestudio.co', ip = '203.0.113.9', method = 'POST', ct = 'application/json' } = {}) {
  return new Request('https://romancreativestudio.co/api/inquiry', {
    method,
    headers: { 'Content-Type': ct, Origin: origin, 'CF-Connecting-IP': ip },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
  });
}

function crmFetch(reply, calls = []) {
  return async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply.body), { status: reply.status || 200 });
  };
}

const deps = (fetchImpl) => ({ fetch: fetchImpl, now: () => NOW, id: () => 'test-id-1234', log: () => {} });

test.beforeEach(() => _resetMemoryRateLimit());

// ── validation ──
test('valid contact submission is normalised', () => {
  const s = validateSubmission(contact({ website: 'example.com' }), NOW);
  assert.equal(s.email, 'jane@example.com');
  assert.equal(s.website, 'https://example.com');
  assert.equal(s.marketingConsent, false);
  assert.equal(s.preferredDate, undefined, 'booking-only fields dropped');
});

test('missing required contact fields are reported per field', () => {
  try { validateSubmission(contact({ firstName: '', email: 'bad', orgType: 'x', message: 'hi' }), NOW); assert.fail(); }
  catch (e) {
    assert.ok(e instanceof InquiryError);
    assert.equal(e.status, 422);
    assert.deepEqual(Object.keys(e.fields).sort(), ['email', 'firstName', 'message', 'orgType']);
  }
});

test('honeypot, too-fast and expired submissions are rejected', () => {
  assert.throws(() => validateSubmission(contact({ company_website: 'spam' }), NOW), { code: 'rejected' });
  assert.throws(() => validateSubmission(contact({ started_at: NOW.getTime() - 500 }), NOW), { code: 'too_fast' });
  assert.throws(() => validateSubmission(contact({ started_at: NOW.getTime() - 2 * 86400000 }), NOW), { code: 'expired' });
  assert.throws(() => validateSubmission(contact({ started_at: undefined }), NOW), { code: 'bad_request' });
});

test('booking requires a future weekday within 90 days and a time window', () => {
  assert.equal(validateSubmission(booking(), NOW).preferredTime, 'morning');
  assert.throws(() => validateSubmission(booking({ preferredDate: '2026-12-01' }), NOW), (e) => Boolean(e.fields.preferredDate));
  assert.throws(() => validateSubmission(booking({ preferredDate: '2026-12-12' }), NOW), (e) => /weekday/.test(e.fields.preferredDate));
  assert.throws(() => validateSubmission(booking({ preferredDate: '2027-06-01' }), NOW), (e) => Boolean(e.fields.preferredDate));
  assert.throws(() => validateSubmission(booking({ preferredDate: '2026-02-30' }), NOW), (e) => Boolean(e.fields.preferredDate));
  assert.throws(() => validateSubmission(booking({ preferredTime: 'midnight' }), NOW), (e) => Boolean(e.fields.preferredTime));
});

test('newsletter sign-up records explicit marketing consent', () => {
  const s = validateSubmission({ type: 'newsletter', started_at: started, email: 'a@b.co' }, NOW);
  assert.deepEqual(s, { type: 'newsletter', sourcePage: '/', marketingConsent: true, email: 'a@b.co' });
});

test('control characters stripped and lengths capped', () => {
  const s = validateSubmission(contact({ firstName: 'Ja\u0000ne', message: 'x'.repeat(9000) }), NOW);
  assert.equal(s.firstName, 'Jane');
  assert.equal(s.message.length, 5000);
});

test('origin allowlist', () => {
  assert.ok(isAllowedOrigin('https://romancreativestudio.co'));
  assert.ok(isAllowedOrigin('https://abc123.roman-creative-studio.pages.dev'));
  assert.ok(!isAllowedOrigin('https://evil.example'));
  assert.ok(!isAllowedOrigin('https://roman-creative-studio.pages.dev.evil.example'));
  assert.ok(!isAllowedOrigin(null));
  assert.ok(!isAllowedOrigin('http://localhost:8788'));
  assert.ok(isAllowedOrigin('http://localhost:8788', { ALLOW_LOCALHOST: 'true' }));
});

// ── handler ──
test('success only when CRM confirms storage; consent record attached', async () => {
  const calls = [];
  const res = await handleInquiry(req(contact({ marketingConsent: true })), ENV, deps(crmFetch({ body: { ok: true, id: 'test-id-1234' } }, calls)));
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.secret, ENV.CRM_WEBHOOK_SECRET);
  assert.equal(calls[0].body.record.consent.marketing, true);
  assert.equal(calls[0].body.record.consent.marketingText, CONSENT.marketingText);
  assert.equal(calls[0].body.record.consent.version, CONSENT.version);
  assert.equal(calls[0].body.record.consent.marketingChannel, 'email');
  assert.equal(calls[0].body.record.consent.sms, false, 'email marketing consent never implies SMS consent');
  assert.ok(!JSON.stringify(data).includes(ENV.CRM_WEBHOOK_SECRET), 'secret never returned to browser');
});

test('booking success says request is not yet confirmed', async () => {
  const res = await handleInquiry(req(booking()), ENV, deps(crmFetch({ body: { ok: true } })));
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.confirmed, false);
  assert.match(data.message, /not a confirmed appointment/);
});

for (const [name, reply] of [
  ['CRM HTTP 500', { status: 500, body: { ok: false } }],
  ['CRM ok:false', { status: 200, body: { ok: false, error: 'unauthorized' } }],
  ['CRM non-JSON', { status: 200, body: undefined }],
  ['CRM network error', new Error('down')]
]) {
  test(`no false success: ${name}`, async () => {
    const res = await handleInquiry(req(contact()), ENV, deps(crmFetch(reply)));
    const data = await res.json();
    assert.equal(res.status, 502);
    assert.equal(data.ok, false);
    assert.match(data.error, /NOT sent/);
    assert.ok(data.fallbackEmail);
  });
}

test('not configured → 503 with honest message, no CRM call', async () => {
  const calls = [];
  const res = await handleInquiry(req(contact()), {}, deps(crmFetch({ body: { ok: true } }, calls)));
  assert.equal(res.status, 503);
  assert.equal(calls.length, 0);
  assert.match((await res.json()).error, /NOT sent/);
});

test('foreign origin, wrong method, bad encoding, oversize', async () => {
  const f = crmFetch({ body: { ok: true } });
  assert.equal((await handleInquiry(req(contact(), { origin: 'https://evil.example' }), ENV, deps(f))).status, 403);
  assert.equal((await handleInquiry(req(null, { method: 'GET' }), ENV, deps(f))).status, 405);
  assert.equal((await handleInquiry(req('x', { ct: 'text/plain' }), ENV, deps(f))).status, 415);
  assert.equal((await handleInquiry(req('{bad', {}), ENV, deps(f))).status, 400);
  assert.equal((await handleInquiry(req(contact({ message: 'x'.repeat(20000) })), ENV, deps(f))).status, 413);
});

test('url-encoded bodies are accepted (no-JS fallback)', async () => {
  const body = new URLSearchParams({ ...contact(), started_at: String(started) }).toString();
  const res = await handleInquiry(req(body, { ct: 'application/x-www-form-urlencoded' }), ENV, deps(crmFetch({ body: { ok: true } })));
  assert.equal(res.status, 200);
});

test('rate limit: 6th request in window from same IP → 429', async () => {
  const f = crmFetch({ body: { ok: true } });
  for (let i = 0; i < 5; i++) assert.equal((await handleInquiry(req(contact()), ENV, deps(f))).status, 200);
  const res = await handleInquiry(req(contact()), ENV, deps(f));
  assert.equal(res.status, 429);
  assert.ok(res.headers.get('Retry-After'));
  assert.equal((await handleInquiry(req(contact(), { ip: '198.51.100.1' }), ENV, deps(f))).status, 200);
});

test('rate limit uses Workers binding / KV when bound', async () => {
  let n = 0;
  assert.equal(await checkRateLimit('k', { INQUIRY_RATE_LIMITER: { limit: async () => ({ success: ++n < 2 }) } }), true);
  assert.equal(await checkRateLimit('k', { INQUIRY_RATE_LIMITER: { limit: async () => ({ success: ++n < 2 }) } }), false);
  const store = new Map();
  const kv = { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v) };
  for (let i = 0; i < 5; i++) assert.equal(await checkRateLimit('k', { INQUIRY_KV: kv }, 1000), true);
  assert.equal(await checkRateLimit('k', { INQUIRY_KV: kv }, 1000), false);
});

test('rate limiter errors degrade to the in-memory window instead of failing submissions', async () => {
  const errors = [];
  const brokenKv = { get: async () => { throw new Error('quota'); }, put: async () => { throw new Error('quota'); } };
  assert.equal(await checkRateLimit('k2', { INQUIRY_KV: brokenKv }, 1000, (e) => errors.push(e)), true);
  const brokenBinding = { limit: async () => { throw new Error('down'); } };
  assert.equal(await checkRateLimit('k3', { INQUIRY_RATE_LIMITER: brokenBinding }, 1000, (e) => errors.push(e)), true);
  assert.deepEqual(errors, ['rate_limiter_kv', 'rate_limiter_binding']);
  for (let i = 0; i < 4; i++) await checkRateLimit('k2', { INQUIRY_KV: brokenKv }, 1000);
  assert.equal(await checkRateLimit('k2', { INQUIRY_KV: brokenKv }, 1000), false, 'memory window still limits');
  const res = await handleInquiry(req(contact()), { ...ENV, INQUIRY_KV: brokenKv }, deps(crmFetch({ body: { ok: true } })));
  assert.equal(res.status, 200, 'form keeps working when KV is unavailable');
});

test('Turnstile enforced when secret configured', async () => {
  const env = { ...ENV, TURNSTILE_SECRET_KEY: 'ts' };
  const f = async (url, init) => {
    if (url.includes('turnstile')) return new Response(JSON.stringify({ success: init.body.get('response') === 'good' }));
    return new Response(JSON.stringify({ ok: true }));
  };
  assert.equal((await handleInquiry(req(contact()), env, deps(f))).status, 400);
  assert.equal((await handleInquiry(req(contact({ turnstileToken: 'bad' })), env, deps(f))).status, 400);
  assert.equal((await handleInquiry(req(contact({ turnstileToken: 'good' })), env, deps(f))).status, 200);
  assert.equal((await handleInquiry(req(contact()), { ...ENV, REQUIRE_TURNSTILE: 'true' }, deps(f))).status, 503);
});
