# Deployment, Configuration & Rollback Runbook

**Status:** Reconstruction Phase 00 — prepared on branch `reconstruction/phase-00`, **not deployed to production**.
**Production host:** Cloudflare (owner-designated). **Source control:** GitHub.

---

> **Update 2026-12-05:** the owner's Cloudflare dashboard verification is recorded in `CONTAINMENT-AND-RELEASE-SEQUENCE.md` §1, which supersedes the "not verifiable" rows below and is now the release runbook. In short: Pages project `roman-creative-studio` serves the domain from `main` (`f9025c4`) with **blank build settings** (the repository root is published), previews are public, Fail Open, no variables, and `rcs-1` is unconnected to the domain but live on `workers.dev`.

## 1. What was verified, and how

| Item | Finding | Evidence |
|---|---|---|
| Cloudflare Pages project | **Exists:** project `roman-creative-studio`, connected to this GitHub repo through Cloudflare's Git integration. Deploys `main` (production) and every other branch (preview). | GitHub check run "Cloudflare Pages" on `main` @ `f9025c4`: "Deploy successful", preview `https://74f73462.roman-creative-studio.pages.dev`, branch alias `https://reconstruction-phase-00.roman-creative-studio.pages.dev`. |
| Second Cloudflare build | **Also exists:** a Workers Builds project `rcs-1` is connected to the same repo. With no Wrangler config, Workers auto-configuration deployed it as a static-assets Worker whose assets directory was **`.` (the whole repository root)**. Wherever `rcs-1` is reachable (its `*.workers.dev` URL and any routes or custom domains), every repository file was served, including `outreach/prospects.csv`, `agency/` and `crm/`. | GitHub check run "Workers Builds: rcs-1"; reproduced with `wrangler deploy --dry-run` (v4.171.0) at `858a549`: *Framework: Static, Output Directory: .* |
| GitHub Pages | **Not active.** The repository reports `has_pages: false`. The old "Deploy to GitHub Pages" workflow **failed** on every push to `main`. | GitHub API: repo metadata; check run `deploy`: `failure`. |
| Build configuration in repo | **None.** No `wrangler.toml`/`wrangler.json`, no build script, no `package.json` (before this branch). | Repository inspection. |
| DNS, TLS, custom-domain binding, env vars, Access policies | **Not verifiable from this environment.** The sandbox cannot reach `romancreativestudio.co`, `*.pages.dev` or the Cloudflare API, and holds no Cloudflare credentials (deliberately). | Network requests refused or failed to resolve. |

### Open questions only the Cloudflare dashboard can answer (owner)

1. **Which project serves `romancreativestudio.co`?** This branch adds `wrangler.jsonc`, which restricts `rcs-1` to the allowlist-only `dist/` build. Without it, the new `functions/` folder makes `rcs-1`'s auto-configuration refuse to build. Also check `rcs-1`'s *workers.dev* setting and disable it if the Worker isn't needed. In Cloudflare, check *Workers & Pages → roman-creative-studio → Custom domains* and *Workers & Pages → rcs-1 → Settings → Domains & Routes*. Exactly one should own the apex domain and `www`. If `rcs-1` is unused, disconnect its Git integration (don't delete it until confirmed) so two pipelines don't build every commit.
2. **Pages build settings** (*roman-creative-studio → Settings → Build*): note the current *Build command*, *Build output directory* and *Root directory* here before changing anything. If the output directory is `/` (repo root) or empty, **every file in the repository is publicly served**, including `agency/`, `crm/` and `outreach/prospects.csv`.
3. **DNS** (*romancreativestudio.co → DNS*): apex and `www` records should be proxied (orange cloud) CNAMEs to the Pages project. Remove any leftover GitHub Pages `A` records (`185.199.108–111.153`) or `*.github.io` CNAMEs.
4. **TLS** (*SSL/TLS*): mode **Full (strict)**, *Always Use HTTPS* **on**, minimum TLS **1.2**, HSTS consistent with `_headers` (`max-age=63072000; includeSubDomains; preload`). Only keep `preload` if every subdomain is HTTPS-only.
5. **Preview protection:** branch previews (`*.roman-creative-studio.pages.dev`) are public by default. To restrict them: *Settings → General → Access policy → Enable access policy* (Cloudflare Access, free tier). This branch also sends `X-Robots-Tag: noindex` on every non-production host.

---

