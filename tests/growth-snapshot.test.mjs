// Contract tests for src/growth-snapshot/rubric.js (Growth Snapshot 2.0 draft).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const gs = require('../src/growth-snapshot/rubric.js');

const AT = '2026-12-05';
const ev = (observed, source = 'homepage HTML fetch') => ({ source, observed, at: AT });
const pass = (o = 'present') => ({ status: 'pass', evidence: ev(o) });
const fail = (o = 'not found') => ({ status: 'fail', evidence: ev(o) });

test('category maxima are 35/20/20/25 and check points add up exactly', () => {
  assert.deepEqual(gs.GS_CATEGORIES.map((c) => [c.id, c.max]),
    [['conversion', 35], ['trust', 20], ['local', 20], ['technical', 25]]);
  for (const c of gs.GS_CATEGORIES) {
    const sum = gs.GS_CHECKS.filter((k) => k.category === c.id).reduce((a, k) => a + k.points, 0);
    assert.equal(sum, c.max, c.id);
  }
  assert.equal(new Set(gs.GS_CHECKS.map((c) => c.id)).size, gs.GS_CHECKS.length, 'unique ids');
});

test('Phase 01 conversion check weights', () => {
  const w = Object.fromEntries(gs.GS_CHECKS.filter((c) => c.category === 'conversion').map((c) => [c.id, c.points]));
  assert.deepEqual(w, { C1: 6, C2: 5, C3: 6, C4: 9, C5: 4, C6: 2, C7: 1, C8: 2 });
  const others = Object.fromEntries(gs.GS_CHECKS.filter((c) => c.category !== 'conversion').map((c) => [c.id, c.points]));
  assert.deepEqual(others, { T1: 5, T2: 4, T3: 5, T4: 3, T5: 3, L1: 6, L2: 4, L3: 3, L4: 3, L5: 4,
    P1: 4, P2: 4, P3: 4, P4: 4, P5: 3, P6: 2, P7: 2, P8: 2 }, 'other categories unchanged for initial calibration');
});

test('detected third-party form is "present but functionally unverified" unless an authorized test is recorded', () => {
  const tp = { status: 'pass', evidence: { ...ev('Embedded third-party quote form on /contact'), formType: 'third_party' } };
  let s = gs.gsScoreSnapshot({ C4: tp });
  assert.equal(s.strengths[0].qualifier, gs.GS_FORM_UNVERIFIED);
  assert.match(gs.gsFormatSummary(s), /present but functionally unverified/);

  // Claiming it works without an authorized test does not change the wording.
  s = gs.gsScoreSnapshot({ C4: { status: 'pass', evidence: { ...tp.evidence, functional: true } } });
  assert.equal(s.strengths[0].qualifier, gs.GS_FORM_UNVERIFIED);

  // Claiming it is broken without an authorized test is rejected → unknown, no finding.
  s = gs.gsScoreSnapshot({ C4: { status: 'fail', evidence: { ...tp.evidence, functional: false } } });
  assert.equal(s.findings.length, 0);
  assert.match(s.notAssessed.find((n) => n.id === 'C4').reason, /authorized test/);

  // With an owner-authorized test recorded, the verified result is reported.
  const authorizedTest = { by: 'owner', at: '2026-12-06', reference: 'written authorization from business, test lead #1' };
  s = gs.gsScoreSnapshot({ C4: { status: 'pass', evidence: { ...tp.evidence, functional: true, authorizedTest } } });
  assert.match(s.strengths[0].qualifier, /verified by authorized test/);
  s = gs.gsScoreSnapshot({ C4: { status: 'partial', fraction: 0.5, evidence: { ...tp.evidence, functional: false, authorizedTest } } });
  assert.equal(s.findings.length, 1);
});

test('no results at all → no score, everything listed as not assessed, no findings', () => {
  const s = gs.gsScoreSnapshot({});
  assert.equal(s.score, null);
  assert.equal(s.status, 'insufficient_data');
  assert.equal(s.findings.length, 0, 'unknown is never reported as a defect');
  assert.equal(s.notAssessed.length, gs.GS_CHECKS.length);
  assert.match(gs.gsFormatSummary(s), /not enough data/);
});

