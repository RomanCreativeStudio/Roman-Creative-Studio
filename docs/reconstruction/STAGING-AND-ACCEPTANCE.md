# Staging CRM Integration & Live Acceptance-Test Checklist

**Principle:** previews talk to a **staging CRM**; only production talks to the real CRM. Cloudflare Pages keeps separate **Preview** and **Production** variables, which makes this a configuration choice, not a code change.

## 1. Build the staging CRM (owner, about 15 minutes, no cost)

Use a **fresh, blank** spreadsheet rather than *File → Make a copy* of the live CRM. A copy would duplicate real prospect data into another file.

| # | Step | Check |
|---|---|---|
| S1 | Create a new Google Sheet named **"RCS CRM — STAGING"** in the same Google account. | Empty sheet |
| S2 | *Extensions → Apps Script.* Paste the **same CRM files that are live in production** (see `PROSPECT-DATA-MIGRATION.md` step 1), plus `CRM_Inquiries.gs` and `CRM_Suppression.gs`. | Files present |
| S3 | Run `buildRCSCRM`. | 11 CRM sheets created |
| S4 | Script Properties: `INQUIRY_WEBHOOK_SECRET` = a **new** random value (≥32 chars), different from production. Leave `INQUIRY_NOTIFY_EMAIL` blank, or set it to the owner with a "[STAGING]" mail filter. Do **not** add `GITHUB_TOKEN`; set `PROSPECT_SYNC_DISABLED=true`. | Properties set |
| S5 | *Deploy → New deployment → Web app* (Execute as: Me; Access: Anyone). Copy the URL. | Opening the URL shows `{"ok":true,"service":"rcs-crm-inquiry-intake"}` |
| S6 | Cloudflare → Pages → *Settings → Variables and Secrets* → **Preview** environment: `CRM_WEBHOOK_URL` = staging URL, `CRM_WEBHOOK_SECRET` = staging secret. **Leave Production empty for now.** | Preview vars only |
| S7 | Turnstile: either a separate staging widget, or the production widget with `roman-creative-studio.pages.dev` added as a hostname. Set the Preview `TURNSTILE_SECRET_KEY`. | — |
| S8 | Trigger a new preview build of `reconstruction/phase-00` (push, or *Retry deployment*). Variables apply only to builds made after they are set. | New preview deployment |

**Isolation check:** at no point should the Production environment hold staging values, or the reverse. Name the secrets clearly in your password manager.

## 2. Automated checks (run first, every time)

```bash
npm test                     # unit, CRM, suppression, rollback-guard, links
npm run test:e2e             # browser tests through the real Function code
node scripts/verify-deployment.mjs https://reconstruction-phase-00.roman-creative-studio.pages.dev
node scripts/rollback-guard.mjs <commit-of-deployment-under-test>
```

## 3. Preview acceptance tests (against the STAGING CRM)

Mark test data clearly: use the first name **"TEST"** and an address you control. Never use a real prospect's details.

