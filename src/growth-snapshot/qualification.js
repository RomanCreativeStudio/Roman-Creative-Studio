/**
 * src/growth-snapshot/qualification.js: Prospect Qualification Score REFERENCE core
 * ---------------------------------------------------------------------------
 * Status: DRAFT reference implementation (Phase 01 decisions, 2026-12-05).
 * Not installed in the CRM, not wired to any sheet, menu, website or network
 * call. ES5 so it can later be pasted into Apps Script unchanged.
 *
 * Contract (tests/qualification.test.mjs):
 *   - Measures FIT for the $997+ Website Growth Upgrade. Separate from the
 *     Growth Snapshot score, the Technical Website Score and the existing
 *     Lead Score: it never reads any of their totals.
 *   - 8 criteria, 100 points: industry 15, geography 5, website/platform 10,
 *     maturity/reputation 15, commercial value 15, financial 15, growth
 *     intention/capacity 15, decision-maker access 10.
 *   - Hard gate: archived, Do Not Contact, closed (lost / not interested),
 *     Archived Date set, or on the Suppression List → EXCLUDED, not scored.
 *   - Geography is a preference (Highlands County > Central Florida > rest
 *     of Florida > elsewhere). It lowers points; it never excludes.
 *   - Unknown is never a failure. Evidence { source, observed, at, method }
 *     is required; otherwise the criterion is unknown and coverage drops.
 *   - Financial suitability can ONLY come from what the prospect stated or
 *     the owner documented. Never estimated from appearance, website,
 *     review count, fleet, location or industry averages.
 *   - Maturity prefers 25+ genuine Google reviews AND 2+ years in business;
 *     a documented exception (reason, approver, date) is allowed.
 *   - Geography (Phase 01 final): Highlands County 5, Central Florida
 *     acquisition region 3 (Polk, Hardee, DeSoto, Hillsborough, Orange,
 *     Osceola, Lake, Seminole, Pasco, Pinellas, Sumter, Manatee), rest of
 *     Florida 1.5, outside Florida 0. An operational sales territory, not an
 *     official geographic definition.
 *   - No score, provisional or complete, ever makes a prospect sales-ready.
 *     qsSalesReadiness() requires a separate recorded human review of
 *     commercial suitability, evidence coverage and permitted contact
 *     channels.
 */

var QS_VERSION = '1.0.0-draft.2'; // Phase 01 final: geography territory, sales-readiness review

var QS_CRITERIA = [
  { id: 'Q1', key: 'industry', points: 15, label: 'Target industry',
    assesses: 'CRM Industry is a target industry (HVAC, Plumbing, Roofing).' },
  { id: 'Q2', key: 'geography', points: 5, label: 'Geographic suitability',
    assesses: 'Preference tier of the business location/service area. Preference only, never an exclusion.' },
  { id: 'Q3', key: 'website', points: 10, label: 'Website and platform suitability',
    assesses: 'Has a live website the business controls that can be upgraded (not locked into a franchise or corporate platform).' },
  { id: 'Q4', key: 'maturity', points: 15, label: 'Business maturity and reputation',
    assesses: 'Preference: 25+ genuine Google reviews and 2+ years operating, manually researched; documented exceptions allowed.' },
  { id: 'Q5', key: 'commercialValue', points: 15, label: 'Commercial value and job economics',
    assesses: 'Observed service mix (e.g. replacements, installations, emergency work) that makes new enquiries valuable. Observation only: no revenue or ticket-size estimates.' },
  { id: 'Q6', key: 'financial', points: 15, label: 'Financial suitability',
    assesses: 'Budget or ability to invest as STATED by the prospect or DOCUMENTED by the owner. Unknown otherwise.' },
  { id: 'Q7', key: 'growth', points: 15, label: 'Growth intention and operational capacity',
    assesses: 'Prospect wants more work and can take it on (stated, or observed e.g. hiring), not inferred from appearance.' },
  { id: 'Q8', key: 'decisionMaker', points: 10, label: 'Decision-maker accessibility',
    assesses: 'A named owner/decision-maker with a direct phone or email.' }
];

var QS_TARGET_INDUSTRIES = ['hvac', 'plumbing', 'roofing'];

// Geography preference tiers (Phase 01: Highlands County first, then Central
// Florida, then statewide Florida). Fractions are initial calibration values.
// 5 × fraction = 5 / 3 / 1.5 / 0 points.
var QS_GEO_TIERS = {
  highlands_county: { fraction: 1, label: 'Highlands County (priority tier)' },
  central_florida: { fraction: 0.6, label: 'Central Florida acquisition region' },
  florida: { fraction: 0.3, label: 'Remaining Florida' },
  outside_florida: { fraction: 0, label: 'Outside Florida (eligible, lower priority)' }
};