test('result without evidence is treated as unknown, not as a failure', () => {
  const s = gs.gsScoreSnapshot({ C1: { status: 'fail' }, C3: { status: 'fail', evidence: { observed: 'x' } } });
  assert.equal(s.findings.length, 0);
  const c1 = s.notAssessed.find((n) => n.id === 'C1');
  assert.match(c1.reason, /evidence must include/);
});

test('revenue / loss / conversion-rate claims are rejected', () => {
  for (const text of ['Losing $4,000 a month', 'missed jobs every week', '40% of visitors leave', 'lost leads from slow site', 'conversion rate is low']) {
    assert.equal(gs.gsContainsLossClaim(text), true, text);
    const s = gs.gsScoreSnapshot({ C1: { status: 'fail', evidence: ev(text) } });
    assert.equal(s.findings.length, 0, text);
  }
  assert.equal(gs.gsContainsLossClaim('No tel: link found on homepage'), false);
});

test('not_applicable only where allowed, and removes points from the applicable total', () => {
  const s = gs.gsScoreSnapshot({ C6: { status: 'not_applicable', evidence: ev('owner confirmed no emergency service', 'owner call') },
    C1: { status: 'not_applicable', evidence: ev('n/a') } });
  assert.equal(s.applicablePoints, 98, 'C6 (2 points) removed');
  assert.ok(s.notAssessed.find((n) => n.id === 'C1').reason.includes('cannot be not_applicable'));
});

test('coverage gates: provisional and complete', () => {
  const all = Object.fromEntries(gs.GS_CHECKS.map((c) => [c.id, pass()]));
  const full = gs.gsScoreSnapshot(all);
  assert.equal(full.status, 'complete');
  assert.equal(full.score, 100);
  const partial = { ...all };
  for (const id of ['T3', 'L1', 'L4', 'P4', 'C2', 'T5']) delete partial[id]; // all manual + external checks: 26 pts
  const p = gs.gsScoreSnapshot(partial);
  assert.equal(p.assessedPoints, 74, 'automated-only coverage tops out at 74%');
  assert.equal(p.status, 'provisional');
  assert.equal(p.confirmedPoints, 74);
  assert.match(gs.gsFormatSummary(p), /74% of applicable checks assessed/);
  assert.match(gs.gsFormatSummary(p), /Not yet assessed/);
});

test('findings carry the observation and source; partial credit works', () => {
  const s = gs.gsScoreSnapshot({
    C1: fail('No tel: link in homepage HTML'),
    C4: { status: 'partial', fraction: 0.5, evidence: ev('Contact form found; no scheduling option') },
    P1: pass('https://')
  });
  assert.equal(s.findings.length, 2);
  assert.equal(s.findings[0].observed, 'No tel: link in homepage HTML');
  assert.equal(s.findings[1].pointsAvailable, 4.5);
  assert.equal(s.categories[0].earned, 4.5);
});

test('scoring is independent of the technical website score and lead score', () => {
  const src = fs.readFileSync('src/growth-snapshot/rubric.js', 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  for (const forbidden of ['Website Audits', 'Lead Score', 'computeOverallScore_', 'computeLeadScore_', 'UrlFetchApp', 'SpreadsheetApp', 'fetch(']) {
    assert.ok(!src.includes(forbidden), `rubric must not reference ${forbidden}`);
  }
});

test('target industry profiles exist and map to CRM industry values', () => {
  assert.deepEqual(Object.keys(gs.GS_INDUSTRY_PROFILES), ['hvac', 'plumbing', 'roofing']);
  const settings = fs.readFileSync('crm/CRM_Settings.gs', 'utf8');
  for (const p of Object.values(gs.GS_INDUSTRY_PROFILES)) assert.ok(settings.includes(`'${p.crmIndustry}'`), p.crmIndustry);
});

test('file runs unchanged in an Apps Script-like global scope (ES5, no module)', () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('src/growth-snapshot/rubric.js', 'utf8'), ctx);
  assert.equal(typeof ctx.gsScoreSnapshot, 'function');
  assert.equal(ctx.gsScoreSnapshot({}).score, null);
});
