# Repository Privatization & Public/Private Separation Plan

**Status:** Plan only. Nothing here has been done. Every step that changes visibility, deletes files, or touches Cloudflare/GitHub settings needs owner approval. **No Git history is rewritten by this plan.**

> **Update 2026-12-05:** Cloudflare settings are now verified (`CONTAINMENT-AND-RELEASE-SEQUENCE.md` §1). Production publishes the repository root, so the Pages rows below are confirmed by configuration, not just "very likely". GitHub API: the repository is public with **0 forks**. The Cloudflare-side exposure is closed by stages C1–C4 of that runbook without any merge; this plan (C5) closes the GitHub side.

## 1. Current exposure (verified)

| Surface | What is exposed | Who can see it |
|---|---|---|
| GitHub repo `RomanCreativeStudio/Roman-Creative-Studio` | Everything, in full history: `agency/` (finance, HR, sales playbooks), `outreach/prospects.csv` (40 prospects with contacts and internal notes), `crm/` source, internal brand templates | Anyone (repo is **public**) |
| Cloudflare Pages deployments from commits before this branch | Very likely every repo file (no build step, so the output directory is probably the repo root) | Anyone with the domain or a `*.roman-creative-studio.pages.dev` deployment URL |
| Cloudflare Worker `rcs-1` (versions before `wrangler.jsonc`) | Every repo file (auto-configured assets directory `.`, reproduced) | Anyone with its `*.workers.dev` URL or a routed domain |
| Clones, forks, archives, search caches | Whatever was public when copied | Outside our control: **treat as already exposed** |

## 2. What depends on the repository being public

Repository search covered `raw.githubusercontent.com`, `api.github.com`, `github.com/RomanCreativeStudio` and image references in brand templates.

| Dependency | Breaks if private? | Plan |
|---|---|---|
| Cloudflare Pages Git integration (`roman-creative-studio`) | **No**, provided the Cloudflare GitHub App installation includes this repo (all repos, or "selected" with this one ticked) | Verify the app's repository access *before* switching (§4 step 2) |
| Cloudflare Workers Builds (`rcs-1`) | **No**, same GitHub App | Same check; disconnect if `rcs-1` is not needed |
| GitHub Actions CI (`ci.yml`) | No. Private repos on GitHub Free include a monthly Actions-minutes allowance (2,000 minutes at the time of writing; verify under *Settings → Billing*). Each CI run takes a few minutes | Watch usage; no purchase needed at current volume |
| CRM **GitHub Sync** (`crm/CRM_Sync.gs` on `main`) | **Yes.** It fetches `outreach/prospects.csv` without authentication | Preferred: retire GitHub Sync first (see `PROSPECT-DATA-MIGRATION.md`). Alternative: the `crm/revenue-automation` version already requires a read-only `GITHUB_TOKEN` Script Property |
| Brand templates / email signature | No external image or file references found | None |
| Public website | No: Cloudflare serves the deployed build, not GitHub | None |
| External tools reading the repo (e.g. AI assistants, ChatGPT connectors) | Yes, unless granted access | Grant access through their GitHub integration, or share specific files |

## 3. Recommended target state

**Stage A (containment, recommended now): make the existing repository private.**
- Hides `agency/`, `outreach/`, `crm/` and **the full history** from the public in one reversible switch. No files deleted, no history rewritten.
- The website is unaffected: it is served from Cloudflare's build of `dist/`, never from GitHub.

**Stage B (separation, optional, later): split by audience, not by secrecy.**
- `Roman-Creative-Studio` (private): website source, Pages Functions, tests, `crm/` code.
- `rcs-internal` (private, new): `agency/`, `docs/` (non-website), `outreach/` playbooks, internal brand templates. Created as a copy (for example with `git subtree split` into a **new** repository) so the original history is left intact. After the copy is verified, removing those folders from the website repo's `main` is an ordinary commit, but it is still a deletion and **needs approval**.
- Benefit: a website contractor can be given the website repo without seeing finances or HR documents.

**Prospect records leave GitHub entirely.** The CRM spreadsheet becomes the only system of record (see `PROSPECT-DATA-MIGRATION.md`).

**Not recommended:** rewriting history to purge files (e.g. `git filter-repo`). It doesn't recall copies that already exist, it breaks every clone and open branch, and it destroys records. Only consider it with explicit approval and a backup.

## 4. Stage A runbook (owner, about 20 minutes)

| # | Step | Where | Verify |
|---|---|---|---|
| 1 | Record the current state: repo visibility, collaborators, deploy keys, installed GitHub Apps, webhooks. | GitHub → repo *Settings* (Collaborators, Deploy keys, Webhooks), *Org Settings → GitHub Apps* | Screenshot or notes in `DEPLOYMENT.md` |
| 2 | Confirm the **Cloudflare** GitHub App can access this repo ("All repositories" or this repo selected). | GitHub → Org *Settings → GitHub Apps → Cloudflare Workers and Pages → Configure* | Repo listed |
| 3 | Decide CRM Sync: either turn it off (`PROSPECT_SYNC_DISABLED=true`, after the reconciliation in the migration plan), or add a fine-grained read-only token (`Contents: Read` on this repo only) as Script Property `GITHUB_TOKEN`. | Apps Script → Project Settings → Script Properties | "Sync Prospects" shows the disabled message, or syncs successfully |
| 4 | Make the repository **private**. | GitHub → repo *Settings → General → Danger Zone → Change visibility* | Logged-out browser: repo returns 404 |
| 5 | Push a no-content change to a preview branch (or use *Retry deployment*) to prove Cloudflare still builds from the private repo. | Cloudflare → Pages → Deployments | New preview deploys successfully |
| 6 | Re-run CI on the branch. | GitHub → Actions | Green |
| 7 | Run `node scripts/verify-deployment.mjs <preview-url>`. | Terminal | All checks pass |

**Rollback:** set visibility back to public. This is instant, but it re-exposes everything, so only do it if a critical integration fails and can't be fixed by granting access.

**Side effects to expect:** making a repository private removes stars and watchers from users without access, and existing public forks are detached. Note any you want to keep first.

## 5. Website-side containment (independent of GitHub visibility)

These are already prepared on `reconstruction/phase-00`:
1. `functions/_middleware.js` blocks internal paths on Pages.
2. `wrangler.jsonc` limits `rcs-1` to `dist/`.
3. `scripts/build-public.mjs` lets Pages deploy only `dist/`.

These need owner action in Cloudflare, and can be done **before** any merge:
- **Zone-level WAF custom rule.** It protects the custom domain regardless of which deployment or rollback is live. See `DEPLOYMENT.md` §4.1.
- **Old deployment URLs.** Every past Pages deployment stays reachable at its own `<hash>.roman-creative-studio.pages.dev` URL. Enable the Pages Access policy (*Settings → General → Access policy*) to put previews behind Cloudflare Access. Deleting old exposing deployments is the complete fix, but it is a deletion and **needs approval**.
- **`rcs-1`.** If unused, disable its `workers.dev` route and disconnect its Git integration.

## 6. Order of operations (recommended)

1. WAF rule + Pages Access policy + `rcs-1` workers.dev off. These are dashboard-only, need no merge, and contain the website side today.
2. Prospect reconciliation, then turn off GitHub Sync (migration plan steps 1–3).
3. Make the repository private (Stage A).
4. Merge `reconstruction/phase-00` after approval and staging acceptance.
5. Optionally, Stage B split; then remove `outreach/prospects.csv` from `main` (approval required).
