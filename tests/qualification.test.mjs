// Contract tests for src/growth-snapshot/qualification.js (Phase 01 decisions).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const qs = require('../src/growth-snapshot/qualification.js');

const AT = '2026-12-05';
const ev = (observed, method = 'manual', source = 'manual research') => ({ source, observed, at: AT, method });
const full = () => ({
  industry: { industry: 'HVAC', evidence: ev('CRM Industry = HVAC', 'crm_field', 'CRM Prospects') },
  geography: { tier: 'highlands_county', evidence: ev('Address in Sebring, Highlands County', 'crm_field', 'CRM City') },
  website: { status: 'pass', evidence: ev('Owns domain; WordPress site they can edit') },
  maturity: { genuineReviewCount: 41, reviewsManuallyChecked: true, yearsInBusiness: 6, evidence: ev('GBP: 41 reviews, est. 2019 on site', 'manual', 'Google Business Profile (manual)') },
  commercialValue: { status: 'pass', evidence: ev('Offers AC system replacement and 24/7 emergency service') },
  financial: { status: 'pass', evidence: ev('Owner said a $1,500–$3,000 website budget is approved', 'prospect_stated', 'discovery call 2026-12-04') },
  growth: { status: 'pass', evidence: ev('Owner says they want more install jobs and hired a second tech', 'prospect_stated', 'discovery call') },
  decisionMaker: { status: 'pass', evidence: ev('Owner Jane D., direct mobile listed in CRM', 'crm_field', 'CRM Contact/Phone') }
});

test('Phase 01 weights: 15/5/10/15/15/15/15/10 = 100', () => {
  assert.deepEqual(Object.fromEntries(qs.QS_CRITERIA.map((c) => [c.key, c.points])), {
    industry: 15, geography: 5, website: 10, maturity: 15, commercialValue: 15, financial: 15, growth: 15, decisionMaker: 10 });
  assert.equal(qs.QS_CRITERIA.reduce((a, c) => a + c.points, 0), 100);
});

test('fully evidenced ideal prospect scores 100, complete', () => {
  const q = qs.qsScoreProspect({ status: 'New' }, full());
  assert.equal(q.status, 'complete');
  assert.equal(q.score, 100);
});

test('suppression is a hard gate (same statuses as CRM_Suppression.gs)', () => {
  const supp = fs.readFileSync('crm/CRM_Suppression.gs', 'utf8');
  for (const s of qs.QS_SUPPRESSED_STATUSES) assert.ok(supp.includes(`'${s}'`), s);
  for (const p of [{ status: 'Do Not Contact' }, { status: 'Archived' }, { status: 'Closed — Lost' }, { archivedDate: '2026-11-01' }, { onSuppressionList: true }]) {
    const q = qs.qsScoreProspect(p, full());
    assert.equal(q.status, 'excluded');
    assert.equal(q.score, null);
    assert.match(qs.qsFormatSummary(q), /EXCLUDED/);
  }
});

test('unknown financial information stays unknown; never inferred from appearance or review count', () => {
  const inferred = [
    ev('180 Google reviews so they can afford it', 'external_data', 'Google Business Profile'),
    ev('Large fleet of new trucks and a modern office', 'manual', 'site photos'),
    ev('Polished website suggests healthy budget', 'manual', 'website'),
    ev('Probably $2M revenue based on industry averages', 'owner_documented', 'estimate'),
    ev('Budget seems fine', 'automated_heuristic', 'AI research (Gemini)')
  ];
  for (const e of inferred) {
    const q = qs.qsScoreProspect({}, { ...full(), financial: { status: 'pass', evidence: e } });
    const f = q.criteria.find((c) => c.key === 'financial');
    assert.equal(f.status, 'unknown', e.observed);
    assert.equal(f.earned, null);
  }
  const none = qs.qsScoreProspect({}, { ...full(), financial: undefined });
  assert.equal(none.criteria.find((c) => c.key === 'financial').status, 'unknown');
  assert.equal(none.status, 'provisional', '85% researched');
  assert.equal(none.score, 100, 'unknown lowers coverage, not the score');
});

