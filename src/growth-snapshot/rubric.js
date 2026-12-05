/**
 * src/growth-snapshot/rubric.js — Growth Snapshot 2.0 REFERENCE scoring core
 * ---------------------------------------------------------------------------
 * Status: DRAFT reference implementation of the scoring contract in
 * docs/reconstruction/GROWTH-SNAPSHOT-2.0.md. Not installed in the CRM, not
 * wired to any menu, sheet, website or network call. Written in ES5 so the
 * same file can later be pasted into Apps Script unchanged.
 *
 * Contract (enforced by tests/growth-snapshot.test.mjs):
 *   - 4 categories: conversion 35, trust 20, local 20, technical 25 = 100.
 *     Conversion checks (Phase 01): C1 6, C2 5, C3 6, C4 9, C5 4, C6 2, C7 1, C8 2.
 *   - C4 (quote/booking pathway) is scored from its evidence, not from a
 *     free status (Phase 01 final):
 *       authorized test confirms it works ........ 9
 *       present, functionally unverified ......... 5  (PROVISIONAL)
 *       authorized test confirms failure ......... 0
 *       absence of a usable pathway CONFIRMED .... 0  (manual review)
 *       anything less ............................ unknown
 *     A snapshot containing a provisional result is never "complete".
 *   - Every check result is pass | partial | fail | unknown | not_applicable.
 *   - A result with no recorded evidence is treated as UNKNOWN, never as a
 *     failure. Missing results are UNKNOWN.
 *   - Unknown points are excluded from the score and reported as coverage;
 *     below the coverage floor no headline score is produced at all.
 *   - Findings are generated only from evidenced fail/partial results.
 *   - Free text containing revenue-loss / money / conversion-rate claims is
 *     rejected: the snapshot reports observations, not estimates.
 *   - This score is independent of the existing Technical Website Score
 *     (Website Audits.Score) and of any prospect qualification score; it
 *     never reads either total.
 */

var GS_VERSION = '2.0.0-draft.3'; // Phase 01 decisions 2026-12-05: conversion weights; C4 outcome scoring

var GS_CATEGORIES = [
  { id: 'conversion', label: 'Customer conversion', max: 35 },
  { id: 'trust', label: 'Trust and credibility', max: 20 },
  { id: 'local', label: 'Local market visibility', max: 20 },
  { id: 'technical', label: 'Technical performance', max: 25 }
];