// Initial Central Florida ACQUISITION REGION: an operational sales
// territory (Phase 01, 2026-12-05), not an official definition. Highlands
// County is its own priority tier and is deliberately not in this list.
var QS_CENTRAL_FLORIDA_COUNTIES = ['polk', 'hardee', 'desoto', 'hillsborough', 'orange', 'osceola',
  'lake', 'seminole', 'pasco', 'pinellas', 'sumter', 'manatee'];

function qsNormaliseCounty(county) {
  return String(county || '').toLowerCase().replace(/\bcounty\b/g, '').replace(/[^a-z]/g, '');
}

/**
 * County + state → tier id, or '' when it cannot be determined. State is
 * required: several of these county names also exist outside Florida.
 */
function qsGeoTierFor(county, state) {
  var st = String(state || '').trim().toLowerCase();
  if (!st) return '';
  if (st !== 'fl' && st !== 'florida') return 'outside_florida';
  var c = qsNormaliseCounty(county);
  if (!c) return '';
  if (c === 'highlands') return 'highlands_county';
  if (QS_CENTRAL_FLORIDA_COUNTIES.indexOf(c) !== -1) return 'central_florida';
  return 'florida';
}

var QS_MATURITY = { minReviews: 25, minYears: 2 };

// Methods accepted as evidence of financial suitability. Anything else
// (website quality, photos, review counts, vehicles, location, industry
// averages, AI research) is not evidence of finances.
var QS_FINANCIAL_METHODS = ['prospect_stated', 'owner_documented'];
// Second line of defence on top of the method allowlist: wording that
// signals the "statement" is really an inference.
var QS_FINANCIAL_INFERENCE = /(review|rating|appearance|looks|photo|truck|fleet|vehicle|neighbou?rhood|average|typical|estimat|infer|assum|probably|likely|seems|suggests|can afford|revenue|profit|turnover)/i;
var QS_FINANCIAL_SOURCE_BLOCK = /(review|rating|photo|estimate|ai research|gemini|tavily|google business profile)/i;

// Same protected statuses as crm/CRM_Suppression.gs.
var QS_SUPPRESSED_STATUSES = ['archived', 'do not contact', 'closed — lost', 'closed — not interested'];

// Revenue / profit estimates are never evidence (financial: stated budgets allowed).
var QS_ESTIMATE_PATTERN = /(revenue|profit|turnover|annual sales|makes? \$|earns?|lost (sales|leads|jobs|calls)|losing|\$\s?\d[\d,.]*\s?(k|m|million)?\s?(a|per)\s?(year|month|yr|mo))/i;

function qsIsExcluded(prospect) {
  var p = prospect || {};
  var status = String(p.status || '').trim().toLowerCase();
  if (QS_SUPPRESSED_STATUSES.indexOf(status) !== -1) return 'status: ' + p.status;
  if (String(p.archivedDate || '').trim() !== '') return 'archived on ' + p.archivedDate;
  if (p.onSuppressionList) return 'on the Suppression List';
  return '';
}

function qsHasEvidence(ev) {
  return Boolean(ev && ev.source && String(ev.observed || '').trim() && ev.at);
}

function qsUnknown(reason) { return { status: 'unknown', fraction: 0, reason: reason }; }

