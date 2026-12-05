// Tests crm/CRM_Suppression.gs together with the real CRM_Builder.gs and
// CRM_Import.gs, in a vm sandbox with a minimal Sheets mock.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const CRM_FILES = ['crm/CRM_Builder.gs', 'crm/CRM_Import.gs', 'crm/CRM_Suppression.gs'];

function makeSheet(name, rows = []) {
  const data = rows.map((r) => r.slice());
  return {
    name, data,
    getLastRow: () => data.length,
    getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (data[r - 1 + i] || [])[c - 1 + j] ?? '')),
      setValues(v) { v.forEach((row, i) => { const t = data[r - 1 + i] || (data[r - 1 + i] = []); row.forEach((x, j) => { t[c - 1 + j] = x; }); }); return this; },
      setFontWeight() { return this; }, setBackground() { return this; }, setFontColor() { return this; }
    }),
    setFrozenRows() {}
  };
}

function load({ prospects = [], suppression = null, props = {} } = {}) {
  const sheets = {};
  const ctx = { console, Logger: { log() {} } };
  vm.createContext(ctx);
  for (const f of CRM_FILES) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
  const headers = vm.runInContext("SHEET_DEFS.find(function (d) { return d.name === 'Prospects'; }).headers", ctx);
  const toRow = (o) => headers.map((h) => o[h] ?? '');
  sheets.Prospects = makeSheet('Prospects', [headers, ...prospects.map(toRow)]);
  if (suppression) sheets['Suppression List'] = makeSheet('Suppression List', suppression);
  Object.assign(ctx, {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n)) })
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null }) },
    applyBasicFilter_() {}, autoResizeColumns_() {}
  });
  return { ctx, sheets, headers, rowsOf: () => sheets.Prospects.data.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i]]))) };
}

const CSV_HEADER = 'Business Name,Industry,City,Website,Owner/Contact,Email,Phone';
const csv = (...lines) => [CSV_HEADER, ...lines].join('\n');

test('archived prospect is not re-imported even with a differently written website', () => {
  const env = load({ prospects: [{ Business: 'Chen Dental', City: 'Sebring', Website: 'chendental.com', Status: 'Archived', 'Archived Date': '2026-11-01' }] });
  const res = env.ctx.importProspectsFromCsv_(csv('"Chen Dental, PLLC",Dentists,Sebring,https://www.chendental.com/,,,'));
  assert.equal(res.imported, 0);
  assert.equal(res.suppressed, 1);
  assert.equal(env.rowsOf().length, 1);
});

test('Do Not Contact matched by phone or email', () => {
  const env = load({ prospects: [{ Business: 'Acme Roofing', City: 'Avon Park', Phone: '(863) 555-0101', Email: 'hi@acme.example', Status: 'Do Not Contact' }] });
  const res = env.ctx.importProspectsFromCsv_(csv(
    'Acme Roofing & Repair,Home Services,Sebring,acmeroof.example,,,+1 863-555-0101',
    'Totally Different Name,Home Services,Lake Placid,other.example,,HI@ACME.EXAMPLE,'
  ));
  assert.equal(res.imported, 0);
  assert.equal(res.suppressed, 2);
});

test('closed statuses are protected; active prospects are plain duplicates', () => {
  const env = load({ prospects: [
    { Business: 'Lost Co', City: 'X', Website: 'lost.example', Status: 'Closed — Lost' },
    { Business: 'Nope Co', City: 'X', Website: 'nope.example', Status: 'Closed — Not Interested' },
    { Business: 'Active Co', City: 'X', Website: 'active.example', Status: 'Contacted' }
  ] });
  const res = env.ctx.importProspectsFromCsv_(csv(
    'Lost Co,,X,http://lost.example,,,', 'Nope Co,,X,nope.example/contact,,,', 'Active Co,,X,www.active.example,,,'
  ));
  assert.equal(res.imported, 0);
  assert.equal(res.suppressed, 2);
  assert.equal(res.skipped, 3);
});