// method: how the evidence is obtained.
//   automated            direct read of fetched HTML/HTTP (deterministic)
//   automated_heuristic  keyword/pattern detection: may miss or misread; must be labelled
//   existing_audit       observation already produced by CRM_Audits.gs auditUrl_
//   manual               human review (e.g. viewing the site on a phone)
//   external_data        third-party source (Google Business Profile, PageSpeed Insights)
// allowsNA: the check may be marked not_applicable (with evidence of why).
var GS_CHECKS = [
  // ── Customer conversion (35) ──
  { id: 'C1', category: 'conversion', points: 6, method: 'automated', allowsNA: false,
    label: 'Click-to-call phone link', assesses: 'A tel: link exists on the homepage.' },
  { id: 'C2', category: 'conversion', points: 5, method: 'manual', allowsNA: false,
    label: 'Phone number visible on first mobile screen', assesses: 'On a phone-sized screen, a phone number or call button is visible without scrolling.' },
  { id: 'C3', category: 'conversion', points: 6, method: 'automated_heuristic', allowsNA: false,
    label: 'Clear primary call to action', assesses: 'Homepage has a call/quote/schedule/book call to action in a link or button.' },
  { id: 'C4', category: 'conversion', points: 9, method: 'automated_heuristic', allowsNA: false,
    label: 'Online quote or booking path', assesses: 'A quote/contact form or a scheduling tool link is reachable from the homepage. Presence is assessed; the form is NEVER test-submitted, so functionality stays unverified unless an authorized test is recorded.' },
  { id: 'C5', category: 'conversion', points: 4, method: 'automated_heuristic', allowsNA: false,
    label: 'Pages for core services', assesses: 'Internal links to pages for the industry\'s core services (industry profile vocabulary).' },
  { id: 'C6', category: 'conversion', points: 2, method: 'automated_heuristic', allowsNA: true,
    label: 'Emergency / after-hours availability stated', assesses: 'If the business offers emergency service, the site says so. N/A only when confirmed it does not.' },
  { id: 'C7', category: 'conversion', points: 1, method: 'automated_heuristic', allowsNA: true,
    label: 'Financing, offers or guarantees', assesses: 'Financing, current offers, warranties or guarantees are mentioned.' },
  { id: 'C8', category: 'conversion', points: 2, method: 'automated', allowsNA: false,
    label: 'Business hours stated', assesses: 'Opening hours appear on the site or in structured data.' },

  // ── Trust and credibility (20) ──
  { id: 'T1', category: 'trust', points: 5, method: 'automated_heuristic', allowsNA: false,
    label: 'License, insurance or certifications stated', assesses: 'Site states licensing/insurance or trade certifications. Stating is assessed; verifying a licence is a separate manual note.' },
  { id: 'T2', category: 'trust', points: 4, method: 'automated_heuristic', allowsNA: false,
    label: 'Reviews or testimonials on the site', assesses: 'Customer reviews/testimonials are displayed (text or Review structured data).' },
  { id: 'T3', category: 'trust', points: 5, method: 'external_data', allowsNA: false,
    label: 'Third-party review profile', assesses: 'Google Business Profile rating and review count, as recorded from the source with date.' },
  { id: 'T4', category: 'trust', points: 3, method: 'automated', allowsNA: false,
    label: 'Business identity (name, address/area, phone)', assesses: 'Name, phone and an address or service area are published (text or PostalAddress data).' },
  { id: 'T5', category: 'trust', points: 3, method: 'manual', allowsNA: false,
    label: 'Real photos of team or work', assesses: 'Photos appear to show the business\'s own team, vehicles or jobs rather than generic stock.' },

  // ── Local market visibility (20) ──
  { id: 'L1', category: 'local', points: 6, method: 'external_data', allowsNA: false,
    label: 'Google Business Profile present and matching', assesses: 'A Business Profile exists for this business with a primary category matching its trade.' },
  { id: 'L2', category: 'local', points: 4, method: 'automated_heuristic', allowsNA: false,
    label: 'Service area named on site', assesses: 'The site names the city/towns it serves.' },
  { id: 'L3', category: 'local', points: 3, method: 'automated', allowsNA: false,
    label: 'Local business structured data', assesses: 'schema.org LocalBusiness (or HVACBusiness / Plumber / RoofingContractor) markup present.' },
  { id: 'L4', category: 'local', points: 3, method: 'manual', allowsNA: false,
    label: 'Name/address/phone consistent with Business Profile', assesses: 'Site NAP matches the Business Profile.' },
  { id: 'L5', category: 'local', points: 4, method: 'automated', allowsNA: false,
    label: 'Service + location in title or main heading', assesses: 'Homepage title or H1 contains a trade term and a served location.' },

  // ── Technical performance (25), built from existing audit observations ──
  { id: 'P1', category: 'technical', points: 4, method: 'existing_audit', allowsNA: false,
    label: 'HTTPS', assesses: 'Site served over HTTPS.' },
  { id: 'P2', category: 'technical', points: 4, method: 'existing_audit', allowsNA: false,
    label: 'Mobile viewport configured', assesses: 'Viewport meta tag present (not a full mobile-render test).' },
  { id: 'P3', category: 'technical', points: 4, method: 'existing_audit', allowsNA: false,
    label: 'Response time / page weight heuristic', assesses: 'Existing fetch-duration and HTML-size heuristic. Not Core Web Vitals.' },
  { id: 'P4', category: 'technical', points: 4, method: 'external_data', allowsNA: false,
    label: 'Core Web Vitals (PageSpeed Insights)', assesses: 'Mobile field or lab data from PageSpeed Insights, with date.' },
  { id: 'P5', category: 'technical', points: 3, method: 'existing_audit', allowsNA: false,
    label: 'Title, meta description, single H1', assesses: 'Existing SEO tag checks.' },
  { id: 'P6', category: 'technical', points: 2, method: 'existing_audit', allowsNA: false,
    label: 'robots.txt and sitemap reachable', assesses: 'Existing auxiliary URL checks.' },
  { id: 'P7', category: 'technical', points: 2, method: 'existing_audit', allowsNA: false,
    label: 'No broken internal links (sample)', assesses: 'Existing check of up to 5 internal links: a sample, not a crawl.' },
  { id: 'P8', category: 'technical', points: 2, method: 'existing_audit', allowsNA: false,
    label: 'Image alt text', assesses: 'Existing alt-text check on the fetched page.' }
];