function qsJudge(criterion, raw) {
  if (!raw) return qsUnknown('not researched');
  var ev = raw.evidence;
  if (raw.status === 'unknown') return qsUnknown(raw.reason || 'not researched');
  if (!qsHasEvidence(ev)) return qsUnknown('rejected: evidence must include source, observed and at');
  var text = String(ev.observed) + ' ' + String(raw.note || '');

  if (criterion.key === 'financial') {
    if (QS_FINANCIAL_METHODS.indexOf(ev.method) === -1) {
      return qsUnknown('rejected: financial suitability must be stated by the prospect or documented by the owner, never inferred (method "' + (ev.method || 'none') + '")');
    }
    if (QS_FINANCIAL_INFERENCE.test(text) || QS_FINANCIAL_SOURCE_BLOCK.test(String(ev.source))) {
      return qsUnknown('rejected: financial evidence appears inferred or estimates revenue');
    }
  } else if (QS_ESTIMATE_PATTERN.test(text)) {
    return qsUnknown('rejected: contains a revenue/income estimate, not an observation');
  }

  if (criterion.key === 'geography') {
    // Prefer county + state (derived tier); an explicit tier must agree.
    var derived = (raw.county || raw.state) ? qsGeoTierFor(raw.county, raw.state) : '';
    if ((raw.county || raw.state) && !derived) return qsUnknown('incomplete: county and state are both needed to place the prospect');
    if (derived && raw.tier && raw.tier !== derived) return qsUnknown('rejected: tier "' + raw.tier + '" contradicts ' + raw.county + ', ' + raw.state + ' (' + derived + ')');
    var tierId = derived || raw.tier;
    var tier = QS_GEO_TIERS[tierId];
    if (!tier) return qsUnknown('rejected: unknown geography tier "' + tierId + '"');
    return { status: tier.fraction === 1 ? 'pass' : tier.fraction === 0 ? 'fail' : 'partial', fraction: tier.fraction, evidence: ev, detail: tier.label };
  }

  if (criterion.key === 'maturity') {
    var ex = raw.exception;
    if (ex) {
      if (!(ex.reason && ex.approvedBy && ex.at)) return qsUnknown('rejected: an exception needs reason, approvedBy and at');
      return { status: 'pass', fraction: 1, evidence: ev, exception: ex, detail: 'documented exception: ' + ex.reason };
    }
    var reviewsKnown = typeof raw.genuineReviewCount === 'number' && raw.reviewsManuallyChecked === true;
    var yearsKnown = typeof raw.yearsInBusiness === 'number';
    if (!reviewsKnown || !yearsKnown) {
      return qsUnknown('incomplete: needs a manually checked genuine review count AND years in business' +
        (typeof raw.genuineReviewCount === 'number' && raw.reviewsManuallyChecked !== true ? ' (review count not manually checked)' : ''));
    }
    var met = (raw.genuineReviewCount >= QS_MATURITY.minReviews ? 1 : 0) + (raw.yearsInBusiness >= QS_MATURITY.minYears ? 1 : 0);
    return { status: met === 2 ? 'pass' : met === 1 ? 'partial' : 'fail', fraction: met / 2, evidence: ev,
      detail: raw.genuineReviewCount + ' genuine reviews, ' + raw.yearsInBusiness + ' years' };
  }

  if (criterion.key === 'industry') {
    var ok = QS_TARGET_INDUSTRIES.indexOf(String(raw.industry || '').trim().toLowerCase()) !== -1;
    if (!String(raw.industry || '').trim()) return qsUnknown('Industry blank');
    return { status: ok ? 'pass' : 'fail', fraction: ok ? 1 : 0, evidence: ev, detail: raw.industry };
  }

  var st = raw.status;
  if (['pass', 'partial', 'fail'].indexOf(st) === -1) return qsUnknown('rejected: invalid status');
  var fr = st === 'pass' ? 1 : st === 'fail' ? 0 : Number(raw.fraction);
  if (st === 'partial' && !(fr > 0 && fr < 1)) return qsUnknown('rejected: partial needs 0 < fraction < 1');
  return { status: st, fraction: fr, evidence: ev };
}

/**
 * prospect: { status, archivedDate, onSuppressionList } (gate fields)
 * inputs:   criterion key → raw input (see qsJudge)
 */
function qsScoreProspect(prospect, inputs) {
  inputs = inputs || {};
  var excludedBy = qsIsExcluded(prospect);
  if (excludedBy) {
    return { version: QS_VERSION, status: 'excluded', excludedBy: excludedBy, score: null, coverage: 0, criteria: [], notAssessed: [], exceptions: [] };
  }
  var assessed = 0, earned = 0, total = 0;
  var criteria = [], notAssessed = [], exceptions = [];
  QS_CRITERIA.forEach(function (c) {
    var r = qsJudge(c, inputs[c.key]);
    total += c.points;
    var row = { id: c.id, key: c.key, label: c.label, max: c.points, status: r.status, detail: r.detail || '', reason: r.reason || '' };
    if (r.status === 'unknown') {
      row.earned = null;
      notAssessed.push({ id: c.id, label: c.label, points: c.points, reason: r.reason });
    } else {
      row.earned = Math.round(c.points * r.fraction * 10) / 10;
      assessed += c.points; earned += row.earned;
      row.observed = r.evidence.observed; row.source = r.evidence.source; row.at = r.evidence.at;
      if (r.exception) exceptions.push({ id: c.id, reason: r.exception.reason, approvedBy: r.exception.approvedBy, at: r.exception.at });
    }
    criteria.push(row);
  });
  var coverage = assessed / total;
  // Same coverage gates as the Growth Snapshot (rubric.js): ≥ 0.9 complete, < 0.6 no score.
  var status = coverage >= 0.9 ? 'complete' : coverage >= 0.6 ? 'provisional' : 'insufficient_data';
  return {
    version: QS_VERSION, status: status, excludedBy: '',
    score: status === 'insufficient_data' ? null : Math.round((earned / assessed) * 100),
    confirmedPoints: Math.round(earned * 10) / 10, assessedPoints: assessed,
    coverage: Math.round(coverage * 100) / 100,
    criteria: criteria, notAssessed: notAssessed, exceptions: exceptions,
    salesReady: false // a score never classifies a prospect as sales-ready; see qsSalesReadiness
  };
}

