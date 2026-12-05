# Security Containment & Release Sequence

**Status:** Runbook prepared on `reconstruction/phase-00`. **Nothing here has been applied.** Every step marked **Owner** is a Cloudflare or GitHub dashboard action. Steps marked **Approval** also need explicit owner approval: merge, production deploy, deletion, repository visibility, live CRM changes.
**Based on:** the owner's Cloudflare dashboard verification (screenshots and recordings), 2026-12-05. That verification replaces the "unverified" items in `DEPLOYMENT.md` §1.

---

## 1. Verified starting state

| # | Verified setting | Consequence |
|---|---|---|
| V1 | Pages project `roman-creative-studio` serves `romancreativestudio.co` | This is the only production surface on the custom domain |
| V2 | Production branch `main`, live commit **`f9025c4`** | `main` has **no** `functions/` folder, build script or allowlist |
| V3 | Build command, output directory and root directory **all blank**; build system v3 | Pages publishes the **repository root**. All **345** files tracked on `main` are deployed, including `outreach/prospects.csv`, `agency/`, `crm/`, `docs/`, the internal brand templates and `design-system.html`. **Production exposure is confirmed by configuration** (not yet observed by fetching it: this sandbox cannot reach the site) |
| V4 | Preview of `reconstruction/phase-00` shows **`f00f4d4`** | That preview has the edge middleware (added in `bd69b45`), so internal paths should answer 404. The branch is now further ahead, and each later push reported a successful Pages build. **Recheck** that the branch alias points at the newest commit (§9 step P1) |
| V5 | Automatic deployments on | Every push to any branch builds a deployment. Every push to `main` goes **straight to production** |
| V6 | No variables, secrets or bindings | After a merge, forms would **honestly fail** ("NOT sent" plus the email address) until the CRM secrets are set. `main`'s current forms are the old simulated ones |
| V7 | Runtime failure behaviour **Fail Open** | See §5. Irrelevant today (no Functions on `main`), but critical once the middleware is the protection |
| V8 | Preview access **public** | Every branch alias **and every deployment hash URL**, including all historical production deployments, is publicly reachable |
| V9 | No Workers connected to the domain | `rcs-1` does not serve `romancreativestudio.co` |
| V10 | `rcs-1` exists, with a `workers.dev` URL | Its active deployment is built from `main`, auto-configured with assets directory `.` (the whole repository). **Assume exposed** on `workers.dev` and on version preview URLs |
| V11 | Cloudflare **Free** plan | WAF custom rules: 5 available. Rate-limiting rules: 1. Zero Trust/Access: free tier. Workers/Pages Functions: daily request limit (100,000/day at the time of writing; *verify*) |

**Still not verified:** DNS records, SSL/TLS mode, HSTS and *Always Use HTTPS* (`DEPLOYMENT.md` §1, questions 3–4). Not blocking for containment, but needed before production acceptance.

### Exposure surfaces and what closes each

| Surface | Today | Closed by |
|---|---|---|
| `romancreativestudio.co` / `www` (live production) | Exposed | **C1** WAF rule now; **R2/R3** code |
| `roman-creative-studio.pages.dev` (production alias) | Exposed | **C3** Access application |
| `<hash>.roman-creative-studio.pages.dev`: every historical deployment | Exposed (V8) | **C2** Pages access policy; later **D2** deletion (approval) |
| `<branch>.roman-creative-studio.pages.dev` previews | Public, but middleware-protected on this branch | **C2** |
| `rcs-1.<subdomain>.workers.dev` and version preview URLs | Exposed (V10) | **C4** disable `workers.dev` + Preview URLs |
| GitHub repository (public, full history; 0 forks) | Exposed | **C5** make private (approval) |
| Rollback to any existing deployment | Would re-expose | **C1** (custom domain), **C2/C3** (`pages.dev`), §7 policy |

---

## 2. Order of operations (summary)

| Stage | What | Needs merge? | Approval |
|---|---|---|---|
| **C: Contain** (now) | C1 WAF rule · C2 preview access · C3 Access on production `pages.dev` · C4 `rcs-1` URLs off · C5 repo private · C6 verify | No | C5 (and C2/C3 if Zero Trust signup asks for payment details) |
| **P: Prepare** | Preview acceptance on the staging CRM, secrets, Turnstile, rate-limit rule, fail-mode switch | No | Live CRM intake deploy (P6) |
| **R: Release** | R1 merge with build settings **unchanged** · R2 verify · R3 change build settings · R4 redeploy + verify dist · R5 fail mode back to Open | Yes | **R1 merge = production deploy** |
| **D: Decommission / clean up** | `rcs-1` Git disconnect → observe → delete; old-deployment deletion; prospect files off `main` | — | Each deletion |