| ID | Test | Expected result | Pass |
|---|---|---|---|
| B1 | Contact form, all required fields, marketing box **unchecked** | Success message; one **Inquiries** row: Type `contact`, Status `New`, Marketing Consent `No`, SMS Consent `No (not collected)` | ☐ |
| B2 | Contact form, marketing box **checked** | Row has Marketing Consent `Yes`, the exact Consent Text, a Consent Version and timestamp | ☐ |
| B3 | Booking form, weekday 3+ days out, "Afternoon" | Message says **not a confirmed appointment**; row: Type `booking`, Status `Appointment Requested`, date, time window and Time Zone filled | ☐ |
| B4 | Booking with a weekend date / a past date | Inline error; no request sent; no row | ☐ |
| B5 | Newsletter sign-up | Success; row Type `newsletter`, Marketing Consent `Yes` | ☐ |
| B6 | Submit the contact form twice quickly (double-click) | One row only (button disables; duplicate Submission IDs are not repeated) | ☐ |
| B7 | **Failure mode:** archive the staging Web App deployment, then submit | Red error "Your message was NOT sent … email …"; input kept; **no success message** | ☐ |
| B8 | **Failure mode:** put a wrong `CRM_WEBHOOK_SECRET` in Preview, redeploy, submit | Same honest error; no row | ☐ |
| B9 | **Failure mode:** remove `CRM_WEBHOOK_URL`, redeploy, submit | Same honest error; `/api/health` shows `crmWebhook:false` | ☐ |
| B10 | Turnstile: submit with the widget unsolved (if visible) | "Please complete the verification check"; no row | ☐ |
| B11 | Burst: 8 contact submissions within 1 minute from one connection | Later ones are refused (WAF block page or "Too many submissions"); no false success | ☐ |
| B12 | Keyboard only: tab through each form, submit with errors | Focus moves to the first invalid field; errors are read out (screen reader optional) | ☐ |
| B13 | Phone (real device, iOS and Android if available): each form | Usable without zooming; date picker works; no sideways scroll | ☐ |
| B14 | Owner notification (if `INQUIRY_NOTIFY_EMAIL` set) | Email arrives at the owner only; booking subject says "unconfirmed"; phone line says no SMS consent; **nothing is sent to the test submitter** | ☐ |
| B15 | Internal files on the preview URL **and** a deployment hash URL: `/outreach/prospects.csv`, `/agency/README.md`, `/crm/Code.gs`, `/README.md`, `/design-system.html` | 404 page for each | ☐ |
| B16 | Security headers on the preview (`curl -sI <url>`) | CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy present | ☐ |
| B17 | `rcs-1` (if kept): its `*.workers.dev` URL + `/outreach/prospects.csv` | 404 | ☐ |

### CRM suppression tests (staging CRM, no website involved)

| ID | Test | Expected result | Pass |
|---|---|---|---|
| C1 | Add a TEST prospect (`Test Dental`, city `Testville`, website `testdental.example`), then *Archive Lead* | Status Archived + Archived Date | ☐ |
| C2 | *Import Prospects…* a CSV with `Test Dental PLLC,Dentists,Testville,https://www.testdental.example/` | Imported 0; "of which protected: 1"; **Suppression List** has a row for testdental.example | ☐ |
| C3 | Delete the archived TEST row from Prospects (staging only), then import the CSV again | Still imported 0, protected 1 | ☐ |
| C4 | Set `PROSPECT_SYNC_DISABLED=true`, click *Sync Prospects* | Message says sync is turned off; no GitHub request (check *Executions*) | ☐ |
| C5 | Run `reconcileProspectsCsvFromGithub` (if a token is available in staging) or `reconcileProspectsCsv_` with a pasted CSV | Log report only; no sheet changes | ☐ |

## 4. Production acceptance (after approval and merge only)

| ID | Step | Expected result | Pass |
|---|---|---|---|
| P1 | `node scripts/rollback-guard.mjs <merge commit>` | SAFE | ☐ |
| P2 | Production variables set (`CRM_WEBHOOK_URL`/`SECRET` = **production** CRM, Turnstile, `REQUIRE_TURNSTILE=true`), then redeploy | `/api/health` → `crmWebhook:true, turnstile:true` | ☐ |
| P3 | `node scripts/verify-deployment.mjs https://romancreativestudio.co --production` | All checks pass (including HSTS and the HTTP→HTTPS redirect) | ☐ |
| P4 | One TEST contact + one TEST booking on the live site | Rows in the **production** Inquiries sheet; type "TEST: acceptance" in Owner Notes (do not delete rows) | ☐ |
| P5 | B15 against `https://romancreativestudio.co` and `https://www.romancreativestudio.co` | 404s | ☐ |
| P6 | Check that a previous **unsafe** deployment is not the rollback target (Pages → Deployments) | Owner knows which deployments are unsafe (`DEPLOYMENT.md` §4) | ☐ |

**Sign-off:** owner name, date, preview commit, production commit, and any test marked failed with notes.