test('protected prospects are recorded in the Suppression List and stay blocked after row deletion', () => {
  const env = load({ prospects: [{ Business: 'Grace Church', City: 'Sebring', Website: 'grace.example', Status: 'Archived' }] });
  env.ctx.importProspectsFromCsv_(csv());
  env.ctx.importProspectsFromCsv_(csv('Someone New,,Sebring,new.example,,,'));
  const supp = env.sheets['Suppression List'].data;
  assert.equal(supp[0][1], 'Business');
  assert.equal(supp.length, 2, 'one suppression row, not duplicated on the second import');
  assert.equal(supp[1][3], 'grace.example');
  // Owner deletes the archived row from Prospects:
  env.sheets.Prospects.data.splice(1, 1);
  const res = env.ctx.importProspectsFromCsv_(csv('Grace Church,,Sebring,https://grace.example,,,'));
  assert.equal(res.imported, 0);
  assert.equal(res.suppressed, 1);
});

test('manually added Suppression List rows (e.g. phone opt-out) are honoured', () => {
  const env = load({ suppression: [
    ['Added', 'Business', 'City', 'Website Domain', 'Email', 'Phone', 'Reason', 'Source'],
    ['2026-12-01', '', '', '', '', '8635550199', 'Asked not to be contacted', 'Owner']
  ] });
  const res = env.ctx.importProspectsFromCsv_(csv('Fresh Biz,,Sebring,fresh.example,,,863.555.0199'));
  assert.equal(res.imported, 0);
  assert.equal(res.suppressed, 1);
});

test('genuinely new prospects still import; same-name businesses in other cities are distinct', () => {
  const env = load({ prospects: [{ Business: 'First Baptist Church', City: 'Sebring', Status: 'Archived' }] });
  const res = env.ctx.importProspectsFromCsv_(csv(
    'First Baptist Church,Churches,Avon Park,fbcap.example,,,',
    'Brand New Dental,Dentists,Sebring,brandnew.example,,,',
    'Brand New Dental,Dentists,Sebring,https://brandnew.example,,,'
  ));
  assert.equal(res.imported, 2, 'in-batch duplicate skipped');
  assert.equal(res.suppressed, 0);
});

test('shared contact email/phone does not make two organisations duplicates', () => {
  const env = load({ prospects: [{ Business: 'Church A', City: 'Lake Placid', Website: 'a.example', Email: 'pastor@x.example', Status: 'New' }] });
  const res = env.ctx.importProspectsFromCsv_(csv('Church B,,Lake Placid,b.example,,pastor@x.example,'));
  assert.equal(res.imported, 1);
});

test('read-only reconciliation writes nothing', () => {
  const env = load({ prospects: [
    { Business: 'In Crm', City: 'X', Website: 'in.example', Status: 'New' },
    { Business: 'Gone', City: 'X', Website: 'gone.example', Status: 'Do Not Contact' }
  ] });
  const report = env.ctx.reconcileProspectsCsv_(csv('In Crm,,X,in.example,,,', 'Gone,,X,gone.example,,,', 'Missing Biz,,X,missing.example,,,'));
  assert.deepEqual({ ...report, missingBusinesses: [...report.missingBusinesses] },
    { ok: true, csvRows: 3, inCrm: 1, suppressed: 1, missing: 1, missingBusinesses: ['Missing Biz'] });
  assert.equal(env.sheets['Suppression List'], undefined, 'no sheet created');
  assert.equal(env.rowsOf().length, 2);
});

test('sync off switch', () => {
  assert.equal(load({ props: { PROSPECT_SYNC_DISABLED: 'true' } }).ctx.isProspectSyncDisabled_(), true);
  assert.equal(load().ctx.isProspectSyncDisabled_(), false);
});

test('current outreach/prospects.csv imports cleanly into an empty CRM, then fully dedupes', () => {
  const env = load();
  const text = fs.readFileSync('outreach/prospects.csv', 'utf8');
  const first = env.ctx.importProspectsFromCsv_(text);
  assert.equal(first.imported, 40, 'every row, including two churches that share one contact email');
  const second = env.ctx.importProspectsFromCsv_(text);
  assert.equal(second.imported, 0);
});