Containment (C) removes public exposure **without any code reaching production**. It is the priority, and it is independent of the merge.

---

## 3. Stage C: contain internal-file exposure now (owner, no merge)

### C1. Zone WAF custom rule (custom domain, every deployment, every rollback, Fail Open)
*Cloudflare → romancreativestudio.co → Security → WAF → Custom rules → Create rule.*
- **Name:** `Block internal repository paths`. **Action:** Block. **Order:** first.
- **Expression:** paste the output of `node scripts/waf-rule.mjs` (*Edit expression*). It is generated from the same lists the tests use.
- It replaces the hand-written expression in `DEPLOYMENT.md` §4.1, which **missed extensionless HTML URLs**: Pages serves `design-system.html` at `/design-system` and `assets/brand/invoice-template.html` at `/assets/brand/invoice-template`. The generated rule uses prefixes and a brand-folder allowlist instead.
- **Proof of coverage** (`tests/waf-rule.test.mjs`): every internal path that has **ever** existed in Git history (557 paths, so every old deployment's contents), in every URL form Pages serves it under, is blocked. No current public page, asset or API route is blocked. The expression is 1,865 characters (limit 4,096).
- Runs before Pages, so it protects the custom domain **whichever deployment is live** (including rollbacks) and **whether or not Functions run** (Fail Open).
- **Verify:** `https://romancreativestudio.co/outreach/prospects.csv`, `/design-system` and `/crm/Code.gs` → Cloudflare block page (403). `/`, `/contact.html` and `/assets/js/main.js` → 200. Security → Events shows the blocks.
- **Rollback:** disable the rule (instant). Expected side effect: none for visitors.

### C2. Pages preview access policy (all branch and hash URLs)
*Workers & Pages → roman-creative-studio → Settings → General → Access policy → Enable access policy.*
- Creates a Cloudflare Access application for `*.roman-creative-studio.pages.dev`. That covers every branch alias **and every deployment hash URL, including old production deployments**.
- Edit the generated policy: **Include → Emails →** the owner's address (and named collaborators only).
- Add an **Access service token** (*Zero Trust → Access → Service Auth → Create service token*, free) and a second policy (**Action: Service Auth**, include that token) for automated verification. Store the client ID and secret in a password manager, never in the repository.
- First-time Zero Trust setup asks for a team name and the **Free** plan (up to 50 users). Cloudflare may ask for a payment method even for the $0 plan. **Choose Free only; no subscription is to be purchased.** If you won't add payment details, stop here and tell me; I'll prepare a code-level preview gate as a fallback. It would protect only new deployments, so it is weaker.

### C3. Access on the production `pages.dev` alias
The C2 wildcard **does not cover** `roman-creative-studio.pages.dev` itself, which serves the current production deployment (`f9025c4`, exposed) and isn't on the zone, so C1 doesn't apply.
- *Zero Trust → Access → Applications → Add → Self-hosted*. Domain `roman-creative-studio.pages.dev`, same policies as C2.
- Visitors are unaffected: no public page or sitemap links to `pages.dev` (repository search). `romancreativestudio.co` remains the public address.

### C4. Take `rcs-1`'s public URLs offline (reversible, no deletion)
See §6 for the pre-checks. Then *Workers & Pages → rcs-1 → Settings → Domains & Routes*: **workers.dev → Disable**, **Preview URLs → Disable**.

### C5. Make the GitHub repository private (**Approval**)
`PRIVATIZATION-PLAN.md` §4 steps 1–7. It has been updated for the verified state:
- **0 forks** (GitHub API).
- Pages and `rcs-1` keep building if the Cloudflare GitHub App can access the repo.
- CRM GitHub Sync must be decided first (`PROSPECT-DATA-MIGRATION.md` step 4), because the `main` version fetches the CSV without authentication.

### C6. Verify containment (repeatable)
```bash
# Must report GATED (run WITHOUT a service token):
node scripts/verify-deployment.mjs https://roman-creative-studio.pages.dev --expect-gate
node scripts/verify-deployment.mjs https://reconstruction-phase-00.roman-creative-studio.pages.dev --expect-gate
node scripts/verify-deployment.mjs https://<any-old-hash>.roman-creative-studio.pages.dev --expect-gate
node scripts/verify-deployment.mjs https://rcs-1.<subdomain>.workers.dev --expect-gate
```
For the custom domain, use the C1 browser checks. The full `verify-deployment` is expected to fail on production until the release, because `main` still serves simulated forms. That's expected, not a regression.

**After C1–C4, no internal file is publicly reachable on any Cloudflare URL**, whatever deployment is active, and without any code change in production.

---

## 4. Stage R: release sequence, build settings unchanged until the script is on `main`

**Rule:** do **not** change the Pages build command or output directory before `scripts/build-public.mjs` is on `main`. Build settings are **project-wide** (production and every preview branch). Setting them early would:
- fail every build of a branch without the script, and
- with automatic deployments on (V5), fail the next production build. That leaves the exposed `f9025c4` live; it doesn't make anything worse, but nothing gets fixed either.

The merge commit itself must be built with the **current blank settings**, which works because the edge middleware protects a root build. **Precondition check before R3:**
```bash
git fetch origin main && git cat-file -e origin/main:scripts/build-public.mjs && node scripts/rollback-guard.mjs origin/main
```
Both must succeed (the second prints SAFE).

| Step | Action | Verify |
|---|---|---|
| **P1** | Recheck the branch alias shows the newest `reconstruction/phase-00` commit, and its build log shows the Functions compiled. A `wrangler.jsonc` without `pages_build_output_dir` is ignored by Pages with a notice. That's expected; the file is for `rcs-1` | `CF_ACCESS_CLIENT_ID=… CF_ACCESS_CLIENT_SECRET=… node scripts/verify-deployment.mjs https://reconstruction-phase-00.roman-creative-studio.pages.dev`: all pass except the CRM line until P3 |
| **P2** | **Runtime fallback → Fail Closed** for the interim (§5) | Setting saved |
| **P3** | Preview variables (Pages → Settings → Variables and Secrets → **Preview**): `CRM_WEBHOOK_URL` / `CRM_WEBHOOK_SECRET` of the **staging CRM** (`STAGING-AND-ACCEPTANCE.md` §1), with secrets different from production. Run the preview acceptance tests in §3 of that document | Rows land in the **staging** Inquiries sheet only |
| **P4** | Turnstile widget (hostnames: apex, `www`; previews optional), site key in the three form pages, `TURNSTILE_SECRET_KEY` (Production + Preview). WAF rate-limiting rule R4 (`RATE-LIMITING.md` §3) | Acceptance tests in `RATE-LIMITING.md` §4 on the preview |
| **P5** | Approve the PR diff | — |
| **P6** (**Approval**: live CRM) | Install `CRM_Inquiries.gs` in the live CRM and deploy its Web App (adds an **Inquiries** sheet; no existing record changes). Set the **Production** variables `CRM_WEBHOOK_URL`, `CRM_WEBHOOK_SECRET` (Secret), `RATE_LIMIT_SALT`, `REQUIRE_TURNSTILE=true`, `NODE_VERSION=22`. Variables apply to the **next** deployment, so the live site is unaffected until R1 | Variables listed under Production |
| **R1** (**Approval**: production deploy) | Merge `reconstruction/phase-00` → `main`. Build settings still blank. Pages deploys the merge commit with the middleware | Deployment shows the merge commit, status Success |
| **R2** | Verify the interim production | `node scripts/verify-deployment.mjs https://romancreativestudio.co --production`: all pass, `Build: NOT an allowlist build` (expected at this stage). One real-path test inquiry → live Inquiries sheet, marked TEST |
| **R3** | Run the precondition check above, then set **Build command** `node scripts/build-public.mjs`, **Build output directory** `dist`, root blank | Settings saved |
| **R4** | *Deployments → (merge commit) → Retry deployment* (a rebuild uses the new settings) | `… --production --require-dist` passes, with `Build: allowlist dist/ (commit …)`. **Record this deployment ID as the first safe rollback target** in `DEPLOYMENT.md` §4.4 |
| **R5** | **Runtime fallback → Fail Open** (§5) | — |
| **R6** | Re-run C6. Keep C1–C4 in place permanently (defence in depth) | GATED everywhere |

**Interim window (R1→R4):** production is protected by middleware (and C1/C3), not yet by the allowlist build. Do R3–R4 straight after R2, in the same sitting. If R4's build fails, Pages keeps the R1 deployment live (still protected); fix forward, never by reverting the containment.

---

## 5. Fail Open vs Fail Closed

The setting decides what happens when Pages Functions **cannot run**, chiefly when the account's Free-plan daily Functions request limit is exhausted. *Fail Open*: requests skip Functions and are served from static assets. *Fail Closed*: requests that would invoke Functions get an error page. (*Verify the current wording and limit in Cloudflare's Pages Functions pricing docs.*)

