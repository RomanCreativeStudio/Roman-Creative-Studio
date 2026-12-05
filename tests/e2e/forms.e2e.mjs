// End-to-end tests: real browser + real middleware/function code via scripts/dev-server.mjs.
// Run: node --test tests/e2e/   (requires Playwright + Chromium)
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const PORT = 8790 + Math.floor(Math.random() * 100);
const BASE = `http://localhost:${PORT}`;
let server, browser, ipCounter = 1;

test.before(async () => {
  server = spawn(process.execPath, ['scripts/dev-server.mjs', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => { if (String(d).includes('dev server')) resolve(); });
    server.on('exit', reject);
  });
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});
test.after(async () => { await browser?.close(); server?.kill(); });

async function setMode(mode) { await fetch(`${BASE}/__fake_crm/mode`, { method: 'POST', body: mode }); }
async function records() { return (await fetch(`${BASE}/__fake_crm/records`)).json(); }
async function newPage(opts = {}) {
  const ctx = await browser.newContext({ ...opts, extraHTTPHeaders: { 'x-test-client-ip': `10.0.0.${ipCounter++}` } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page._errors = errors;
  return page;
}

async function fillContact(page) {
  await page.fill('#first-name', 'Jane');
  await page.fill('#last-name', 'Smith');
  await page.fill('#email', 'jane@example.com');
  await page.fill('#organization', 'Bright Smile Dental');
  await page.selectOption('#type', 'dentist');
  await page.fill('#current-site', 'brightsmile.example');
  await page.fill('#message', 'Our website is slow and we want more bookings.');
}

test('contact: success shown only after CRM stores the record', async () => {
  await setMode('ok');
  const before = (await records()).length;
  const page = await newPage();
  await page.goto(`${BASE}/contact.html`);
  await fillContact(page);
  await page.check('#newsletter');
  await page.waitForTimeout(2700);
  await page.click('#contact-form [type="submit"]');
  await page.waitForSelector('#form-success:not([hidden])');
  assert.equal(await page.isHidden('#contact-form'), true);
  const recs = await records();
  assert.equal(recs.length, before + 1);
  const r = recs.at(-1);
  assert.equal(r.type, 'contact');
  assert.equal(r.website, 'https://brightsmile.example');
  assert.equal(r.consent.marketing, true);
  assert.deepEqual(page._errors, []);
});

for (const mode of ['fail', 'down']) {
  test(`contact: CRM ${mode} → error shown, no success, input kept`, async () => {
    await setMode(mode);
    const page = await newPage();
    await page.goto(`${BASE}/contact.html`);
    await fillContact(page);
    await page.waitForTimeout(2700);
    await page.click('#contact-form [type="submit"]');
    await page.waitForSelector('.form-status--error');
    assert.match(await page.textContent('.form-status'), /NOT sent/);
    assert.equal(await page.isHidden('#form-success'), true);
    assert.equal(await page.inputValue('#first-name'), 'Jane');
    assert.equal(await page.isEnabled('#contact-form [type="submit"]'), true);
    await setMode('ok');
  });
}

test('contact: client validation blocks empty submit without a request', async () => {
  const page = await newPage();
  let posted = false;
  page.on('request', (r) => { if (r.url().includes('/api/inquiry')) posted = true; });
  await page.goto(`${BASE}/contact.html`);
  await page.click('#contact-form [type="submit"]');
  assert.equal(await page.getAttribute('#first-name', 'aria-invalid'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'first-name');
  assert.equal(posted, false);
});

test('contact: too-fast submission is refused honestly', async () => {
  await setMode('ok');
  const page = await newPage();
  await page.goto(`${BASE}/contact.html`);
  await fillContact(page);
  await page.evaluate(() => document.getElementById('contact-form').setAttribute('data-started-at', String(Date.now())));
  await page.click('#contact-form [type="submit"]');
  await page.waitForSelector('.form-status--error');
  assert.equal(await page.isHidden('#form-success'), true);
});

test('booking: request recorded, confirmation says not yet confirmed', async () => {
  await setMode('ok');
  const page = await newPage();
  await page.goto(`${BASE}/book.html`);
  const date = await page.evaluate(() => {
    const d = new Date(); d.setDate(d.getDate() + 3);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  });
  await page.fill('#book-first', 'Jane');
  await page.fill('#book-email', 'jane@example.com');
  await page.fill('#book-org', 'Grace Church');
  await page.fill('#book-date', date);
  await page.selectOption('#book-time', 'afternoon');
  await page.waitForTimeout(2700);
  await page.click('#book-form [type="submit"]');
  await page.waitForSelector('#book-success:not([hidden])');
  assert.match(await page.textContent('#book-success'), /not a confirmed appointment/i);
  const r = (await records()).at(-1);
  assert.equal(r.type, 'booking');
  assert.equal(r.status, 'Appointment Requested');
  assert.equal(r.preferredDate, date);
  assert.ok(r.timezone);
  assert.deepEqual(page._errors, []);
});

test('booking: weekend date rejected client-side', async () => {
  const page = await newPage();
  await page.goto(`${BASE}/book.html`);
  const sat = await page.evaluate(() => {
    const d = new Date(); d.setDate(d.getDate() + 2);
    while (d.getDay() !== 6) d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  });
  await page.fill('#book-date', sat);
  await page.click('#book-form [type="submit"]');
  assert.match(await page.textContent('#book-date-error'), /Monday to Friday/);
});

test('newsletter: sign-up recorded with consent', async () => {
  await setMode('ok');
  const page = await newPage();
  await page.goto(`${BASE}/blog.html`);
  await page.fill('#blog-email', 'reader@example.com');
  await page.waitForTimeout(2700);
  await page.click('#blog-signup [type="submit"]');
  await page.waitForSelector('#signup-success:not([hidden])');
  const r = (await records()).at(-1);
  assert.equal(r.type, 'newsletter');
  assert.equal(r.consent.marketing, true);
});

test('internal files are not served', async () => {
  for (const p of ['/outreach/prospects.csv', '/agency/README.md', '/crm/Code.gs', '/README.md', '/assets/brand/invoice-template.html']) {
    const res = await fetch(BASE + p);
    assert.equal(res.status, 404, p);
  }
});

test('mobile: navigation drawer opens and closes; no horizontal overflow on key pages', async () => {
  const page = await newPage({ ...devices['iPhone 13'] });
  for (const p of ['/', '/contact.html', '/book.html', '/pricing.html', '/services/dentist-websites.html']) {
    await page.goto(BASE + p);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `${p} overflows by ${overflow}px`);
  }
  await page.goto(BASE + '/');
  await page.click('.nav-hamburger');
  assert.equal(await page.getAttribute('.nav-hamburger', 'aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await page.getAttribute('.nav-hamburger', 'aria-expanded'), 'false');
});