## 2. Recommended Cloudflare Pages settings (apply after review)

| Setting | Value |
|---|---|
| Production branch | `main` |
| Build command | `node scripts/build-public.mjs` |
| Build output directory | `dist` |
| Root directory | *(blank, the repository root, so `functions/` is found)* |
| Node version | Env var `NODE_VERSION=22` |

`scripts/build-public.mjs` copies **only** allowlisted public files (`src/site-policy.js`) into `dist/`, and fails the build if anything internal slips in. `functions/_middleware.js` additionally answers internal paths with a 404 even if the output directory is left at the repo root. That is defence in depth, so the site is protected the moment this branch deploys, before the dashboard setting changes.

### Environment variables and secrets (Pages → Settings → Variables and Secrets)

Set these for **Production** and, with separate values if desired, **Preview**. Use type **Secret** for anything marked secret.

| Name | Required | Type | Purpose |
|---|---|---|---|
| `CRM_WEBHOOK_URL` | **yes** | Secret | Apps Script Web App URL from `crm/README.md` → *Website Inquiry Intake* |
| `CRM_WEBHOOK_SECRET` | **yes** | Secret | Same value as Script Property `INQUIRY_WEBHOOK_SECRET` (≥32 random chars) |
| `NODE_VERSION` | recommended | Plain | `22` |
| `TURNSTILE_SECRET_KEY` | recommended | Secret | Turnstile widget secret. Enables bot verification |
| `REQUIRE_TURNSTILE` | optional | Plain | `true` makes the form refuse to run if the Turnstile secret is missing |
| `CONTACT_FALLBACK_EMAIL` | optional | Plain | Address shown when delivery fails (default `Alexander@romancreativestudio.co`) |
| `ALLOWED_ORIGINS` | optional | Plain | Comma-separated origins (default: apex + `www`; previews on `*.roman-creative-studio.pages.dev` are always allowed unless `ALLOW_PREVIEW_ORIGINS=false`) |
| `RATE_LIMIT_SALT` | optional | Secret | Salt for hashing visitor IPs in rate-limit keys |

Until `CRM_WEBHOOK_URL` and `CRM_WEBHOOK_SECRET` are set, the forms **honestly fail**: the visitor is told the message was not sent and given the email address. They never fake success.

**Turnstile (free, optional but recommended):** Cloudflare dashboard → *Turnstile → Add widget* for `romancreativestudio.co` (+ the `pages.dev` host for previews). Put the **secret key** in `TURNSTILE_SECRET_KEY`. The **site key** is public by design: put it in `<meta name="rcs-turnstile-sitekey" content="…">` in `contact.html`, `book.html` and `blog.html`. The CSP in `_headers` already allows `challenges.cloudflare.com`.

**Rate limiting:** the Function's own limit (5 per 10 minutes per hashed IP) is **best effort**. It is not consistent across Cloudflare isolates or locations, even with KV. Production protection comes from **Turnstile** plus a **WAF rate-limiting rule**. Exact settings, plan caveats and the reliability analysis are in [`RATE-LIMITING.md`](RATE-LIMITING.md) (requirements R1–R8).

---

## 3. Release procedure

> Superseded in detail by `CONTAINMENT-AND-RELEASE-SEQUENCE.md` §4 (merge with build settings unchanged, then switch to `dist`). Kept here for reference.

1. Open a PR from `reconstruction/phase-00` to `main`. **Don't merge without owner approval.**
2. CI (`.github/workflows/ci.yml`) must be green: unit tests, CRM regression, link check, public build, browser end-to-end tests.
3. Cloudflare builds a **preview** for the branch. Verify it:
   ```bash
   node scripts/verify-deployment.mjs https://reconstruction-phase-00.roman-creative-studio.pages.dev
   ```
4. With Preview secrets pointing at the CRM (or a copy of it), send one test inquiry of each type from the preview and confirm the rows in the **Inquiries** sheet. Mark them "TEST" in Owner Notes.
5. Owner approves → merge → Cloudflare deploys `main` → run:
   ```bash
   node scripts/verify-deployment.mjs https://romancreativestudio.co --production
   ```
6. Submit one real-path test inquiry on production and confirm it reaches the CRM.

## 4. Rollback, without re-exposing internal files

