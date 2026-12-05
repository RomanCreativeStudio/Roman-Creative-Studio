# Growth Snapshot 2.0: Architecture & Integration Requirements

> **DEVELOPMENT FREEZE (owner, 2026-12-05):** no further Growth Snapshot or qualification feature work until all three are complete: **(1)** Phase 00 security containment (`CONTAINMENT-AND-RELEASE-SEQUENCE.md` stage C), **(2)** identification of the live CRM version, **(3)** staging acceptance (`STAGING-AND-ACCEPTANCE.md`). Allowed during the freeze: defect fixes to the reference cores, and documentation corrections. The reference cores below are final for Phase 01 and remain uninstalled.

**Status:** Architecture draft, **Phase 01 commercial decisions recorded and finalized (2026-12-05, §0)**, and tested reference cores: `src/growth-snapshot/rubric.js` (Growth Snapshot) and `src/growth-snapshot/qualification.js` (Prospect Qualification). **Nothing is installed in the CRM. No live CRM record, production page or price is changed.** Implementation is sequenced **after** the Phase 00 security and deployment blockers (§11).
**Initial target industries:** HVAC, plumbing, roofing. **Proposed flagship service:** $997+ Website Growth Upgrade, subject to Phase 01 validation. Pricing on the website is unchanged.

---

## 0. Phase 01 decisions (owner, 2026-12-05)

The independent review kept: the three separate scores, evidence requirements, coverage thresholds, manual review, suppression controls and the non-destructive integration approach.

| # | Decision | Where it is implemented |
|---|---|---|
| 1 | Category weights stay 35 conversion / 20 trust / 20 local / 25 technical | `rubric.js` `GS_CATEGORIES`; test *category maxima* |
| 2 | Conversion check weights **C1 6, C2 5, C3 6, C4 9, C5 4, C6 2, C7 1, C8 2**. Other categories unchanged for initial calibration | `rubric.js` v`2.0.0-draft.3`; test *Phase 01 conversion check weights*; §4 |
| 3 | Qualification weights: industry 15, geography 5, website/platform 10, maturity/reputation 15, commercial value/job economics 15, financial 15, growth intention/capacity 15, decision-maker access 10. **Unknown financial information stays unknown; no revenue or affordability estimates from appearance or review count** | `qualification.js`; `tests/qualification.test.mjs`; §7 |
| 4 | Markets: **Highlands County → Central Florida → statewide Florida**. Geography is a preference, not an exclusion | `QS_GEO_TIERS`; test *geography is a preference* |
| 5 | Prefer **25+ genuine Google reviews** and **2+ years** operating; documented exceptions allowed | `QS_MATURITY`, exception record; test *maturity* |
| 6 | Google Business Profile research stays **manual**. **No Places API purchase** | §8, §9 |
| 7 | **Keep the existing Lead Score** until the qualification system is calibrated; later, a non-destructive transition to separate Qualification and Engagement tracking | §7.3 |
| 8 | A detected third-party form is **"present but functionally unverified"** unless an authorized test establishes it works | Superseded in scoring by #12; wording kept. §5 rule 10 |
| 9 | The **free reviewed Growth Snapshot** is the primary proposed lead magnet for the $997+ Website Growth Upgrade | §9a |

**Final decisions (owner, 2026-12-05, second review).** All evidence, suppression, authorization, testing and historical-data safeguards are retained.

