/**
 * src/inquiry-core.js
 * ---------------------------------------------------------------------------
 * Platform-neutral core of the website inquiry pipeline (contact form,
 * appointment requests, newsletter sign-ups). Used by the Cloudflare Pages
 * Function at functions/api/inquiry.js and by tests/inquiry.test.mjs.
 *
 * Guarantees:
 *   - A submission is reported as successful ONLY after the CRM intake
 *     endpoint confirms it stored the record ({ ok: true }).
 *   - All validation is repeated server-side; the browser is never trusted.
 *   - Secrets come only from the runtime environment (Cloudflare secrets),
 *     never from this file or from the frontend.
 *   - No personal data is written to logs (submission id + outcome only).
 */

export const LIMITS = {
  maxBodyBytes: 16 * 1024,
  minFillMs: 2500,               // faster than this is almost certainly a bot
  maxFormAgeMs: 24 * 60 * 60 * 1000,
  rateLimit: { max: 5, windowSec: 600 },
  crmTimeoutMs: 10000,
  bookingMaxDaysAhead: 90
};

export const CONSENT = {
  version: '2026-12-05',
  marketingText:
    'I agree to receive occasional emails from Roman Creative Studio with website tips and updates. I can unsubscribe at any time.',
  processingText:
    'Information submitted through this form is used to respond to the inquiry, as described in the Privacy Policy (/privacy.html).',
  // No form on the site collects SMS/text-message consent. Marketing consent
  // above covers EMAIL only. A phone number given on a form is NOT consent to
  // text-message marketing (see docs/reconstruction/SMS-CONSENT.md).
  smsStatus: 'not_collected',
  smsNote: 'No SMS consent collected. Do not send marketing or automated text messages to this number.'
};

const ORG_TYPES = ['dentist', 'church', 'other'];
const BUDGETS = ['starter', 'growth', 'premium', 'custom', 'unsure'];
const TIME_WINDOWS = ['morning', 'midday', 'afternoon', 'flexible'];
const TYPES = ['contact', 'booking', 'newsletter'];

const DEFAULT_ORIGINS = [
  'https://romancreativestudio.co',
  'https://www.romancreativestudio.co'
];

export class InquiryError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields || undefined;
  }
}

// ── Sanitising helpers ─────────────────────────────────────────────────────

function clean(value, max) {
  if (value === undefined || value === null) return '';
  let s = String(value);
  // strip control characters except tab/newline, normalise newlines
  s = s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  s = s.trim();
  return s.length > max ? s.slice(0, max) : s;
}