**Hazard:** every Cloudflare deployment built **before** the containment commits serves internal files: Pages deployments with the repo root as output, and `rcs-1` versions without `wrangler.jsonc`. Today that is **every existing deployment**. A one-click "Rollback" to any of them, or a `git revert` of the merge, would re-open the exposure. Old deployments also stay reachable at their own `<hash>.roman-creative-studio.pages.dev` URLs even without a rollback.

### 4.1 Zone-level guard that survives any rollback (owner, now, no merge needed)

A **WAF custom rule** on the `romancreativestudio.co` zone runs before any Pages deployment or Worker version, so it keeps protecting the custom domain whichever deployment is live. *Security → WAF → Custom rules → Create rule*, action **Block**, expression:

```bash
node scripts/waf-rule.mjs   # prints the expression to paste
```

The expression is generated (`scripts/waf-rule.mjs`) and tested against every internal path in Git history (`tests/waf-rule.test.mjs`). An earlier hand-written version listed here missed the extensionless URLs Pages serves for HTML files (`/design-system`, `/assets/brand/invoice-template`); don't use it.

Before saving, use the expression builder's preview and test that `/outreach/prospects.csv` and `/design-system` are matched and `/contact.html` and `/assets/js/main.js` are not. The rule covers the custom domain only, not `*.pages.dev` or `*.workers.dev`. For those, use the Pages **Access policy** and turn off `rcs-1`'s `workers.dev` URL (`PRIVATIZATION-PLAN.md` §5).

### 4.2 Safe-rollback procedure

1. Identify the commit of the target deployment (Pages → *Deployments*, or Workers → *Deployments*).
2. Run `node scripts/rollback-guard.mjs <commit>`. **SAFE** means the containment controls are in that tree. **UNSAFE** means **do not roll back to it**. Then confirm the deployment itself was built from `dist/`: `node scripts/verify-deployment.mjs https://<hash>.roman-creative-studio.pages.dev --require-dist` (Access service token in `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET`). Pages rollbacks reuse old build files, so a SAFE commit built before the build-settings change still published the repository root (`CONTAINMENT-AND-RELEASE-SEQUENCE.md` §7).
3. If no SAFE deployment exists to roll back to, **roll forward** instead: revert the specific bad commit(s) on a branch, push, and let Cloudflare build. Never revert the containment commits (`bd69b45` edge middleware/policy/headers, `f00f4d4` `rcs-1` config, and later commits that change those files).
4. After any rollback, run `node scripts/verify-deployment.mjs <url>` and check the internal-path 404s.

### 4.3 Built-in tripwires
- `scripts/build-public.mjs` **refuses to build** if the middleware, site policy or `wrangler.jsonc` `./dist` setting is missing. With the recommended Pages build command, and the `rcs-1` custom build, a revert that drops containment **fails the Cloudflare build** instead of deploying. (Override for emergencies only: `ALLOW_UNSAFE_BUILD=true`.)
- CI runs `rollback-guard.mjs HEAD`, so a branch that removes containment goes red. CI does not block Cloudflare's own deploys; the build-script tripwire does.

### 4.4 Rollback table

| Situation | Action | Time |
|---|---|---|
| Bad production deploy | Pages → *Deployments* → choose a deployment whose commit passes `rollback-guard` → **⋯ → Rollback to this deployment** | < 1 min |
| No SAFE deployment to roll back to | Roll forward: revert the bad commit (not the containment commits) → PR → merge | minutes |
| Forms misbehaving, site fine | Remove `CRM_WEBHOOK_URL` in Pages Production variables and redeploy. Forms fail honestly with the fallback email | minutes |
| CRM intake misbehaving | Apps Script → *Deploy → Manage deployments* → archive the Web App deployment. No CRM data is touched | < 1 min |
| Middleware blocks a legitimate public file | Fix `src/site-policy.js` and roll forward; don't roll back to an unsafe deployment | minutes |
| Old exposing deployments still reachable by hash URL | Pages Access policy now; deleting those deployments needs approval | — |

## 5. History: removed GitHub Pages workflow

`.github/workflows/pages.yml` ("Deploy to GitHub Pages") was removed on this branch. It targeted GitHub Pages, which is not enabled, so its deploy job failed on every push to `main`, and its PR comments wrongly told reviewers that GitHub Pages would publish the site. Its full contents remain in Git history (`git show main:.github/workflows/pages.yml`). Its public-file allowlist was carried forward into `src/site-policy.js` / `scripts/build-public.mjs`.
