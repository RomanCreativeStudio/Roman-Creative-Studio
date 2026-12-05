# Growth Snapshot 2.0: Architecture & Integration Requirements

**Status:** Architecture draft plus a tested reference scoring core (`src/growth-snapshot/rubric.js`). **Nothing is installed in the CRM. No live CRM record, production page or price is changed.** Implementation is sequenced **after** the Phase 00 security and deployment blockers (§11).
**Initial target industries:** HVAC, plumbing, roofing. **Proposed flagship service:** $997+ Website Growth Upgrade, subject to Phase 01 validation. Pricing on the website is unchanged.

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
| C2 | Phone number/call button visible on the first mobile screen | 4 | manual |
| C3 | Clear primary call to action (call / quote / schedule / book) | 5 | heuristic |
| C4 | Online quote or booking path (form or scheduling tool). **Forms are never test-submitted** | 7 | heuristic |
| C5 | Pages for core services (industry vocabulary) | 5 | heuristic |
| C6 | Emergency/after-hours availability stated (N/A only if confirmed not offered) | 3 | heuristic |
| C7 | Financing, offers, warranties or guarantees | 3 | heuristic |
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

**Coverage by method:** automated, heuristic and existing-audit checks total **75 points**. Manual and external checks (C2, T3, T5, L1, L4, P4) total **25 points**. An automated-only snapshot is therefore at most 75% covered and always labelled *provisional* until manual review and Business Profile data are added. This is intended.

## 5. Scoring rules: unknown is never a defect

Enforced in `rubric.js` and its tests (`tests/growth-snapshot.test.mjs`, 10 tests):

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

## 6. Data model (additive)

**`Growth Snapshots`**: append-only, one row per snapshot run.
`Snapshot ID | Business | Website | Industry Profile | Date | Rubric Version | Status (complete/provisional/insufficient_data) | Score | Coverage % | Conversion (earned/assessed/max) | Trust | Local | Technical | Findings (text) | Not Assessed (text) | Run By | Notes`

**`Growth Snapshot Evidence`**: one row per check result, for audit trail and re-scoring.
`Snapshot ID | Check ID | Status | Fraction | Observed | Source | Observed At | Method | Recorded By | Note`

**Prospects (optional cached columns, added with the existing `ensureHeaders_` pattern):** `Growth Snapshot` (e.g. `62 provisional 75%`), `Snapshot Date`. The source of truth stays in the snapshot sheets.

Rows are matched to prospects on Business + Website, as `Website Audits` already does. **Snapshots never write to `Website Audits`, `Lead Score` or any existing column.**

## 7. Prospect Qualification Score (proposal: fit only)

| Criterion | Pts | Evidence | Unknown when |
|---|---|---|---|
| Target industry (HVAC, Plumbing, Roofing in CRM `Industry`) | 30 | CRM field | Industry blank |
| Within the service area (owner-defined list of cities/counties) | 20 | CRM City vs list | City blank |
| Has a live website to upgrade (the $997+ offer presumes one; no website means a different offer) | 10 | Last audit reachable | Never audited |
| Established business (Business Profile review count ≥ owner-set threshold; years in business stated) | 20 | external / site | Not looked up |
| Reachable decision-maker (named contact + phone or email) | 10 | CRM fields | — |
| Budget fit (inbound budget answer, or owner note) | 10 | Inquiry / note | Not asked |
| **Hard gate:** Archived, Do Not Contact, Closed, or on the Suppression List → not scored, "excluded" | — | Status / Suppression List | — |

The same evidence and coverage rules as §5 apply. Weights and thresholds are **Phase 01 inputs**, not final. It deliberately ignores website quality: "how much the site needs work" is the Growth Snapshot's job, shown next to it, never folded in.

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
| **External data** | Google Business Profile: manual lookup in v1. The Places API is billable beyond free credits (**owner decision; no purchase**). PageSpeed Insights API: available with a free API key and daily quota (*verify current quota*). Store the key in Script Properties, never in code. |
| **Website** | No public change in v1. A future "Free Growth Snapshot" request form would go through the existing `/api/inquiry` (new type, consent recorded) and deliver a **reviewed** report by email, never an instant unreviewed automated report. |
| **$997+ Website Growth Upgrade** | Findings map to *scope candidates* (conversion C1–C8, trust T1–T5, local L2/L3/L5, technical P1–P8). The snapshot shows what was observed and what the upgrade would address. It does not justify the price with projected returns. Offer copy and pricing-page changes wait for Phase 01. |
| **Privacy / data location** | Snapshot data (public web observations, Business Profile figures) lives only in the CRM spreadsheet, never in GitHub (consistent with `PROSPECT-DATA-MIGRATION.md`). |
| **Contact rules** | Running a snapshot never contacts the business. Any outreach that uses it follows the Suppression List and `SMS-CONSENT.md`. |

## 10. Validation before relying on heuristics

1. **Calibration set:** the 10 current HVAC/plumbing/roofing prospects. A reviewer records each check manually; the collector runs independently.
2. **Agreement threshold:** a heuristic check is enabled for automated scoring only if it agrees with manual review on ≥ 9 of 10 sites. Otherwise it stays `manual` until improved.
3. **Owner spot check:** the owner reviews three full snapshots (one per industry) for wording before any snapshot is shown to a prospect.
4. **Regression:** existing CRM suites plus the rubric contract tests run in CI.

## 11. Sequencing: Phase 00 blockers come first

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
| GS-3 | Prospect Qualification Score | Phase 01 weights |
| GS-4 | Client-facing snapshot report / lead magnet | GS-1 calibration, owner wording approval, Phase 01 offer |

## 12. Open decisions (owner / Phase 01)
1. Final category weights: the 35/20/20/25 split as given, and the per-check points in §4, which are a proposal.
2. Service-area list, and the review-count threshold for "established".
3. Long-term fate of the existing Lead Priority Score: keep as an engagement/priority score alongside the qualification score, or retire it in favour of a separate *Fit* + *Engagement* pair.
4. Whether to pay for Places API access, or keep Business Profile data manual.
5. Whether a public "Free Growth Snapshot" offer is part of the $997+ funnel.
