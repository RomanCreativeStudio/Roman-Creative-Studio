# RCS Reconstruction — Phase 00 Engineering Report

**Branch:** `reconstruction/phase-00` (built on the owner's three documentation commits, ending at `858a549`)
**Date:** 2026-12-05
**Status:** Ready for owner review. **Not merged, not deployed.** No prospect records deleted, no subscriptions purchased, no customer communications sent. GoHighLevel not introduced.

---

## 1. Verified findings

### 1.1 Production source and hosting
- **The production source is the repository root.** The site is static HTML/CSS/JS with no build step: 11 root pages plus `services/`, `resources/`, `portfolio/` and public `assets/`. `public/` holds only a `.gitkeep`.
- **Cloudflare Pages project `roman-creative-studio` deploys this repo on every push**, production from `main` and previews from every other branch (GitHub check runs). A **second Cloudflare pipeline, Workers Builds `rcs-1`**, is connected to the same repo. Which one serves `romancreativestudio.co` could not be confirmed from here.
- **`rcs-1` published the whole repository.** Reproduced with Wrangler's dry run: with no config file, `rcs-1` was auto-configured as a static-assets Worker with assets directory `.`, so every repository file was public on its `*.workers.dev` URL and any domain routed to it. **Fixed on this branch** by `wrangler.jsonc`, which builds and uploads only the allowlisted `dist/` (verified by dry run). Pages Functions do not run on `rcs-1`, so forms on that host fail honestly.
- **GitHub Pages is not enabled** (`has_pages: false`). The old GitHub Pages workflow's deploy job failed on every push to `main`.
- **No Cloudflare build configuration exists in the repo.** If the Pages build output directory is the repo root (likely, since there was no build step), **every repository file is publicly downloadable**, including `agency/`, `crm/*.gs`, `outreach/prospects.csv` and internal brand templates. The old allowlist only applied to GitHub Pages. ⚠️ *Unverified against the live site: this environment cannot reach it.*
- **`_headers` security rules were probably inactive.** The rule began `romancreativestudio.co/*`. Cloudflare Pages host rules need the `https://` scheme, so it most likely matched nothing, leaving HSTS/CSP/X-Frame-Options unset. *(Verify with the script in §4.)*
- **Cache risk:** `_headers` served all JS/CSS as `immutable` for one year, which would pin stale scripts (including the old fake-success code) in returning visitors' browsers.

### 1.2 Forms and booking (confirmed in code)
- **Contact form (`contact.html`):** the inline handler hid the form and showed "Message Received!" **without validating or sending anything**. A second handler in `main.js` showed "Message Sent!" after a 1.2 s timer, also sending nothing.
- **Booking form (`book.html`):** showed "Request Received!" after a required-field check, sending nothing. There was no date/time selection, and no scheduling system exists.
- **Blog newsletter form (`blog.html`):** showed "You're on the list" without sending anything. *(Not in the original findings.)*

### 1.3 Growth Snapshot
- **Not found.** There is no "Growth Snapshot" page, form, script or document in any branch or any of the 199 commits in history (`main`, `reconstruction/phase-00`, `claude/*`, `crm/revenue-automation`). It may live outside this repo (a Cloudflare Worker such as `rcs-1`, the CRM spreadsheet, or a third-party tool), or under a different name. **It could not be inspected or tested.** See blockers.

### 1.4 Sensitive information scan (working tree + full history, all branches)
- **No live credentials found.** Patterns checked: Google/Gemini `AIza…`, GitHub `ghp_`/`github_pat_`/`gho_`, OpenAI/Stripe `sk-`/`sk_live_`, AWS `AKIA…`, Slack tokens/webhooks, SendGrid, Resend, private-key blocks, Apps Script web-app URLs, Sheets IDs, and generic `key/secret/token/password = "…"` assignments. No secret-like filenames (`.env`, `*.pem`, `.clasprc`, service-account JSON) ever committed.
- The only token-shaped strings are **test fixtures** (`'TEST-TOKEN-…'` in CRM test history).
- CRM API keys (Tavily, Gemini) are correctly read from **Script Properties**. `CRM_Sync.gs` has a `GITHUB_TOKEN = ''` **source constant**: it is empty and safe now, but it invites someone to paste a token into code. Recommended change below.
- **Business/personal data exposure:** `outreach/prospects.csv` (40 local businesses with contact names, emails, phones and internal sales assessments) and `agency/` (finances, pricing strategy, HR and sales playbooks) sit in a **public** GitHub repository and remain in its history. Commit author emails are also public (normal for GitHub).
- `invoice-template.html` contains only placeholders (`[Routing #]`, `[Account #]`).

### 1.5 Navigation, links, accessibility, mobile
- **Internal links:** 1,033 checked across 22 public pages, **0 broken** (`scripts/check-links.mjs`).
- Every public page has `lang`, a viewport tag, a single `<h1>`, alt text on all images, and no duplicate IDs. All pages except the three resource guides have a skip link and mobile navigation.
- **Mobile (iPhone 13 emulation):** no horizontal overflow on home, contact, book, pricing or the dentist services page. The navigation drawer opens and closes with an Escape-key and focus return.
- Minor, not changed: the resource guides lack the site nav/skip link; footers say "© 2025"; the contact form budget ranges ($3k–5k / 5k–8k / 8k–15k / 15k+) don't match `pricing.html` ($3,500 / $6,500 / $12k+); booking promises "within 4 business hours" while contact says "one business day".

### 1.6 Pricing
- `pricing.html` has no $997 website growth upgrade. **Not changed:** this is a business/content decision that needs the owner's exact offer, scope and wording.

---

## 2. Changes made on this branch

| # | Change | Files |
|---|---|---|
| 1 | **Genuine inquiry delivery.** Cloudflare Pages Function `POST /api/inquiry` validates server-side and forwards to the CRM. It returns success **only** when the CRM confirms storage. Failures say "Your message was NOT sent" and give the fallback email. | `functions/api/inquiry.js`, `src/inquiry-core.js` |
| 2 | **CRM intake.** Apps Script `doPost` appends to a new **Inquiries** sheet: shared-secret auth, idempotent, formula-injection-safe, append-only, optional owner-only notification. Prospects and all other sheets are untouched. | `crm/CRM_Inquiries.gs`, `crm/README.md`, `crm/Code.gs` (header comment only) |
| 3 | **Real forms on the frontend.** One script (`forms.js`) drives the contact, booking and newsletter forms. It handles client validation with accessible errors (`aria-invalid`, `aria-describedby`, focus), busy state, server field errors, and keeps the user's input on failure. The fake handlers were removed. | `assets/js/forms.js`, `assets/js/main.js`, `contact.html`, `book.html`, `blog.html`, `assets/css/components.css` |
| 4 | **Accurate booking.** The form now collects a preferred weekday date (next 90 days), a time window and the visitor's time zone. All copy says it is a **request**, not a confirmed appointment. A ready-made slot for an instant-booking link (`<meta name="rcs-booking-url">`) is in place and hidden until a URL is set. | `book.html`, `assets/js/forms.js` |
| 5 | **Spam protection & abuse limits.** Hidden honeypot field, minimum fill time (2.5 s) and form expiry, origin allowlist, 16 KB body cap, per-visitor rate limit (5 per 10 min, using a binding or KV when available), optional Cloudflare Turnstile verified server-side. | `src/inquiry-core.js` |
| 6 | **Consent tracking.** Every record stores a versioned consent block: the processing notice, marketing opt-in yes/no, the exact marketing text agreed to, and a timestamp. The contact-form opt-in is unchecked by default; the newsletter submission itself is the opt-in. | `src/inquiry-core.js`, `contact.html`, `blog.html` |
| 7 | **Public/private separation.** One policy file defines public vs internal paths. Edge middleware returns the site 404 for internal paths (`agency/`, `docs/`, `crm/`, `outreach/`, `*.md`, `*.csv`, `*.gs`, internal brand templates, tooling). Preview hosts get `noindex`. An allowlist build (`dist/`) is ready for the Cloudflare setting change. | `src/site-policy.js`, `functions/_middleware.js`, `scripts/build-public.mjs`, `robots.txt` |
| 8 | **Headers fixed.** Security headers apply to all paths; the CSP permits Turnstile; JS/CSS cache dropped to 1 day plus `?v=` version strings on every page; `/api/*` not cached. | `_headers`, all public `.html` (asset URLs only) |
| 9 | **Hosting references reconciled without deleting history.** The failing GitHub Pages workflow was replaced by a test-only CI workflow; its contents stay in Git history and are documented. Ten internal docs that described the site's own hosting as GitHub Pages got a dated Cloudflare note; original text kept. Client-hosting economics docs (which discuss GitHub Pages for *client* sites) were left alone. | `.github/workflows/ci.yml`, `agency/…` (10 files), `docs/operations/SEOStandards.md` |
| 10 | **Tests & verification.** Unit tests (validation, spam, rate limit, Turnstile, no false success under four CRM failure modes, secret never echoed), CRM intake tests, middleware/policy tests, browser end-to-end tests through the real Function code, link checker, local Pages emulator, and a read-only post-deploy verification script. | `tests/`, `scripts/`, `package.json` |
| 11 | **Privacy policy kept accurate.** It now discloses Cloudflare (hosting/form processing, optional Turnstile), Google Sheets storage, newsletter sign-ups and consent records. Minimal wording; **owner/legal review recommended**. | `privacy.html` |
| 12 | **`rcs-1` Worker limited to public files.** The first push of this branch broke the `rcs-1` build: auto-configuration refuses a root with a `functions/` folder. Added `wrangler.jsonc` (name `rcs-1`, custom build `node scripts/build-public.mjs`, assets `./dist`, 404 page). | `wrangler.jsonc` |
| 13 | **Runbook.** Cloudflare settings, secrets, DNS/TLS checklist, release and rollback procedures. | `docs/reconstruction/DEPLOYMENT.md` |

No working feature was rebuilt. The CRM's existing modules, menu and sheets are unchanged, and the existing 161-check Sprint 13 regression suite still passes.

## 3. Test results (run in this environment)

| Suite | Command | Result |
|---|---|---|
| Inquiry core + middleware + CRM intake | `npm run test:unit` | **32 / 32 pass** |
| Existing CRM regression (Sprint 13) | `npm run test:crm` | **161 / 161 pass** |
| Internal link check | `npm run test:links` | **1,033 links, 0 broken** |
| Public build leak check | `npm run build` | **Pass:** 39 allowlisted entries, no internal files |
| Browser end-to-end (Chromium) | `npm run test:e2e` | **10 / 10 pass:** contact success, CRM failure and CRM outage (no false success, input kept), empty submit blocked, too-fast refused, booking request recorded as "Appointment Requested" with "not confirmed" text, weekend date rejected, newsletter consent stored, internal files 404, mobile nav + no overflow |
| Deployment verification vs local emulator | `node scripts/verify-deployment.mjs http://localhost:8788` | **44 / 44 pass** |

**Not tested:** the real Cloudflare runtime, the real Apps Script Web App, and the live domain (no network access or credentials here). §4 of the runbook covers those checks on the preview before merge.

## 4. Unresolved blockers (need the owner)

1. **Cloudflare dashboard access.** In particular, confirm whether `rcs-1` is needed at all. If it isn't, disconnect its Git integration and disable its workers.dev URL (it has been publishing the full repository). Needed to confirm which project (`roman-creative-studio` Pages or `rcs-1` Worker) serves the domain, the build output directory, DNS records, the TLS mode, current env vars and preview access policy. Checklist: `DEPLOYMENT.md` §1.
2. **Possible live exposure of internal files.** If the Pages output directory is the repo root, `outreach/prospects.csv`, `agency/`, `crm/` are downloadable from the live site today. Fast check: open `https://romancreativestudio.co/outreach/prospects.csv`. If it downloads, merging this branch (middleware) or changing the output directory to `dist` fixes the website side. The **public GitHub repo** still exposes them either way (see 4).
3. **CRM Web App deployment + secrets.** The owner must deploy `CRM_Inquiries.gs` as a Web App and set `CRM_WEBHOOK_URL` / `CRM_WEBHOOK_SECRET` in Cloudflare. Until then, forms correctly report "not sent" with the email fallback. ⚠️ **Merging before this is configured turns the forms from "fake success" into an honest "please email us" message.** Better than now, but do the configuration first.
4. **Repository visibility / private documentation.** Moving `agency/`, `outreach/` and internal templates out of public view needs a decision. Options: (a) make this repo private (Cloudflare Pages keeps working with private repos; CRM Sync then needs a token); or (b) move internal material to a new **private** repo and keep this one public. Either way the material **stays in public Git history** unless history is rewritten (destructive, so explicit approval only). Treat anything already published as already exposed.
5. **Growth Snapshot location.** Tell us where it lives (URL, tool or file) so it can be inspected and tested.
6. **Real-time scheduling choice.** Confirmed appointments need a calendar system. Free options that need no purchase: Google Calendar *appointment schedules* (works with the existing Google account; paid Workspace adds extras) or a free Cal.com account. Once a booking URL exists, set it in `book.html` (`rcs-booking-url`) and the "Book instantly" link appears. Until then, the request flow is accurate.
7. **$997 growth upgrade:** needs the owner's offer details before it's added to `pricing.html`.

## 5. Recommended next actions (in order)

1. Owner: run the checks in `DEPLOYMENT.md` §1 and record the current Cloudflare build settings in that file.
2. Owner: deploy the CRM Web App and set the two Cloudflare secrets (plus Turnstile, recommended). Add a free WAF rate-limit rule for `/api/inquiry`.
3. Verify the branch preview with `scripts/verify-deployment.mjs` and one test inquiry of each type.
4. Owner approval → PR `reconstruction/phase-00` → `main` → merge → production verification (`--production`).
5. Change the Pages build to `node scripts/build-public.mjs` → `dist`.
6. Decide repo visibility / private-docs split (blocker 4). If CRM Sync must read a private repo, move `GITHUB_TOKEN` from the `CRM_Sync.gs` constant to a Script Property (small follow-up PR).
7. Content follow-ups (**pricing, offer and budget-range changes deferred until Phase 01 commercial validation**): review the privacy-policy additions; soften "never sold or shared" on the contact form to "never sold" (form data is processed by Cloudflare and Google as service providers); reconcile response-time promises (budget ranges vs pricing: Phase 01), reconcile response-time promises, update the © year, add nav to the resource guides, and add the $997 offer once defined.
8. Choose and connect a scheduler for confirmed bookings.


---

## Addendum: Phase 00 security containment round (2026-12-05)

Owner direction: prioritise containment; no merge, deploy, deletion, history rewrite or purchase. Pricing unchanged until Phase 01.

| # | Request | Outcome | Where |
|---|---|---|---|
| 1 | Privatization and public/private separation plan with Cloudflare continuity | Plan written. Stage A: make the existing repo private (reversible; no deletion or history rewrite). Stage B: optional audience split into a new private `rcs-internal`. The only runtime dependency on the repo being public is CRM GitHub Sync. Cloudflare Pages and Workers Builds keep working through the Cloudflare GitHub App | `PRIVATIZATION-PLAN.md` |
| 2 | Every dependency on `outreach/prospects.csv`, plus a migration away from GitHub | Full dependency inventory; 8-step migration with a **read-only** reconciliation function and a sync off switch; file removal from `main` only with approval | `PROSPECT-DATA-MIGRATION.md`, `crm/CRM_Suppression.gs` |
| 3 | Sync must not reintroduce archived or disqualified prospects | **Fixed.** Exact-text dedupe could re-import Archived/DNC/Closed prospects under a variant website or name, or after row deletion. New import guard + permanent Suppression List; "Archived" status now also excluded in revenue automation. 10 new tests; also verified against `crm/revenue-automation`'s 7 suites (patch provided) | `crm/CRM_Suppression.gs`, `crm/CRM_Import.gs`, `crm/CRM_Sync.gs`, `crm/CRM_RevenueAutomation.gs` |
| 4 | SMS consent separate from marketing consent | No SMS exists anywhere. Records now state `sms: false` / "SMS Consent: No (not collected)", and owner notices say "call or email only". TCPA, FCC revocation, Florida FTSA, DNC and A2P 10DLC requirements documented, with a separate-opt-in design for later | `SMS-CONSENT.md`, `src/inquiry-core.js`, `crm/CRM_Inquiries.gs` |
| 5 | Rate-limit reliability across isolates | **Not reliable on its own** (memory is per isolate; KV is eventually consistent and non-atomic). Fixed a real bug: a KV or binding error (e.g. exhausted KV write quota) failed every submission; it now degrades to memory. Production requires Turnstile + a WAF rule (R1–R8) | `RATE-LIMITING.md`, `src/inquiry-core.js` |
| 6 | Rollback must not restore an exposing deployment | Every existing deployment is unsafe. Added `scripts/rollback-guard.mjs` (SAFE/UNSAFE per commit); the build now **refuses to run** without containment; CI checks containment; a zone-level WAF custom rule (survives any rollback) and the Pages Access policy are documented | `DEPLOYMENT.md` §4, `scripts/rollback-guard.mjs`, `scripts/build-public.mjs` |
| 7 | Staging CRM integration + live acceptance checklist | Blank-sheet staging CRM (no prospect data copied), Preview-only Cloudflare variables, 17 preview tests, 5 suppression tests, 6 production tests, sign-off | `STAGING-AND-ACCEPTANCE.md` |
| 8 | Pricing unchanged | Confirmed: `pricing.html` differs from `main` only in cache-busting `?v=` asset URLs; contact-form budget ranges unchanged | — |

**Tests after this round:** 46 unit tests, CRM regression 161/161, end-to-end 10/10, link check clean, build tripwire verified.

**Owner actions that contain the website side without any merge:**
1. Add the WAF custom rule (`DEPLOYMENT.md` §4.1).
2. Enable the Pages Access policy.
3. Turn off `rcs-1`'s `workers.dev` URL if the Worker is unused.

---

## Addendum: Growth Snapshot 2.0 architecture (Phase 01 input)

An additive architecture keeps the **Technical Website Score** (unchanged), a new **Growth Snapshot Score** (conversion 35, trust 20, local 20, technical 25) and a proposed **Prospect Qualification Score** separate. Unknown checks are excluded and reported as coverage, never treated as defects; revenue-loss and conversion claims are rejected.

The reference scoring core is `src/growth-snapshot/rubric.js`, with 10 contract tests. It is not installed in the CRM. Implementation is sequenced after the Phase 00 blockers. See `GROWTH-SNAPSHOT-2.0.md`.

---

## Addendum: verified Cloudflare state and containment sequence (2026-12-05)

The owner's dashboard verification confirms the root cause:
- Production (`main`, `f9025c4`) is built with blank build settings, so the **repository root, including prospect data and internal documents, is published** on `romancreativestudio.co`.
- Previews and deployment hash URLs are public.
- `rcs-1` is live on `workers.dev`.

`CONTAINMENT-AND-RELEASE-SEQUENCE.md` gives the ordered plan:
1. **Contain now, without merging:** generated WAF rule, Access on all `pages.dev` URLs, `rcs-1` URLs off, repository private.
2. **Merge with build settings unchanged.**
3. **Then switch to the `dist` allowlist build**, verified by a deployment marker.
4. **Fail Closed only for the interim.**
5. **Rollback only to verified allowlist builds.**

New tooling: `scripts/waf-rule.mjs` (tested against all 557 historical paths), `verify-deployment.mjs --require-dist / --expect-gate` with Access service tokens, and `dist/_routes.json` (Functions only on `/api/*`).

---

## Addendum: Phase 01 Growth Snapshot decisions recorded (2026-12-05)

The owner's Phase 01 decisions are recorded in `GROWTH-SNAPSHOT-2.0.md` §0 and implemented in the reference cores only:
- **Conversion check weights revised** (C1 6, C2 5, C3 6, C4 9, C5 4, C6 2, C7 1, C8 2). An automated-only snapshot is now at most 74% covered.
- **Third-party forms** are reported as "present but functionally unverified" unless an authorized test is recorded.
- **New `qualification.js`** with the Phase 01 weights: suppression as a hard gate; geography as a preference (Highlands County → Central Florida → Florida); 25+ genuine reviews and 2+ years preferred, with documented exceptions; financial suitability only from stated or documented information, never inferred.
- **Lead Score preserved**, with a non-destructive transition plan.
- **Free reviewed Growth Snapshot** adopted as the primary lead magnet.

Nothing is integrated with the live CRM or deployed. Phase 00 containment and staging acceptance remain the priority.

---

## Addendum: Phase 01 scoring finalized; Growth Snapshot development frozen (2026-12-05)

Final owner decisions are recorded in `GROWTH-SNAPSHOT-2.0.md` §0 (#10–14) and implemented in the reference cores (not installed, not deployed):
- **Geography:** 5 / 3 / 1.5 / 0. The Central Florida acquisition region is twelve counties, an operational sales territory; Highlands County is its own tier. State is required to place a county.
- **C4 outcomes:** 9 tested-working · 5 provisional unverified · 0 tested-failing · 0 confirmed-absent · unknown otherwise. A provisional result keeps a snapshot from ever being "complete".
- **Sales readiness:** never derived from a score. It requires a recorded review of commercial suitability, evidence coverage and permitted contact channels (SMS only with recorded consent), and suppression cannot be overridden.

**Freeze:** no further Growth Snapshot or qualification feature work until Phase 00 containment, CRM version identification and staging acceptance are complete.