function oneLine(value, max) {
  return clean(value, max).replace(/\s+/g, ' ');
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;
const PHONE_RE = /^[0-9+().\-\s]{7,25}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function truthy(v) {
  return v === true || v === 'true' || v === 'on' || v === '1' || v === 1 || v === 'yes';
}

export function isValidHttpUrl(value) {
  try {
    const u = new URL(value);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.');
  } catch (_) {
    return false;
  }
}

/** Accepts "example.com" style input and normalises it to https://example.com */
function normaliseUrl(value) {
  const v = oneLine(value, 300);
  if (!v) return '';
  const withScheme = /^https?:\/\//i.test(v) ? v : 'https://' + v;
  return isValidHttpUrl(withScheme) ? withScheme : null;
}

function isoDateOnly(d) {
  return d.toISOString().slice(0, 10);
}

// ── Validation ─────────────────────────────────────────────────────────────

/**
 * Validates and normalises a raw submission object.
 * Returns { submission } or throws InquiryError(422/400).
 * `now` is injectable for tests.
 */
export function validateSubmission(raw, now = new Date()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new InquiryError(400, 'bad_request', 'The form data could not be read. Please try again.');
  }

  // Spam traps — checked before field validation so bots learn nothing.
  if (oneLine(raw.company_website, 200)) {
    throw new InquiryError(400, 'rejected', 'Your submission could not be accepted. Please email us directly instead.');
  }
  const started = Number(raw.started_at);
  if (!Number.isFinite(started) || started <= 0) {
    throw new InquiryError(400, 'bad_request', 'The form session is invalid. Please reload the page and try again.');
  }
  const age = now.getTime() - started;
  if (age < LIMITS.minFillMs) {
    throw new InquiryError(422, 'too_fast', 'That was quick! Please review your details and submit again.');
  }
  if (age > LIMITS.maxFormAgeMs) {
    throw new InquiryError(422, 'expired', 'This form has expired. Please reload the page and submit again.');
  }

  const type = oneLine(raw.type, 20);
  if (!TYPES.includes(type)) {
    throw new InquiryError(400, 'bad_request', 'Unknown form type.');
  }

  const errors = {};
  const s = {
    type,
    firstName: oneLine(raw.firstName, 80),
    lastName: oneLine(raw.lastName, 80),
    email: oneLine(raw.email, 254).toLowerCase(),
    phone: oneLine(raw.phone, 25),
    organization: oneLine(raw.organization, 150),
    orgType: oneLine(raw.orgType, 20),
    budget: oneLine(raw.budget, 20),
    website: '',
    message: clean(raw.message, 5000),
    goal: oneLine(raw.goal, 500),
    preferredDate: oneLine(raw.preferredDate, 10),
    preferredTime: oneLine(raw.preferredTime, 20),
    timezone: oneLine(raw.timezone, 64),
    marketingConsent: truthy(raw.marketingConsent),
    sourcePage: '/'
  };

  const src = oneLine(raw.sourcePage, 200);
  if (/^\/[A-Za-z0-9/_.\-]*$/.test(src)) s.sourcePage = src;

  if (!s.email) errors.email = 'Email address is required.';
  else if (!EMAIL_RE.test(s.email)) errors.email = 'Please enter a valid email address.';

  if (s.phone && !PHONE_RE.test(s.phone)) errors.phone = 'Please enter a valid phone number.';

  if (type === 'contact') {
    if (!s.firstName) errors.firstName = 'First name is required.';
    if (!s.lastName) errors.lastName = 'Last name is required.';
    if (!s.organization) errors.organization = 'Organization name is required.';
    if (!ORG_TYPES.includes(s.orgType)) errors.orgType = 'Please choose what best describes you.';
    if (s.budget && !BUDGETS.includes(s.budget)) errors.budget = 'Please choose a budget range from the list.';
    if (s.message.length < 10) errors.message = 'Please tell us a little about your project (at least 10 characters).';
    const url = normaliseUrl(raw.website);
    if (url === null) errors.website = 'Please enter a valid website address, or leave it blank.';
    else s.website = url;
  }

  if (type === 'booking') {
    if (!s.firstName) errors.firstName = 'First name is required.';
    if (!s.organization) errors.organization = 'Business name is required.';
    if (!DATE_RE.test(s.preferredDate)) {
      errors.preferredDate = 'Please choose a preferred date.';
    } else {
      const d = new Date(s.preferredDate + 'T12:00:00Z');
      const today = isoDateOnly(new Date(now.getTime() - 14 * 3600 * 1000)); // tolerate time zones west of UTC
      const max = isoDateOnly(new Date(now.getTime() + LIMITS.bookingMaxDaysAhead * 86400000));
      if (Number.isNaN(d.getTime()) || isoDateOnly(d) !== s.preferredDate) errors.preferredDate = 'Please choose a valid date.';
      else if (s.preferredDate < today) errors.preferredDate = 'Please choose a date in the future.';
      else if (s.preferredDate > max) errors.preferredDate = `Please choose a date within the next ${LIMITS.bookingMaxDaysAhead} days.`;
      else {
        const dow = d.getUTCDay();
        if (dow === 0 || dow === 6) errors.preferredDate = 'Calls are scheduled Monday to Friday. Please choose a weekday.';
      }
    }
    if (!TIME_WINDOWS.includes(s.preferredTime)) errors.preferredTime = 'Please choose a preferred time of day.';
  }

  if (type === 'newsletter') {
    // Submitting the newsletter form is the opt-in action itself.
    s.marketingConsent = true;
  }

  if (Object.keys(errors).length) {
    throw new InquiryError(422, 'invalid', 'Please correct the highlighted fields.', errors);
  }

  // Drop fields that do not belong to this form type.
  const keep = {
    contact: ['firstName', 'lastName', 'email', 'phone', 'organization', 'orgType', 'budget', 'website', 'message'],
    booking: ['firstName', 'email', 'phone', 'organization', 'goal', 'preferredDate', 'preferredTime', 'timezone'],
    newsletter: ['email']
  }[type];
  const out = { type, sourcePage: s.sourcePage, marketingConsent: s.marketingConsent };
  for (const k of keep) out[k] = s[k];
  return out;
}

/** Adds server-side metadata: id, timestamps and the canonical consent record. */
export function buildRecord(submission, { id, now = new Date() } = {}) {
  const at = now.toISOString();
  return {
    ...submission,
    id,
    receivedAt: at,
    status: submission.type === 'booking' ? 'Appointment Requested' : 'New',
    consent: {
      version: CONSENT.version,
      processingNotice: CONSENT.processingText,
      marketing: submission.marketingConsent,
      marketingText: submission.marketingConsent ? CONSENT.marketingText : '',
      marketingChannel: 'email',
      sms: false,
      smsStatus: CONSENT.smsStatus,
      recordedAt: at
    }
  };
}

