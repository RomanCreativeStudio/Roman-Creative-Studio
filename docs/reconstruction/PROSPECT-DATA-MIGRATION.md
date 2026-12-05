# Migration: Stop Storing Prospect Records in GitHub

**Goal:** the CRM spreadsheet is the single system of record for prospects. GitHub stores code and documentation, never prospect records.
**Status:** Code safeguards are prepared on `reconstruction/phase-00`. Migration steps need owner action. **No prospect record is deleted by any step below without explicit approval.**

## 1. Every dependency on `outreach/prospects.csv` (full repository search)

| Dependency | Type | Effect of migration |
|---|---|---|
| `crm/CRM_Sync.gs`: "Sync Prospects" and hourly **Auto Sync** fetch the file from GitHub `main` (`GITHUB_CSV_PATH`) and import it with `importProspectsFromCsv_` | **Runtime** (Apps Script) | Retired: switched off with `PROSPECT_SYNC_DISABLED=true`, then the Auto Sync trigger disabled |
| `crm/revenue-automation` branch: the same Sync, but token-authenticated (`GITHUB_TOKEN` Script Property) | Runtime, if that version is deployed | Same switch; the patch is in `docs/reconstruction/patches/` |
| `outreach/personalized-emails.md`, `outreach/personalized-dms.md`: drafts written from the CSV (High-priority rows) | Derived content (contains prospect names and observations) | Move with the CSV (they are prospect data too) |
| `outreach/lead-tracker.csv` (header only) and `OUTREACH_PLAYBOOK.md`, `phone-script.md`, `follow-up-2.md`, which tell people to log leads in it | Process documentation | Update wording: "log in the CRM Prospects sheet" (doc change, in Stage B) |
| `crm/README.md` (Sync section), `docs/reconstruction/*` | Documentation | Updated as part of this plan |
| `scripts/verify-deployment.mjs`, `tests/site-policy.test.mjs`, `tests/e2e/forms.e2e.mjs` | Tests that assert the file is **not** served | Keep: they still guard the path even after the file is gone |
| `tests/crm_suppression.test.mjs` | Test fixture: reads the file to prove all 40 rows import and dedupe | Switch to a synthetic fixture when the file is removed |
| `functions/_middleware.js` / `src/site-policy.js` | Block `/outreach/` and `*.csv` | Keep |

No website page, script or asset uses the file.

## 2. Reintroduction safeguards (item 3)

**Before (main):** imports skipped a CSV row only when `Business|Website` matched an existing row exactly (case-insensitive). Archived rows stay in Prospects, so exact re-sends were skipped. But an archived, Do Not Contact or closed prospect came back as a brand-new blank-status lead when:
- the website was written differently (`https://www.x.com/` vs `x.com`),
- the business name changed slightly (`Chen Dental, PLLC`),
- a website was added later, or
- the archived row had been deleted.

The CRM's outreach recommendations would then surface it again.

**Now (`crm/CRM_Suppression.gs`, hooked into `importProspectsFromCsv_`, which every import and sync path uses):**
- **Organisation match** (normalised website domain, or normalised business name plus city) against an existing row: skipped as a duplicate.
- **Protected match:** any identifier (domain, name+city, **email or phone**) matching a prospect with status Archived, Do Not Contact, Closed — Lost, Closed — Not Interested, or any Archived Date: skipped and reported as *protected*.
- **Suppression List sheet:** an append-only, permanent record of protected prospects, refreshed before every import. A protected prospect stays blocked **even if its Prospects row is deleted**. The owner can add rows by hand (for example, an opt-out received by phone).
- **Shared contacts:** email and phone only *suppress*. They never make two organisations duplicates, because one person can be the contact for several organisations. Two churches in the current CSV share one pastor's email, and both still import.
- **Off switch:** Script Property `PROSPECT_SYNC_DISABLED=true` stops Sync and Auto Sync before any GitHub request.
- **Revenue automation (`main`):** a status of "Archived" now excludes a prospect from follow-up generation even without an Archived Date (previously only the date was checked).

**Tests:**
- `tests/crm_suppression.test.mjs`: 10 tests, including the real 40-row CSV (all import, then full dedupe).
- The patch was also applied to a scratch copy of `crm/revenue-automation`, with `CRM_Suppression.gs` added to that branch's own suites. All 7 suites pass (GitHub Sync, prospect lifecycle, audits, exclusion, revenue command center, Sprint 13).

## 3. Migration steps

| # | Step | Owner action | Data deleted? |
|---|---|---|---|
| 1 | **Find the live CRM code.** Which version is in the Apps Script project: `main` or `crm/revenue-automation`? Open Apps Script and compare the files (the revenue branch has `getGithubToken_` in `CRM_Sync.gs`). | Yes | No |
| 2 | **Install the safeguards.** Add `CRM_Suppression.gs`, then apply the matching `CRM_Import.gs` / `CRM_Sync.gs` hooks (`main` version: this branch; revenue version: `docs/reconstruction/patches/crm-revenue-automation-suppression.patch`). | Yes (paste files) | No |
| 3 | **Reconcile (read-only).** In the Apps Script editor, run `reconcileProspectsCsvFromGithub`. The log shows how many CSV rows are already in the CRM, protected, or missing (with names). For any *missing* rows, use **Import Prospects…** with the CSV, so they land in the CRM with the safeguards active. | Yes | No |
| 4 | **Turn off GitHub as a source.** Set Script Property `PROSPECT_SYNC_DISABLED=true`, then *RCS CRM → Auto Sync → Disable*. From now on, add new prospects with *Import Prospects…* (a CSV file from your computer) or directly in the sheet. | Yes | No |
| 5 | **Back up the CSV privately.** Download `outreach/prospects.csv` (and the two personalised drafts) to the CRM's Google Drive folder. | Yes | No |
| 6 | **Make the repository private** (`PRIVATIZATION-PLAN.md` §4). | Yes | No |
| 7 | **Remove prospect files from `main`** (`outreach/prospects.csv`, `personalized-emails.md`, `personalized-dms.md`) with an ordinary commit. They stay in (now private) history. Switch the suppression test to a synthetic fixture in the same commit. | **Approval required** | Removes from the current tree only |
| 8 | (Optional, not recommended) Purge from history. | **Explicit approval + backup** | Yes |

**Rollback:**
- Steps 2–4: remove the Script Property or re-enable Auto Sync. The safeguards only ever skip rows; they never delete.
- Step 7: `git revert`.

## 4. Things to watch
- **Import reports.** The import dialog and Sync summary now show "of which protected". If a legitimate prospect is blocked, check the Suppression List. Removing a row there is a deliberate owner decision, so don't do it casually: it is how opt-outs are honoured.
- **Name + city matching.** This can merge two genuinely different businesses with the same name in the same city. Rare; the second one is reported as skipped (a duplicate), never overwritten.
