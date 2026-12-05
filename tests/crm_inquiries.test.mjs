// Tests crm/CRM_Inquiries.gs against a minimal Apps Script mock (vm sandbox).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SECRET = 's'.repeat(32);

function makeEnv({ secret = SECRET, notify = '', existingSheets = ['Prospects'] } = {}) {
  const sheets = {};
  const mails = [];
  const makeSheet = (name) => {
    const rows = [];
    return sheets[name] = {
      rows,
      getLastRow: () => rows.length,
      getRange: (r, c, nr, nc) => ({
        setValues(v) { v.forEach((row, i) => { rows[r - 1 + i] = row.slice(); }); return this; },
        getValues: () => rows.slice(r - 1, r - 1 + nr).map((row) => row.slice(c - 1, c - 1 + nc)),
        setFontWeight() { return this; }, setBackground() { return this; }, setFontColor() { return this; }
      }),
      appendRow: (row) => rows.push(row),
      setFrozenRows() {}
    };
  };
  existingSheets.forEach(makeSheet);
  const props = { INQUIRY_WEBHOOK_SECRET: secret, INQUIRY_NOTIFY_EMAIL: notify };
  const ctx = {
    console: { error() {}, warn() {}, log() {} },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => makeSheet(n) }),
      flush() {}
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (t) => ({ text: t, setMimeType() { return this; } })
    },
    MailApp: { sendEmail: (m) => mails.push(m) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('crm/CRM_Inquiries.gs', 'utf8'), ctx);
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  return { ctx, sheets, mails, post };
}

const record = (o = {}) => ({
  id: 'abcd1234-0000-4000-8000-000000000001', type: 'contact', status: 'New',
  receivedAt: '2026-12-07T15:00:00.000Z', firstName: 'Jane', lastName: 'Smith',
  email: 'jane@example.com', phone: '(863) 555-0100', organization: 'Bright Smile', orgType: 'dentist',
  message: 'Hello there, new site please', sourcePage: '/contact.html',
  consent: { marketing: true, marketingText: 'I agree…', version: '2026-12-05', recordedAt: '2026-12-07T15:00:00.000Z' },
  ...o
});

test('valid record is appended to a new Inquiries sheet with headers', () => {
  const { sheets, post } = makeEnv();
  assert.deepEqual(post({ secret: SECRET, record: record() }), { ok: true, id: record().id, duplicate: false });
  const rows = sheets.Inquiries.rows;
  assert.equal(rows[0][1], 'Submission ID');
  assert.equal(rows.length, 2);
  assert.equal(rows[1][6], 'jane@example.com');
  assert.equal(rows[1][16], 'Yes');
  assert.equal(sheets.Prospects.rows.length, 0, 'Prospects untouched');
  assert.equal(rows[0][22], 'SMS Consent');
  assert.equal(rows[1][22], 'No (not collected)');
});

test('wrong / missing secret rejected; unconfigured secret rejected', () => {
  assert.equal(makeEnv().post({ secret: 'nope', record: record() }).ok, false);
  assert.equal(makeEnv().post({ record: record() }).error, 'unauthorized');
  assert.equal(makeEnv({ secret: 'short' }).post({ secret: 'short', record: record() }).error, 'not_configured');
});

test('duplicate submission id is acknowledged without a second row', () => {
  const { sheets, post } = makeEnv();
  post({ secret: SECRET, record: record() });
  assert.equal(post({ secret: SECRET, record: record() }).duplicate, true);
  assert.equal(sheets.Inquiries.rows.length, 2);
});

test('formula injection neutralised', () => {
  const { sheets, post } = makeEnv();
  post({ secret: SECRET, record: record({ firstName: '=HYPERLINK("x")', organization: '+1' }) });
  assert.equal(sheets.Inquiries.rows[1][4], `'=HYPERLINK("x")`);
  assert.equal(sheets.Inquiries.rows[1][8], `'+1`);
});

test('invalid records rejected', () => {
  const { post } = makeEnv();
  assert.equal(post({ secret: SECRET, record: record({ type: 'x' }) }).ok, false);
  assert.equal(post({ secret: SECRET, record: record({ email: 'bad' }) }).ok, false);
  assert.equal(post({ secret: SECRET, record: record({ id: 'bad id!' }) }).ok, false);
});

test('owner notification only when configured, only to owner; booking flagged unconfirmed', () => {
  const quiet = makeEnv();
  quiet.post({ secret: SECRET, record: record() });
  assert.equal(quiet.mails.length, 0);
  const env = makeEnv({ notify: 'owner@example.com' });
  env.post({ secret: SECRET, record: record({ type: 'booking', preferredDate: '2026-12-09', preferredTime: 'morning', goal: 'More bookings' }) });
  assert.equal(env.mails.length, 1);
  assert.equal(env.mails[0].to, 'owner@example.com');
  assert.match(env.mails[0].subject, /unconfirmed/);
  assert.match(env.mails[0].body, /no SMS consent/);
});

test('malformed body never throws', () => {
  const { ctx } = makeEnv();
  assert.equal(JSON.parse(ctx.doPost({ postData: { contents: '{' } }).text).ok, false);
  assert.equal(JSON.parse(ctx.doPost(undefined).text).ok, false);
});