// ── Origin / environment ───────────────────────────────────────────────────

export function isAllowedOrigin(origin, env = {}) {
  if (!origin) return false;
  const configured = String(env.ALLOWED_ORIGINS || '')
    .split(',').map((o) => o.trim()).filter(Boolean);
  const list = configured.length ? configured : DEFAULT_ORIGINS;
  if (list.includes(origin)) return true;
  let host;
  try { host = new URL(origin).hostname; } catch (_) { return false; }
  // Cloudflare Pages preview deployments of this project.
  if (env.ALLOW_PREVIEW_ORIGINS !== 'false' && /(^|\.)roman-creative-studio\.pages\.dev$/.test(host)) return true;
  if (env.ALLOW_LOCALHOST === 'true' && (host === 'localhost' || host === '127.0.0.1')) return true;
  return false;
}

export function configStatus(env = {}) {
  return {
    crmWebhook: Boolean(env.CRM_WEBHOOK_URL && env.CRM_WEBHOOK_SECRET),
    turnstile: Boolean(env.TURNSTILE_SECRET_KEY),
    rateLimiter: Boolean(env.INQUIRY_RATE_LIMITER) ? 'binding' : Boolean(env.INQUIRY_KV) ? 'kv' : 'memory'
  };
}

// ── Rate limiting ──────────────────────────────────────────────────────────

const memoryBuckets = new Map();

export async function hashKey(value, salt = '') {
  const data = new TextEncoder().encode(salt + '|' + value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Returns true when the request is allowed. Prefers, in order:
 *   1. a Workers Rate Limiting binding named INQUIRY_RATE_LIMITER
 *   2. a KV namespace binding named INQUIRY_KV (fixed window)
 *   3. a per-isolate in-memory window (best effort only)
 * None of these is a hard, globally consistent limit (see
 * docs/reconstruction/RATE-LIMITING.md). If a binding errors (for example a
 * KV daily write quota is exhausted), this falls back to the in-memory
 * window instead of failing the submission, so an abuse spike cannot take
 * the form down for real visitors. Turnstile + a WAF rule are the real
 * production controls.
 */
export async function checkRateLimit(key, env = {}, nowMs = Date.now(), onError = () => {}) {
  const { max, windowSec } = LIMITS.rateLimit;
  if (env.INQUIRY_RATE_LIMITER && typeof env.INQUIRY_RATE_LIMITER.limit === 'function') {
    try {
      const { success } = await env.INQUIRY_RATE_LIMITER.limit({ key });
      return success;
    } catch (_) { onError('rate_limiter_binding'); }
  } else if (env.INQUIRY_KV) {
    const k = `rl:${key}:${Math.floor(nowMs / 1000 / windowSec)}`;
    try {
      const count = Number((await env.INQUIRY_KV.get(k)) || 0);
      if (count >= max) return false;
      await env.INQUIRY_KV.put(k, String(count + 1), { expirationTtl: windowSec * 2 });
      return true;
    } catch (_) { onError('rate_limiter_kv'); }
  }
  return memoryRateLimit(key, nowMs);
}

function memoryRateLimit(key, nowMs) {
  const { max, windowSec } = LIMITS.rateLimit;
  const k = `${key}:${Math.floor(nowMs / 1000 / windowSec)}`;
  const count = memoryBuckets.get(k) || 0;
  if (count >= max) return false;
  memoryBuckets.set(k, count + 1);
  if (memoryBuckets.size > 5000) memoryBuckets.clear();
  return true;
}

export function _resetMemoryRateLimit() { memoryBuckets.clear(); }

// ── Turnstile ──────────────────────────────────────────────────────────────

export async function verifyTurnstile(token, ip, env, fetchImpl = fetch) {
  if (!env.TURNSTILE_SECRET_KEY) {
    if (env.REQUIRE_TURNSTILE === 'true') {
      throw new InquiryError(503, 'misconfigured', 'Our form is temporarily unavailable.');
    }
    return true; // Turnstile not configured: honeypot + timing + rate limit still apply
  }
  if (!token) throw new InquiryError(400, 'captcha_missing', 'Please complete the verification check and try again.');
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: String(token).slice(0, 2048) });
  if (ip) body.set('remoteip', ip);
  let data;
  try {
    const res = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    data = await res.json();
  } catch (_) {
    throw new InquiryError(502, 'captcha_unavailable', 'We could not verify your submission right now.');
  }
  if (!data || data.success !== true) {
    throw new InquiryError(400, 'captcha_failed', 'The verification check failed. Please try again.');
  }
  return true;
}

// ── CRM delivery ───────────────────────────────────────────────────────────