var QS_CONTACT_CHANNELS = ['email', 'phone', 'sms', 'in_person', 'mail'];

/**
 * Sales readiness is a separate HUMAN decision, never derived from the score.
 * review: {
 *   reviewedBy, reviewedAt,
 *   commercialSuitability: 'suitable' | 'not_suitable' | 'undecided',
 *   coverageAccepted: true   (reviewer accepts the evidence coverage, incl. unknowns),
 *   permittedChannels: ['email', 'phone', ...]  (from consent/suppression records),
 *   smsConsentRecorded: true (required for 'sms'; see SMS-CONSENT.md)
 * }
 * Returns { state: 'excluded' | 'not_scored' | 'needs_review' | 'not_ready' | 'ready', reasons, channels }.
 */
function qsSalesReadiness(q, review) {
  if (!q || q.status === 'excluded') return { state: 'excluded', reasons: [q ? q.excludedBy : 'no qualification'], channels: [] };
  if (q.status === 'insufficient_data') return { state: 'not_scored', reasons: ['not enough research for a qualification score'], channels: [] };
  var reasons = [];
  if (q.status === 'provisional') reasons.push('qualification is provisional (' + Math.round(q.coverage * 100) + '% researched)');
  var r = review || {};
  if (!r.reviewedBy || !r.reviewedAt) {
    reasons.push('no recorded review of commercial suitability, evidence coverage and permitted contact channels');
    return { state: 'needs_review', reasons: reasons, channels: [] };
  }
  var missing = [];
  if (['suitable', 'not_suitable'].indexOf(r.commercialSuitability) === -1) missing.push('commercial suitability not decided');
  if (r.coverageAccepted !== true) missing.push('evidence coverage not accepted');
  var channels = (r.permittedChannels || []).filter(function (c) { return QS_CONTACT_CHANNELS.indexOf(c) !== -1; });
  if (channels.indexOf('sms') !== -1 && r.smsConsentRecorded !== true) {
    channels = channels.filter(function (c) { return c !== 'sms'; });
    reasons.push('SMS removed: no recorded SMS consent');
  }
  if (!channels.length) missing.push('no permitted contact channel');
  if (missing.length) return { state: 'needs_review', reasons: reasons.concat(missing), channels: [] };
  if (r.commercialSuitability === 'not_suitable') return { state: 'not_ready', reasons: reasons.concat(['reviewer judged not commercially suitable']), channels: [] };
  return { state: 'ready', reasons: reasons, channels: channels, reviewedBy: r.reviewedBy, reviewedAt: r.reviewedAt };
}

function qsFormatSummary(q) {
  if (q.status === 'excluded') return 'Qualification: EXCLUDED (' + q.excludedBy + '). Not scored, not to be contacted.';
  var lines = [q.score === null
    ? 'Qualification: not enough information for a score (' + Math.round(q.coverage * 100) + '% researched).'
    : 'Qualification ' + q.score + '/100 (' + q.status + ': ' + Math.round(q.coverage * 100) + '% researched).'];
  q.criteria.forEach(function (c) {
    lines.push('- ' + c.label + ': ' + (c.earned === null ? 'unknown (' + c.reason + ')' : c.earned + '/' + c.max + (c.detail ? ' (' + c.detail + ')' : '')));
  });
  lines.push('Sales readiness: not determined by this score. Requires a recorded review of commercial suitability, evidence coverage and permitted contact channels.');
  if (q.exceptions.length) lines.push('Documented exceptions: ' + q.exceptions.map(function (e) { return e.id + ' ' + e.reason + ' (approved by ' + e.approvedBy + ', ' + e.at + ')'; }).join('; '));
  return lines.join('\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    QS_VERSION: QS_VERSION, QS_CRITERIA: QS_CRITERIA, QS_GEO_TIERS: QS_GEO_TIERS, QS_MATURITY: QS_MATURITY,
    QS_TARGET_INDUSTRIES: QS_TARGET_INDUSTRIES, QS_SUPPRESSED_STATUSES: QS_SUPPRESSED_STATUSES,
    QS_CENTRAL_FLORIDA_COUNTIES: QS_CENTRAL_FLORIDA_COUNTIES, qsGeoTierFor: qsGeoTierFor, qsSalesReadiness: qsSalesReadiness,
    qsIsExcluded: qsIsExcluded, qsScoreProspect: qsScoreProspect, qsFormatSummary: qsFormatSummary
  };
}