// Vocabulary for the automated heuristics of C5/C6/L5 per target industry.
var GS_INDUSTRY_PROFILES = {
  hvac: { label: 'HVAC', crmIndustry: 'HVAC', schemaTypes: ['HVACBusiness'],
    tradeTerms: ['hvac', 'air conditioning', 'a/c', 'ac repair', 'heating', 'cooling'],
    coreServices: ['ac repair', 'ac installation', 'air conditioner', 'furnace', 'heat pump', 'duct', 'maintenance', 'indoor air quality'] },
  plumbing: { label: 'Plumbing', crmIndustry: 'Plumbing', schemaTypes: ['Plumber'],
    tradeTerms: ['plumber', 'plumbing'],
    coreServices: ['drain', 'water heater', 'leak', 'sewer', 'repipe', 'toilet', 'faucet', 'water softener', 'backflow'] },
  roofing: { label: 'Roofing', crmIndustry: 'Roofing', schemaTypes: ['RoofingContractor'],
    tradeTerms: ['roofing', 'roofer', 'roof'],
    coreServices: ['roof replacement', 'roof repair', 'shingle', 'metal roof', 'tile roof', 'flat roof', 'storm damage', 'inspection', 'gutter'] }
};

var GS_STATUSES = ['pass', 'partial', 'fail', 'unknown', 'not_applicable'];
var GS_COVERAGE_COMPLETE = 0.9;   // ≥ 90% of applicable points assessed
var GS_COVERAGE_MINIMUM = 0.6;    // below 60%: no headline score

// Rejects estimates presented as findings: money amounts, revenue/lead-loss
// language, conversion-rate claims. Observations only.
var GS_CLAIM_PATTERN = /(\$\s?\d|\d\s?(usd|dollars)|revenue|lost (sales|leads|customers|calls|jobs)|losing|missed (sales|revenue|jobs)|conversion rate|\d+\s?% of (visitors|customers|users|leads))/i;

function gsContainsLossClaim(text) {
  return GS_CLAIM_PATTERN.test(String(text || ''));
}

// C4 is scored from structured evidence (Phase 01 final decision).
//   evidence.pathway          'present' | 'absent'
//   evidence.formType         'native' | 'third_party' | 'scheduling_tool' (descriptive)
//   evidence.authorizedTest   { by, at, reference }: owner-authorized test submission,
//                             with the business's written permission
//   evidence.functional       true | false: ONLY meaningful with authorizedTest
//   evidence.absenceConfirmed { by, at }: manual review confirming no usable pathway
var GS_FORM_CHECKS = ['C4'];
var GS_FORM_UNVERIFIED = 'present but functionally unverified';
var GS_C4_UNVERIFIED_POINTS = 5;

function gsHasAuthorizedTest(evidence) {
  var t = evidence && evidence.authorizedTest;
  return Boolean(t && t.by && t.at && t.reference);
}

function gsJudgeC4(check, evidence) {
  var unknown = function (reason) { return { status: 'unknown', fraction: 0, reason: reason }; };
  var tested = gsHasAuthorizedTest(evidence);
  if (evidence.pathway === 'present') {
    if (tested && evidence.functional === true) {
      return { status: 'pass', fraction: 1, qualifier: 'functionality confirmed by authorized test (' + evidence.authorizedTest.at + ')' };
    }
    if (tested && evidence.functional === false) {
      return { status: 'fail', fraction: 0, qualifier: 'failure confirmed by authorized test (' + evidence.authorizedTest.at + ')' };
    }
    if (tested) return unknown('insufficient evidence: authorized test recorded without an outcome');
    if (evidence.functional === false) {
      return unknown('result rejected: a pathway cannot be reported as not working without an authorized test');
    }
    return { status: 'partial', fraction: GS_C4_UNVERIFIED_POINTS / check.points, provisional: true,
      qualifier: GS_FORM_UNVERIFIED + '; provisional ' + GS_C4_UNVERIFIED_POINTS + '/' + check.points };
  }
  if (evidence.pathway === 'absent') {
    var c = evidence.absenceConfirmed;
    if (c && c.by && c.at) return { status: 'fail', fraction: 0, qualifier: 'no usable pathway (confirmed by manual review, ' + c.at + ')' };
    return unknown('insufficient evidence: absence not confirmed by manual review (an automated "not detected" is not confirmation)');
  }
  return unknown('insufficient evidence: C4 needs evidence.pathway "present" or "absent"');
}