| Deployment state | Fail Open | Fail Closed |
|---|---|---|
| **Today** (`main`, no Functions) | No effect | No effect |
| **Interim** (R1–R4: root published, middleware is the protection, middleware runs on **every** request) | **Middleware skipped → internal files served** on `pages.dev`. Custom domain still blocked by C1; `pages.dev` by C2/C3 | Whole site returns errors until the daily reset. **Nothing exposed** |
| **Target** (R4+: `dist/` with `_routes.json` → Functions only on `/api/*`) | Static site keeps working; nothing internal exists to serve. Forms return 404/405 and honestly show "NOT sent" plus the email address | Only `/api/*` errors; pages still work (static paths don't invoke Functions) |

**Recommendation:**
- **Fail Closed** from P2 until R4 is verified. Exposure beats availability for a window of minutes to hours, and quota exhaustion in that window is very unlikely.
- **Fail Open** from R5 onward. With the allowlist build there is nothing to expose, and the site stays up.

Neither choice is relied on alone: C1–C3 cover both outcomes.

**Quota implication fixed in this branch:** the root middleware runs on every request, so each page view costs several Functions requests (HTML plus each CSS/JS/image file). `scripts/build-public.mjs` now writes `dist/_routes.json` with `include: ["/api/*"]`. After R4, static files no longer invoke Functions at all; only form submissions and `/api/health` do. In the root build (interim) there is no `_routes.json`, so the middleware still covers every path, which is what containment needs there. `_headers` now also sends `X-Robots-Tag: noindex` on every `*.pages.dev` URL without needing Functions.

---

## 6. Retiring `rcs-1` safely

**Pre-checks (owner, read-only):**

| Check | Where | Expected (required to proceed) |
|---|---|---|
| No routes or custom domains | rcs-1 → Settings → Domains & Routes | Only `workers.dev` (+ Preview URLs) |
| Not on the zone | romancreativestudio.co → Workers Routes | No route mentions `rcs-1` (V9 already shows none connected) |
| No triggers | rcs-1 → Settings → Triggers / Cron | None |
| Nothing depends on it | Every other Worker/Pages project → Settings → Bindings | No **service binding** to `rcs-1` (the account list shows whether any other Workers exist) |
| No inbound use | rcs-1 → Metrics (last 30 days) | Requests ≈ 0 apart from Cloudflare build checks and our tests |
| Repository references | This repo (searched) | Only `wrangler.jsonc`, the build-script tripwire, the rollback guard, and docs. No page, form or API calls `workers.dev` |

**Sequence** (each step reversible until D3):
1. **C4**: disable `workers.dev` and Preview URLs → `--expect-gate` on the old URL reports GATED.
2. **D1**: *rcs-1 → Settings → Build → Disconnect* the Git repository. Pushes no longer build it, and the `Workers Builds: rcs-1` check disappears from GitHub. CI does not depend on it.
3. Observe for 7 days: nothing breaks, no requests.
4. **D3** (**Approval**): delete the Worker.

**Keep `wrangler.jsonc` in the repository even after deletion.** If anyone reconnects a Worker build to this repo, it will deploy only `dist/`, never the whole repository. The build-script tripwire continues to require it.

---

## 7. Rollback that cannot restore exposed files

**Facts:**
- A Pages rollback **reuses the old deployment's built files**; it does not rebuild with the current settings.
- Every production deployment up to and including R2 published the repository root:
  - deployments before R1 are fully exposing;
  - R1/R2 are middleware-only, so they expose under Fail Open.

**Policy:**
1. The only valid rollback targets are production deployments **at or after the first safe deployment recorded in R4**.
2. Before rolling back:
   - `node scripts/rollback-guard.mjs <commit>` must print **SAFE**, and
   - `node scripts/verify-deployment.mjs https://<hash>.roman-creative-studio.pages.dev --require-dist` (with the service token) must pass.
   
   The second check proves the deployment's **files** were built from the allowlist. A SAFE commit alone isn't enough, because the same commit built before R3 published the root.
3. No safe target? **Roll forward** (`DEPLOYMENT.md` §4.2).
4. **Belt and braces, independent of anyone following the policy:** C1 blocks internal paths on the custom domain for any deployment, and C2/C3 gate every `pages.dev` URL. A wrong rollback degrades to "old site content", never "internal files public".
5. **D2** (**Approval**), after R4 is stable: delete pre-R4 production deployments (*Deployments → ⋯ → Delete deployment*, per deployment, or via the API with a scoped token). This removes the unsafe targets entirely. It is deletion, so explicit approval is needed. C2 keeps them gated until then.

---

## 8. Secure CRM integration (summary)

| Environment | CRM | Secrets |
|---|---|---|
| Local | Fake CRM in `scripts/dev-server.mjs` | `.dev.vars` (git-ignored) |
| Preview (behind Access) | **Staging** CRM copy (`STAGING-AND-ACCEPTANCE.md` §1) | Preview-scope Pages secrets; a different shared secret from production |
| Production | Live CRM Inquiries Web App (P6, approval) | Production-scope Pages secrets; `INQUIRY_WEBHOOK_SECRET` Script Property must match |

- Preview deployments **cannot** reach the live CRM: Pages separates Preview and Production variables.
- The webhook secret travels in the request body over HTTPS (Apps Script doesn't expose request headers).
- The intake writes only the **Inquiries** sheet, and only notifies the owner. It never contacts the submitter.
- SMS consent stays separate (`SMS-CONSENT.md`).
- Rotating the secret: change the Script Property, then the Pages secret, then redeploy. Forms honestly fail in between.
- `/api/health` reports configuration as booleans only, never values.

---

## 9. Privatization and prospect-data migration: status and next steps

| # | Step | Status |
|---|---|---|
| 1 | Identify the live CRM version (`main` vs `crm/revenue-automation`) | **Waiting on owner** |
| 2 | Install suppression safeguards in the live CRM (version-specific) | Code + patch ready |
| 3 | Read-only reconciliation `reconcileProspectsCsvFromGithub` | Ready. **Must run while the repo is still public**, or with a token (the `main` Sync fetches without authentication) |
| 4 | `PROSPECT_SYNC_DISABLED=true`, Auto Sync off | Ready |
| 5 | Private backup of the CSV and drafts to the CRM Drive folder | Owner |
| 6 | **C5** make the repo private (verified: 0 forks; confirm Cloudflare GitHub App access first, then prove a preview still builds) | **Approval** |
| 7 | Remove prospect files from `main` with an ordinary commit (history kept, now private) | **Approval**, after merge |
| 8 | History purge | Not recommended |

Recommended order: **1 → 2 → 3 → 4 → 5 → 6**. All of this can happen during Stage C; it doesn't wait for the merge.

---

## 10. What changed in the code for this sequence

- `scripts/waf-rule.mjs`: generates the C1 expression from one list, and exports the matcher used by `tests/waf-rule.test.mjs` (history-wide coverage, extensionless HTML forms, bypass attempts, no false positives, length limit).
- `scripts/build-public.mjs`: writes `dist/build-info.json` (containment marker, commit, build time) and `dist/_routes.json` (Functions only on `/api/*`).
- `scripts/verify-deployment.mjs`:
  - `--require-dist` (proves an allowlist build, for R4 and rollback targets);
  - `--expect-gate` (proves Access or disablement, for C6);
  - Access service-token support (`CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET`);
  - checks extensionless and double-slash internal URLs.
- `scripts/rollback-guard.mjs`: its SAFE message now requires the deployment-level check as well.
- `scripts/dev-server.mjs`: `STATIC_DIR=dist` emulates the post-R3 deployment. `tests/verify-deployment.test.mjs` proves verification tells the two build modes apart.
- `_headers`: `noindex` for every `*.pages.dev` host; `no-store` for `build-info.json`.