export async function deliverToCrm(record, env, fetchImpl = fetch) {
  if (!env.CRM_WEBHOOK_URL || !env.CRM_WEBHOOK_SECRET) {
    throw new InquiryError(503, 'not_configured', 'Our online form is temporarily unavailable.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMITS.crmTimeoutMs);
  let res;
  try {
    // Apps Script web apps cannot read request headers, so the shared
    // secret travels in the (TLS-encrypted) body. It is never sent to browsers.
    res = await fetchImpl(env.CRM_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.CRM_WEBHOOK_SECRET, record }),
      redirect: 'follow',
      signal: controller.signal
    });
  } catch (_) {
    throw new InquiryError(502, 'crm_unreachable', 'We could not deliver your message right now.');
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try { data = await res.json(); } catch (_) { /* non-JSON reply = failure */ }
  if (!res.ok || !data || data.ok !== true) {
    throw new InquiryError(502, 'crm_rejected', 'We could not deliver your message right now.');
  }
  return data;
}

// ── Request handling ───────────────────────────────────────────────────────

const SUCCESS_MESSAGES = {
  contact: 'Thanks. Your message was received and we will reply within one business day.',
  booking:
    'Your appointment request was received. This is not a confirmed appointment yet: we will email you to confirm a specific time.',
  newsletter: 'You are on the list. We will email you when new articles are published.'
};

function json(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders
    }
  });
}

async function readBody(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > LIMITS.maxBodyBytes) throw new InquiryError(413, 'too_large', 'Your message is too long.');
  const text = await request.text();
  if (text.length > LIMITS.maxBodyBytes) throw new InquiryError(413, 'too_large', 'Your message is too long.');
  const ct = (request.headers.get('Content-Type') || '').toLowerCase();
  if (ct.includes('application/json')) {
    try { return JSON.parse(text); } catch (_) { throw new InquiryError(400, 'bad_request', 'The form data could not be read.'); }
  }
  if (ct.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(text));
  }
  throw new InquiryError(415, 'unsupported', 'Unsupported form encoding.');
}

/**
 * Full request handler. `deps` allows tests to inject fetch, clock and ids.
 */
export async function handleInquiry(request, env = {}, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const now = deps.now ? deps.now() : new Date();
  const fallbackEmail = env.CONTACT_FALLBACK_EMAIL || 'Alexander@romancreativestudio.co';
  const id = deps.id ? deps.id() : crypto.randomUUID();
  const log = deps.log || ((entry) => console.log(JSON.stringify(entry)));

  if (request.method !== 'POST') {
    return json(405, { ok: false, code: 'method_not_allowed', error: 'Use POST.' }, { Allow: 'POST' });
  }

  try {
    const origin = request.headers.get('Origin');
    if (!isAllowedOrigin(origin, env)) {
      throw new InquiryError(403, 'forbidden_origin', 'This form can only be submitted from our website.');
    }

    const ip = request.headers.get('CF-Connecting-IP') || '';
    const key = await hashKey(ip || 'unknown', env.RATE_LIMIT_SALT || 'rcs');
    const limiterError = (which) => log({ evt: 'inquiry', id, outcome: 'degraded', code: which });
    if (!(await checkRateLimit(key, env, now.getTime(), limiterError))) {
      throw new InquiryError(429, 'rate_limited', 'Too many submissions. Please wait a few minutes and try again.');
    }

    const raw = await readBody(request);
    const submission = validateSubmission(raw, now);
    await verifyTurnstile(raw['cf-turnstile-response'] || raw.turnstileToken, ip, env, fetchImpl);

    const record = buildRecord(submission, { id, now });
    const crm = await deliverToCrm(record, env, fetchImpl);

    log({ evt: 'inquiry', id, type: submission.type, outcome: 'stored', duplicate: Boolean(crm.duplicate) });
    return json(200, {
      ok: true,
      id,
      type: submission.type,
      confirmed: false,
      message: SUCCESS_MESSAGES[submission.type]
    });
  } catch (err) {
    if (!(err instanceof InquiryError)) {
      log({ evt: 'inquiry', id, outcome: 'error', code: 'internal' });
      err = new InquiryError(500, 'internal', 'Something went wrong on our side.');
    } else {
      log({ evt: 'inquiry', id, outcome: 'rejected', code: err.code });
    }
    const deliveryFailure = err.status >= 500;
    return json(err.status, {
      ok: false,
      code: err.code,
      error: deliveryFailure
        ? `${err.message} Your message was NOT sent. Please email ${fallbackEmail} instead.`
        : err.message,
      fields: err.fields,
      fallbackEmail: deliveryFailure ? fallbackEmail : undefined
    }, err.status === 429 ? { 'Retry-After': String(LIMITS.rateLimit.windowSec) } : {});
  }
}