| # | Decision | Where it is implemented |
|---|---|---|
| 10 | Geography points accepted: **Highlands County 5, Central Florida acquisition region 3, remaining Florida 1.5, outside Florida 0** | `QS_GEO_TIERS`; test *Phase 01 geography* |
| 11 | **Central Florida acquisition region** = Polk, Hardee, DeSoto, Hillsborough, Orange, Osceola, Lake, Seminole, Pasco, Pinellas, Sumter, Manatee. Highlands County is its own priority tier. An operational sales territory, **not** an official geographic definition | `QS_CENTRAL_FLORIDA_COUNTIES`, `qsGeoTierFor`; §7.2 |
| 12 | **C4 scoring:** authorized test confirms it works **9** · present but functionally unverified **5, explicitly provisional** · authorized test confirms failure **0** · confirmed absence of a usable pathway **0** · insufficient evidence **unknown** | `rubric.js` `gsJudgeC4`; tests *C4 outcomes* and *never "complete"*; §4, §5 rule 10 |
| 13 | A provisional qualification score **never** automatically makes a prospect sales-ready. Commercial suitability, evidence coverage and permitted contact channels are reviewed separately | `qsSalesReadiness`; `salesReady: false` on every score; tests *no score makes a prospect sales-ready*, *sales readiness needs a recorded review*; §7.4 |
| 14 | **Freeze** further Growth Snapshot feature development until security containment, CRM identification and staging acceptance are complete | Banner above; §11 |

---

## 1. Problem

Phase 01 found that the existing CRM audit and lead score can't support a commercial conversation with home-service businesses.

- **The Website Audit (`CRM_Audits.gs`) is technical only.** It fetches one page and scores mobile viewport, SEO tags, a fetch-time/HTML-size heuristic and image alt text. It says nothing about whether the site turns visitors into calls and booked jobs, whether it builds trust, or whether the business is visible locally.
- **The Lead Priority Score (`CRM_Scoring.gs`) mixes concerns.** 30 of its 100 points come straight from the technical audit score, and the rest from priority, contact data and engagement. A high or low number doesn't say whether the prospect *fits*, or how big the *opportunity* is.

## 2. Three separate scores

| | **Technical Website Score** (existing) | **Growth Snapshot Score** (new) | **Prospect Qualification Score** (new, proposed) |
|---|---|---|---|
| Answers | Is the site technically sound on the checks we can verify from one fetch? | How well does the online presence support winning local customers, and where are the evidenced gaps? | Is this business a good fit for the $997+ upgrade? |
| Source | `auditUrl_` in `CRM_Audits.gs`, **unchanged** | `rubric.js` scoring of evidenced check results across 4 categories | Fit criteria (§7) |
| Stored in | `Website Audits` → `Score` (unchanged) | New `Growth Snapshots` and `Growth Snapshot Evidence` sheets | New `Qualification Score` columns (later phase) |
| Scale | 0–100 | 0–100 **plus coverage %**; no score below 60% coverage | 0–100 plus coverage % |
| Must **not** | change meaning or weights | read the Technical Score total or the Lead Score; estimate revenue or losses | take the Growth Snapshot or Technical Score total as an input |

**Separation rules:**
1. No score is computed from another score's **total**.
2. The Growth Snapshot's *Technical performance* category reuses the existing audit's **observations** (HTTPS, viewport, SEO tags and so on), re-weighted inside its own 25 points. It never reuses the audit's overall `Score`.
3. Any combined "priority view" is a display decision, shown as separate columns side by side. It is never a blended number written back into a record.
4. The **existing Lead Priority Score stays exactly as it is** in this phase. Whether it should eventually be reconciled with the qualification score is an open decision (§12).