function gsCheckById(id) {
  for (var i = 0; i < GS_CHECKS.length; i++) if (GS_CHECKS[i].id === id) return GS_CHECKS[i];
  return null;
}

/**
 * Normalises one raw result into a trusted result. Anything that cannot be
 * trusted becomes 'unknown' with a reason; nothing is ever downgraded to
 * 'fail' for lack of data.
 */
function gsNormaliseResult(check, raw) {
  if (!raw) return { status: 'unknown', fraction: 0, reason: 'not assessed' };
  var status = GS_STATUSES.indexOf(raw.status) === -1 ? 'unknown' : raw.status;
  var evidence = raw.evidence || {};
  var observed = String(evidence.observed || '').trim();
  var note = String(raw.note || '');
  if (status === 'unknown') return { status: 'unknown', fraction: 0, reason: raw.reason || 'not assessed' };
  if (!observed || !evidence.source || !evidence.at) {
    return { status: 'unknown', fraction: 0, reason: 'result rejected: evidence must include source, observed and at' };
  }
  if (gsContainsLossClaim(observed) || gsContainsLossClaim(note)) {
    return { status: 'unknown', fraction: 0, reason: 'result rejected: contains a revenue/loss/conversion-rate claim, not an observation' };
  }
  if (status === 'not_applicable' && !check.allowsNA) {
    return { status: 'unknown', fraction: 0, reason: 'result rejected: check ' + check.id + ' cannot be not_applicable' };
  }
  if (GS_FORM_CHECKS.indexOf(check.id) !== -1) {
    var j = gsJudgeC4(check, evidence);
    if (j.status === 'unknown') return j;
    return { status: j.status, fraction: j.fraction, evidence: evidence, note: note, qualifier: j.qualifier, provisional: Boolean(j.provisional) };
  }
  var fraction = status === 'pass' ? 1 : status === 'fail' ? 0 : status === 'partial' ? Number(raw.fraction) : 0;
  if (status === 'partial' && !(fraction > 0 && fraction < 1)) {
    return { status: 'unknown', fraction: 0, reason: 'result rejected: partial needs 0 < fraction < 1' };
  }
  return { status: status, fraction: fraction, evidence: evidence, note: note, qualifier: '', provisional: false };
}

/**
 * Scores a snapshot. `results` maps check id → raw result.
 * Returns category breakdown, coverage, headline score (or null), findings
 * (evidenced fail/partial only) and the list of not-yet-assessed checks.
 */