test('revenue estimates are rejected in every criterion', () => {
  const q = qs.qsScoreProspect({}, { ...full(), commercialValue: { status: 'pass', evidence: ev('Makes $40k a month from installs') } });
  assert.equal(q.criteria.find((c) => c.key === 'commercialValue').status, 'unknown');
});

test('geography is a preference, never an exclusion', () => {
  const pts = {};
  for (const tier of Object.keys(qs.QS_GEO_TIERS)) {
    const q = qs.qsScoreProspect({}, { ...full(), geography: { tier, evidence: ev('location ' + tier, 'crm_field') } });
    assert.notEqual(q.status, 'excluded');
    assert.notEqual(q.score, null);
    pts[tier] = q.criteria.find((c) => c.key === 'geography').earned;
  }
  assert.ok(pts.highlands_county > pts.central_florida && pts.central_florida > pts.florida && pts.florida >= pts.outside_florida);
  assert.equal(pts.highlands_county, 5);
});

test('maturity: 25+ genuine reviews and 2+ years preferred; documented exceptions allowed', () => {
  const m = (x) => qs.qsScoreProspect({}, { ...full(), maturity: { evidence: ev('GBP manual check'), ...x } }).criteria.find((c) => c.key === 'maturity');
  assert.equal(m({ genuineReviewCount: 25, reviewsManuallyChecked: true, yearsInBusiness: 2 }).earned, 15);
  assert.equal(m({ genuineReviewCount: 12, reviewsManuallyChecked: true, yearsInBusiness: 5 }).earned, 7.5);
  assert.equal(m({ genuineReviewCount: 3, reviewsManuallyChecked: true, yearsInBusiness: 1 }).earned, 0);
  assert.equal(m({ genuineReviewCount: 60, yearsInBusiness: 5 }).status, 'unknown', 'review count must be manually checked as genuine');
  assert.equal(m({ genuineReviewCount: 60, reviewsManuallyChecked: true }).status, 'unknown', 'years unknown → unknown');
  const ex = { reason: 'New owner of a 20-year-old business; reviews reset after rebrand', approvedBy: 'owner', at: AT };
  const withEx = qs.qsScoreProspect({}, { ...full(), maturity: { genuineReviewCount: 4, reviewsManuallyChecked: true, yearsInBusiness: 1, exception: ex, evidence: ev('GBP manual check') } });
  assert.equal(withEx.criteria.find((c) => c.key === 'maturity').earned, 15);
  assert.equal(withEx.exceptions.length, 1);
  assert.match(qs.qsFormatSummary(withEx), /Documented exceptions/);
  assert.equal(m({ exception: { reason: 'trust me' } }).status, 'unknown', 'undocumented exception rejected');
});

test('non-target industry lowers the score but is not excluded', () => {
  const q = qs.qsScoreProspect({}, { ...full(), industry: { industry: 'Dental', evidence: ev('CRM Industry = Dental', 'crm_field') } });
  assert.equal(q.score, 85);
});

test('no evidence → unknown; below 60% researched → no score', () => {
  const q = qs.qsScoreProspect({}, { industry: full().industry, website: { status: 'fail' } });
  assert.equal(q.status, 'insufficient_data');
  assert.equal(q.score, null);
  assert.match(q.criteria.find((c) => c.key === 'website').reason, /evidence must include/);
});

test('independent of the Growth Snapshot, technical audit and Lead Score; no CRM or network access', () => {
  const src = fs.readFileSync('src/growth-snapshot/qualification.js', 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  for (const f of ['gsScoreSnapshot', 'Website Audits', 'Lead Score', 'computeLeadScore_', 'computeOverallScore_', 'SpreadsheetApp', 'UrlFetchApp', 'fetch(']) {
    assert.ok(!src.includes(f), f);
  }
});

test('runs unchanged in an Apps Script-like global scope', () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('src/growth-snapshot/qualification.js', 'utf8'), ctx);
  assert.equal(ctx.qsScoreProspect({ status: 'Do Not Contact' }, {}).status, 'excluded');
});