## 3. What stays untouched
- `CRM_Audits.gs` (both the `main` and `crm/revenue-automation` versions, including the revenue branch's manual-audit fallback and *Website Audit State*), the `Website Audits` schema, and `AUDIT_WEIGHTS`.
- `CRM_Scoring.gs` and the Lead Score / Score Tier / Score Reasons columns.
- The outreach preparation engine (Tavily + Gemini) and its outputs.
- All existing Prospects data. Growth Snapshot only **adds** sheets and, at most, two cached columns (§6).

## 4. Rubric (100 points)

Methods:
- **automated**: deterministic read of fetched HTML/HTTP.
- **automated_heuristic**: keyword or pattern detection; may miss or misread, so it is always labelled as a heuristic.
- **existing_audit**: an observation already produced by `auditUrl_`.
- **manual**: human review.
- **external_data**: Google Business Profile or PageSpeed Insights, recorded with source and date.

### Customer conversion: 35
| ID | Check | Pts | Method |
|---|---|---|---|
| C1 | Click-to-call (`tel:`) link on homepage | 6 | automated |
| C2 | Phone number/call button visible on the first mobile screen | 5 | manual |
| C3 | Clear primary call to action (call / quote / schedule / book) | 6 | heuristic |
| C4 | Online quote or booking path (form or scheduling tool). Scored by outcome (rule 10): **9** confirmed working by authorized test, **5 provisional** present but unverified, **0** failure confirmed by authorized test or absence confirmed by manual review, otherwise unknown | 9 | heuristic + manual/authorized test |
| C5 | Pages for core services (industry vocabulary) | 4 | heuristic |
| C6 | Emergency/after-hours availability stated (N/A only if confirmed not offered) | 2 | heuristic |
| C7 | Financing, offers, warranties or guarantees | 1 | heuristic |
| C8 | Business hours stated | 2 | automated |

### Trust and credibility: 20
| ID | Check | Pts | Method |
|---|---|---|---|
| T1 | Licence, insurance or certifications **stated** (verification is a separate manual note) | 5 | heuristic |
| T2 | Reviews/testimonials on the site | 4 | heuristic |
| T3 | Google Business Profile rating and review count | 5 | external_data |
| T4 | Business identity: name, phone, address or service area | 3 | automated |
| T5 | Real photos of team/vehicles/jobs (not stock) | 3 | manual |

### Local market visibility: 20
| ID | Check | Pts | Method |
|---|---|---|---|
| L1 | Google Business Profile present, category matches the trade | 6 | external_data |
| L2 | Service area/towns named on the site | 4 | heuristic |
| L3 | LocalBusiness / HVACBusiness / Plumber / RoofingContractor structured data | 3 | automated |
| L4 | Name/address/phone consistent with the Business Profile | 3 | manual |
| L5 | Trade term + served location in title or H1 | 4 | automated |

### Technical performance: 25
| ID | Check | Pts | Method |
|---|---|---|---|
| P1 | HTTPS | 4 | existing_audit |
| P2 | Mobile viewport (not a render test) | 4 | existing_audit |
| P3 | Fetch-time / HTML-size heuristic (not Core Web Vitals) | 4 | existing_audit |
| P4 | Core Web Vitals via PageSpeed Insights (mobile) | 4 | external_data |
| P5 | Title, meta description, single H1 | 3 | existing_audit |
| P6 | robots.txt and sitemap reachable | 2 | existing_audit |
| P7 | No broken internal links (sample of ≤5, not a crawl) | 2 | existing_audit |
| P8 | Image alt text | 2 | existing_audit |

**Coverage by method:** automated, heuristic and existing-audit checks total **74 points**. Manual and external checks (C2, T3, T5, L1, L4, P4) total **26 points** (C2 rose to 5 in Phase 01). An automated-only snapshot is therefore at most 74% covered and always labelled *provisional* until manual review and Business Profile data are added. This is intended.

## 5. Scoring rules: unknown is never a defect

Enforced in `rubric.js` and its tests (`tests/growth-snapshot.test.mjs`, 13 tests):

1. **Five statuses:** `pass`, `partial` (with a fraction strictly between 0 and 1), `fail`, `unknown`, `not_applicable`.
2. **Evidence or it didn't happen.** A pass, partial or fail result needs `evidence = { source, observed, at }`. Without it, the result is **unknown**, never fail. A missing result is unknown.
3. **Unknown points are excluded** from both earned and assessed points, and listed under "Not yet assessed (no conclusion drawn)".
4. **Not applicable** is allowed only on checks flagged `allowsNA` (C6, C7) and needs evidence of why (e.g. "owner confirmed no emergency service"). It removes the points from the applicable total.
5. **Coverage** = assessed ÷ applicable points.
   - Complete: ≥ 90%.
   - Provisional: 60–89%.
   - Insufficient data: below 60%. **No headline score is produced at all.**
6. **Headline score** = earned ÷ assessed × 100, always shown with coverage, e.g. "62/100 (provisional: 75% of applicable checks assessed)". Category lines show earned, assessed, maximum and unknown points.
7. **Findings** come only from evidenced `fail` or `partial` results, and quote the observation and its source.
8. **No estimates.** Results whose evidence or notes contain money amounts, revenue or loss language, or conversion-rate claims ("$4,000/month", "losing jobs", "40% of visitors leave") are rejected as unknown. The snapshot reports **observations**, never projected revenue, lost calls, conversion rates or industry-average losses.
9. **Heuristics are labelled.** Every finding carries its method; heuristic findings are presented as "not detected on the homepage", not as "missing".
10. **C4: forms are present, not proven.** C4 is scored from structured evidence, never from a free status:

    | Evidence | Points | Wording |
    |---|---|---|
    | Pathway present + **authorized test** confirms it works | 9 | "functionality confirmed by authorized test (date)" |
    | Pathway present, no authorized test (including third-party embeds, and including unverified "it works" claims) | **5, provisional** | "present but functionally unverified; provisional 5/9" |
    | Pathway present + **authorized test** confirms failure | 0 | "failure confirmed by authorized test (date)" |
    | **Absence confirmed by manual review** (`absenceConfirmed { by, at }`) | 0 | "no usable pathway (confirmed by manual review)" |
    | Automated "not detected", a "broken" claim without an authorized test, a test without an outcome, or no pathway evidence | **unknown** | listed under "not yet assessed" |

    An **authorized test** means the business's written permission to submit a test enquiry, recorded as `authorizedTest { by, at, reference }`. We never submit a prospect's form otherwise. A snapshot containing a provisional result is **never "complete"**, even at 100% coverage; the summary lists "Provisional results".

## 6. Data model (additive)

**`Growth Snapshots`**: append-only, one row per snapshot run.
`Snapshot ID | Business | Website | Industry Profile | Date | Rubric Version | Status (complete/provisional/insufficient_data) | Score | Coverage % | Conversion (earned/assessed/max) | Trust | Local | Technical | Findings (text) | Not Assessed (text) | Run By | Notes`

**`Growth Snapshot Evidence`**: one row per check result, for audit trail and re-scoring.
`Snapshot ID | Check ID | Status | Fraction | Observed | Source | Observed At | Method | Recorded By | Note`

**Prospects (optional cached columns, added with the existing `ensureHeaders_` pattern):** `Growth Snapshot` (e.g. `62 provisional 75%`), `Snapshot Date`. The source of truth stays in the snapshot sheets.

Rows are matched to prospects on Business + Website, as `Website Audits` already does. **Snapshots never write to `Website Audits`, `Lead Score` or any existing column.**

## 7. Prospect Qualification Score (Phase 01 weights)

Reference core: `src/growth-snapshot/qualification.js` (`QS_VERSION 1.0.0-draft.2`), with 14 contract tests. It measures **fit** for the $997+ Website Growth Upgrade. It never reads the Growth Snapshot, Technical Website Score or Lead Score totals, and the website's *quality* belongs to the Growth Snapshot, not here.

| ID | Criterion | Pts | Scored from | Unknown when |
|---|---|---|---|---|
| Q1 | Target industry (HVAC, Plumbing, Roofing) | 15 | CRM `Industry` | Blank. A non-target industry scores 0 here but is **not** excluded |
| Q2 | Geographic suitability | 5 | County + state → tier (§7.2): **Highlands County 5**, Central Florida acquisition region 3, remaining Florida 1.5, outside Florida 0. Never an exclusion. State is required (Orange, Lake and others also exist outside Florida); an explicit tier that contradicts the county is rejected | Location not recorded |
| Q3 | Website and platform suitability | 10 | Has a live site the business controls and can upgrade (not a locked franchise/corporate platform) | Not checked |
| Q4 | Business maturity and reputation | 15 | **25+ genuine Google reviews** and **2+ years** operating: both = 15, one = 7.5, neither = 0. Review count must be **manually** checked from the Business Profile. **Documented exception** (reason, approver, date) = 15, listed in the summary | Either figure missing, or reviews not manually checked |
| Q5 | Commercial value and job economics | 15 | **Observed** service mix (replacements, installations, emergency work…). No ticket-size or revenue estimates | Not researched |
| Q6 | Financial suitability | 15 | **Only** what the prospect **stated** (inquiry budget answer, discovery call) or the owner **documented** | **Everything else.** Website polish, photos, vehicles, review count, rating, location, industry averages and AI research are rejected as evidence |
| Q7 | Growth intention and operational capacity | 15 | Stated by the prospect, or observed (e.g. a hiring post) | Not discussed or observed |
| Q8 | Decision-maker accessibility | 10 | Named owner/decision-maker with direct phone or email (CRM) | — |
| Gate | Archived, Do Not Contact, Closed — Lost / Not Interested, Archived Date, or Suppression List | — | Same statuses as `CRM_Suppression.gs` (test-enforced) → **excluded, not scored** | — |

### 7.1 Rules
- Evidence `{ source, observed, at, method }` is required. Otherwise the criterion is unknown. Same coverage gates as §5: ≥ 90% complete, 60–89% provisional, < 60% no score.
- Unknown lowers **coverage**, not the score. A prospect whose finances are unknown can still be "provisional 100" on what *is* known; the summary shows "Financial suitability: unknown".
- Revenue, profit or income estimates are rejected in every criterion. A **stated** budget (e.g. "owner said $1,500–$3,000 is approved") is the only kind of money figure accepted, and only in Q6.

### 7.2 Markets (operational sales territory, not an official geographic definition)
| Tier | Counties | Q2 points |
|---|---|---|
| 1. Highlands County (priority) | Highlands | 5 |
| 2. Central Florida acquisition region | Polk, Hardee, DeSoto, Hillsborough, Orange, Osceola, Lake, Seminole, Pasco, Pinellas, Sumter, Manatee | 3 |
| 3. Remaining Florida | every other Florida county | 1.5 |
| 4. Outside Florida | — | 0 |

Prospects in every tier remain eligible; geography only orders priority. County names are matched case-insensitively, with or without "County" ("DeSoto" = "De Soto").

### 7.3 Lead Score transition (non-destructive, after calibration)
1. **Now:** the existing `Lead Score`, `Score Tier` and `Score Reasons` stay exactly as they are and keep driving current views.
2. **Calibration:** add `Qualification Score`, `Qualification Status`, `Qualification Coverage` and `Qualification Notes` columns (append-only, `ensureHeaders_`). Compute them in **parallel** for the calibration set, then compare rankings with the Lead Score and with the owner's judgement.
3. **Engagement:** add a separate `Engagement Score` from the Lead Score's non-website parts (contact data, follow-up due, status progression, recent activity), so engagement is no longer mixed with the 30-point audit coupling.
4. **Switch (approval):** views and the Command Center sort by Qualification + Engagement. `Lead Score` is kept, frozen, then hidden. It is **never deleted or overwritten**. A rename or retirement needs separate approval.

### 7.4 Sales readiness is a separate human review
- `qsScoreProspect` always returns `salesReady: false`, and its summary always says "Sales readiness: not determined by this score".
- `qsSalesReadiness(q, review)` returns *ready* only when a recorded review (`reviewedBy`, `reviewedAt`) covers all three:
  1. **commercial suitability**: suitable or not suitable;
  2. **evidence coverage accepted**: the reviewer has seen the unknowns;
  3. **permitted contact channels**, from consent and suppression records. SMS needs recorded SMS consent (`SMS-CONSENT.md`), otherwise it is dropped.
- Other outcomes:
  - **needs_review**: no review, or any element missing;
  - **not_ready**: judged not suitable;
  - **not_scored**: below 60% researched;
  - **excluded**: suppressed. A review cannot override suppression.
- A provisional score can become *ready* only through such a review, and the result keeps showing that it was provisional.

## 8. Pipeline

```
Prospect (Business, Website, Industry, City)
   │
   ├─▶ Collector (automated, one homepage fetch + existing auxiliary checks)
   │     • reuses auditUrl_ observations: needs an additive `raw` field in its return
   │       value (no change to the saved Website Audits row) or a shared fetch helper
   │     • industry-profile heuristics for C1, C3–C8, T1, T2, T4, L2, L3, L5
   │     • never submits forms, never logs in, one page plus the existing ≤5 link checks
   ├─▶ Manual review dialog (C2, T5, L4, plus N/A confirmations): reviewer enters observed + date
   ├─▶ External data (T3, L1, P4): v1 = manual entry from the public Business Profile and the
   │     PageSpeed Insights web UI, with date; optional APIs later (see §9)
   ▼
rubric.js gsScoreSnapshot()  ──▶  Growth Snapshots + Evidence sheets (append-only)
   ▼
gsFormatSummary() → CRM cell / internal review → (later) client-facing report
```

## 9. Integration requirements

| Area | Requirement |
|---|---|
| **CRM / Apps Script** | New files `CRM_GrowthSnapshot.gs` (menu: *Run Growth Snapshot (selected)*, *Record Manual Snapshot Checks*) and `GrowthSnapshot_Rubric.gs` (= `rubric.js`, pasted unchanged). Sheets created on first use. Batch runs reuse the existing resumable-batch pattern (6-minute execution limit, UrlFetch daily quotas). Built and accepted in the **staging CRM** first (`STAGING-AND-ACCEPTANCE.md`). |
| **Version alignment** | Decide which CRM line is canonical (`main` vs `crm/revenue-automation`) **before** building. The collector integrates with `auditUrl_`, which differs between the two. |
| **Existing audit** | One additive change only: `auditUrl_` also returns a `raw` observations object (booleans and counts it already computes). Saved rows, labels, weights and scores are unchanged, and regression suites must stay green. |
| **Lead scoring** | No change in v1. The Qualification Score (§7) is a separate later deliverable. |
| **Outreach automation (Tavily/Gemini)** | May cite snapshot findings only by quoting evidenced findings verbatim. AI-generated text must never create, upgrade or "fill in" a check result. Apply the §5.8 claim filter to generated outreach drafts too. |
| **External data** | Google Business Profile: **manual research (decided, Phase 01)**. **No Places API purchase.** PageSpeed Insights API: available with a free API key and daily quota (*verify current quota*). Store the key in Script Properties, never in code. |
| **Website** | No public change yet. The lead-magnet request form (§9a) is a later stage, through the existing `/api/inquiry`. |
| **$997+ Website Growth Upgrade** | Findings map to *scope candidates* (conversion C1–C8, trust T1–T5, local L2/L3/L5, technical P1–P8). The snapshot shows what was observed and what the upgrade would address. It does not justify the price with projected returns. Offer copy and pricing-page changes wait for Phase 01. |
| **Privacy / data location** | Snapshot data (public web observations, Business Profile figures) lives only in the CRM spreadsheet, never in GitHub (consistent with `PROSPECT-DATA-MIGRATION.md`). |
| **Contact rules** | Running a snapshot never contacts the business. Any outreach that uses it follows the Suppression List and `SMS-CONSENT.md`. |

## 9a. Primary lead magnet: the free reviewed Growth Snapshot (decided, Phase 01)

**Purpose:** the main way prospects enter the funnel for the $997+ Website Growth Upgrade.

**Flow (proposed; built after Phase 00 and GS-1 calibration):**
1. **Request:** a "Free Growth Snapshot" form on the website, sent through the existing `/api/inquiry` as a new inquiry type `growth_snapshot`. It collects business name, website, industry, city/county, contact, an optional budget range (that is Q6's only legitimate source) and versioned consent.
2. **Gate:** suppression check, then target-industry and market priority (preference, not exclusion). Any follow-up offer needs the sales-readiness review (§7.4); a score alone never triggers outreach.
3. **Assess:** automated collector, then **manual review** (C2, T5, L4, Business Profile research). The status must reach at least *provisional*.
4. **Review:** the owner approves the wording. No instant, unreviewed automated report is ever sent.
5. **Deliver:** by email, with:
   - the score and coverage;
   - evidenced observations, with forms worded as "present but functionally unverified";
   - "not yet assessed" items;
   - which observations the $997+ upgrade would address.
   
   **No revenue, lost-lead or conversion-rate claims.**
6. **Follow-up:** owner-initiated, honouring email/SMS consent (`SMS-CONSENT.md`).

**Requires before launch:** Phase 00 release, GS-1 calibration, owner-approved report template and page copy, Phase 01 offer copy. **No pricing page changes are made by this work.**

## 10. Validation before relying on heuristics

1. **Calibration set:** the 10 current HVAC/plumbing/roofing prospects. A reviewer records each check manually; the collector runs independently.
2. **Agreement threshold:** a heuristic check is enabled for automated scoring only if it agrees with manual review on ≥ 9 of 10 sites. Otherwise it stays `manual` until improved.
3. **Owner spot check:** the owner reviews three full snapshots (one per industry) for wording before any snapshot is shown to a prospect.
4. **Regression:** existing CRM suites plus the rubric contract tests run in CI.

## 11. Sequencing: Phase 00 blockers come first (freeze in force)

Growth Snapshot work starts only after these are resolved:
1. Cloudflare dashboard findings (which project serves the domain, build output, DNS/TLS); WAF rule, Pages Access policy, `rcs-1` `workers.dev` off.
2. Repository privatization decision, and the prospect-data migration steps 1–4.
3. Confirming the canonical CRM version in Apps Script.
4. Staging CRM + inquiry intake acceptance (`STAGING-AND-ACCEPTANCE.md`), then merge approval for `reconstruction/phase-00`.

Then:

| Stage | Scope | Depends on |
|---|---|---|
| GS-1 | Collector + manual review dialog + sheets, in the staging CRM; calibration (§10) | Blockers 3–4 |
| GS-2 | External data entry (manual), optional PageSpeed Insights API | GS-1 |
| GS-3 | Prospect Qualification Score in the staging CRM, run in parallel with Lead Score (§7.3 step 2), with the sales-readiness review dialog (§7.4) | Freeze lifted; weights and territory decided (§0) |
| GS-4 | **Free reviewed Growth Snapshot lead magnet** (§9a): request form, review workflow, report template | GS-1 calibration, owner wording approval, Phase 01 offer |
| GS-5 | Engagement Score and Lead Score transition (§7.3 steps 3–4) | GS-3 calibration, approval |

## 12. Decisions: resolved and remaining
**Resolved (§0):**
- category and conversion weights;
- qualification weights;
- markets;
- maturity thresholds;
- manual Business Profile research with no Places API;
- Lead Score preserved, with a transition plan;
- third-party form wording;
- the lead magnet;
- geography points and the Central Florida acquisition region;
- C4 outcome scoring;
- sales readiness as a separate review;
- the development freeze.

**Remaining (after the freeze is lifted):**
1. Whether to request a free PageSpeed Insights API key, or keep P4 manual.
2. The lead-magnet report template and page copy (owner wording approval).
3. Recalibrating the trust/local/technical check weights after the first 10 calibration snapshots.