function gsScoreSnapshot(results) {
  results = results || {};
  var cats = {};
  GS_CATEGORIES.forEach(function (c) {
    cats[c.id] = { id: c.id, label: c.label, max: c.max, applicable: 0, assessed: 0, earned: 0, unknown: 0, notApplicable: 0 };
  });
  var findings = [];
  var notAssessed = [];
  var strengths = [];
  var provisionalChecks = [];

  GS_CHECKS.forEach(function (check) {
    var r = gsNormaliseResult(check, results[check.id]);
    var cat = cats[check.category];
    if (r.status === 'not_applicable') { cat.notApplicable += check.points; return; }
    cat.applicable += check.points;
    if (r.status === 'unknown') {
      cat.unknown += check.points;
      notAssessed.push({ id: check.id, label: check.label, points: check.points, method: check.method, reason: r.reason });
      return;
    }
    cat.assessed += check.points;
    var pts = Math.round(check.points * r.fraction * 10) / 10;
    cat.earned += pts;
    if (r.provisional) provisionalChecks.push({ id: check.id, label: check.label, points: pts, max: check.points, qualifier: r.qualifier });
    if (r.status === 'pass') strengths.push({ id: check.id, label: check.label, observed: r.evidence.observed, qualifier: r.qualifier });
    else findings.push({ id: check.id, label: check.label, status: r.status, pointsAvailable: Math.round((check.points - pts) * 10) / 10,
      observed: r.evidence.observed, source: r.evidence.source, at: r.evidence.at, method: check.method, qualifier: r.qualifier });
  });

  var totals = { applicable: 0, assessed: 0, earned: 0 };
  var categories = GS_CATEGORIES.map(function (c) {
    var k = cats[c.id];
    k.earned = Math.round(k.earned * 10) / 10;
    totals.applicable += k.applicable; totals.assessed += k.assessed; totals.earned += k.earned;
    k.coverage = k.applicable ? k.assessed / k.applicable : 0;
    k.scorePct = k.assessed ? Math.round((k.earned / k.assessed) * 100) : null;
    return k;
  });
  var coverage = totals.applicable ? totals.assessed / totals.applicable : 0;
  var status = coverage >= GS_COVERAGE_COMPLETE ? 'complete' : coverage >= GS_COVERAGE_MINIMUM ? 'provisional' : 'insufficient_data';
  if (status === 'complete' && provisionalChecks.length) status = 'provisional'; // never "complete" with provisional results
  return {
    version: GS_VERSION,
    status: status,
    score: status === 'insufficient_data' ? null : Math.round((totals.earned / totals.assessed) * 100),
    confirmedPoints: Math.round(totals.earned * 10) / 10,
    assessedPoints: totals.assessed,
    applicablePoints: totals.applicable,
    coverage: Math.round(coverage * 100) / 100,
    categories: categories,
    findings: findings,
    strengths: strengths,
    notAssessed: notAssessed,
    provisionalChecks: provisionalChecks
  };
}

/** Plain-text summary for a CRM cell / review. States coverage and unknowns every time. */
function gsFormatSummary(s) {
  var head = s.score === null
    ? 'Growth Snapshot: not enough data for a score (' + Math.round(s.coverage * 100) + '% of applicable checks assessed).'
    : 'Growth Snapshot ' + s.score + '/100 (' + s.status + ': ' + Math.round(s.coverage * 100) + '% of applicable checks assessed).';
  var lines = [head];
  s.categories.forEach(function (c) {
    lines.push('- ' + c.label + ': ' + c.earned + ' of ' + c.assessed + ' assessed points (category max ' + c.max +
      (c.unknown ? ', ' + c.unknown + ' not yet assessed' : '') + (c.notApplicable ? ', ' + c.notApplicable + ' not applicable' : '') + ')');
  });
  var q = function (x) { return x.qualifier ? ' (' + x.qualifier + ')' : ''; };
  if (s.strengths.length) {
    lines.push('Observed strengths:');
    s.strengths.forEach(function (x) { lines.push('- ' + x.label + ': ' + x.observed + q(x)); });
  }
  if (s.findings.length) {
    lines.push('Observed opportunities:');
    s.findings.forEach(function (f) { lines.push('- ' + f.label + ': ' + f.observed + q(f) + ' [' + f.source + ', ' + f.at + ']'); });
  }
  if (s.provisionalChecks && s.provisionalChecks.length) {
    lines.push('Provisional results: ' + s.provisionalChecks.map(function (p) { return p.label + ' ' + p.points + '/' + p.max + ' (' + p.qualifier + ')'; }).join('; ') + '.');
  }
  if (s.notAssessed.length) {
    lines.push('Not yet assessed (no conclusion drawn): ' + s.notAssessed.map(function (n) { return n.label; }).join('; ') + '.');
  }
  return lines.join('\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    GS_VERSION: GS_VERSION, GS_CATEGORIES: GS_CATEGORIES, GS_CHECKS: GS_CHECKS,
    GS_INDUSTRY_PROFILES: GS_INDUSTRY_PROFILES, GS_COVERAGE_COMPLETE: GS_COVERAGE_COMPLETE,
    GS_COVERAGE_MINIMUM: GS_COVERAGE_MINIMUM, gsContainsLossClaim: gsContainsLossClaim,
    gsCheckById: gsCheckById, gsJudgeC4: gsJudgeC4, GS_FORM_UNVERIFIED: GS_FORM_UNVERIFIED, GS_C4_UNVERIFIED_POINTS: GS_C4_UNVERIFIED_POINTS, gsNormaliseResult: gsNormaliseResult,
    gsScoreSnapshot: gsScoreSnapshot, gsFormatSummary: gsFormatSummary
  };
}