test('Phase 01 geography: 5 / 3 / 1.5 / 0 and the Central Florida acquisition region', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(qs.QS_GEO_TIERS).map(([k, v]) => [k, v.fraction * 5])),
    { highlands_county: 5, central_florida: 3, florida: 1.5, outside_florida: 0 });
  assert.deepEqual([...qs.QS_CENTRAL_FLORIDA_COUNTIES].sort(), ['desoto', 'hardee', 'hillsborough', 'lake', 'manatee',
    'orange', 'osceola', 'pasco', 'pinellas', 'polk', 'seminole', 'sumter']);
  assert.ok(!qs.QS_CENTRAL_FLORIDA_COUNTIES.includes('highlands'), 'Highlands is its own tier');
  const geo = (county, state) => qs.qsScoreProspect({}, { ...full(), geography: { county, state, evidence: ev(`${county}, ${state}`, 'crm_field') } })
    .criteria.find((c) => c.key === 'geography');
  assert.equal(geo('Highlands County', 'FL').earned, 5);
  assert.equal(geo('Polk', 'Florida').earned, 3);
  assert.equal(geo('DeSoto County', 'FL').earned, 3);
  assert.equal(geo('De Soto', 'FL').earned, 3);
  assert.equal(geo('Miami-Dade', 'FL').earned, 1.5);
  assert.equal(geo('Orange', 'CA').earned, 0, 'same county name outside Florida');
  assert.equal(geo('Orange', '').status, 'unknown', 'state required');
  assert.equal(geo('', 'FL').status, 'unknown', 'county required within Florida');
  const contradiction = qs.qsScoreProspect({}, { ...full(), geography: { county: 'Polk', state: 'FL', tier: 'highlands_county', evidence: ev('Polk, FL', 'crm_field') } });
  assert.equal(contradiction.criteria.find((c) => c.key === 'geography').status, 'unknown');
});

test('no score, provisional or complete, makes a prospect sales-ready by itself', () => {
  const complete = qs.qsScoreProspect({}, full());
  const provisional = qs.qsScoreProspect({}, { ...full(), financial: undefined });
  for (const q of [complete, provisional]) {
    assert.equal(q.salesReady, false);
    assert.equal(qs.qsSalesReadiness(q).state, 'needs_review');
    assert.match(qs.qsFormatSummary(q), /Sales readiness: not determined by this score/);
  }
  assert.ok(qs.qsSalesReadiness(provisional).reasons.some((r) => /provisional/.test(r)));
});

test('sales readiness needs a recorded review of suitability, coverage and permitted channels', () => {
  const q = qs.qsScoreProspect({}, { ...full(), financial: undefined }); // provisional
  const base = { reviewedBy: 'owner', reviewedAt: AT, commercialSuitability: 'suitable', coverageAccepted: true, permittedChannels: ['email', 'phone'] };
  const ok = qs.qsSalesReadiness(q, base);
  assert.equal(ok.state, 'ready');
  assert.deepEqual(ok.channels, ['email', 'phone']);
  assert.ok(ok.reasons.some((r) => /provisional/.test(r)), 'provisional status stays visible after review');

  assert.equal(qs.qsSalesReadiness(q, { ...base, commercialSuitability: undefined }).state, 'needs_review');
  assert.equal(qs.qsSalesReadiness(q, { ...base, coverageAccepted: false }).state, 'needs_review');
  assert.equal(qs.qsSalesReadiness(q, { ...base, permittedChannels: [] }).state, 'needs_review');
  assert.equal(qs.qsSalesReadiness(q, { ...base, commercialSuitability: 'not_suitable' }).state, 'not_ready');

  const smsOnly = qs.qsSalesReadiness(q, { ...base, permittedChannels: ['sms'] });
  assert.equal(smsOnly.state, 'needs_review', 'SMS without recorded consent is not a permitted channel');
  assert.deepEqual(qs.qsSalesReadiness(q, { ...base, permittedChannels: ['sms', 'email'], smsConsentRecorded: true }).channels, ['sms', 'email']);

  const excluded = qs.qsScoreProspect({ status: 'Do Not Contact' }, full());
  assert.equal(qs.qsSalesReadiness(excluded, base).state, 'excluded', 'a review cannot override suppression');
  const thin = qs.qsScoreProspect({}, { industry: full().industry });
  assert.equal(qs.qsSalesReadiness(thin, base).state, 'not_scored');
});
