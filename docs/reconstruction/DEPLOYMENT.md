# Deployment, Configuration & Rollback Runbook

**Status:** Reconstruction Phase 00 — prepared on branch `reconstruction/phase-00`, **not deployed to production**.
**Production host:** Cloudflare (owner-designated). **Source control:** GitHub.

---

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

**Rate limiting:** the Function applies 5 submissions per 10 minutes per visitor (hashed IP). Without a binding, that counter is per-isolate (best effort). For a hard limit, add **one** of:
- a KV namespace bound as `INQUIRY_KV` (Pages → Settings → Bindings), or
- a Cloudflare WAF rate-limiting rule: *Security → WAF → Rate limiting rules*, matching `URI Path equals /api/inquiry`, 5 requests / 10 min / IP → Block. Available on the free plan (one rule).

---

## 3. Release procedure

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

## 4. Rollback

| Situation | Action | Time |
|---|---|---|
| Bad production deploy | Cloudflare → *Workers & Pages → roman-creative-studio → Deployments* → pick the last good production deployment → **⋯ → Rollback to this deployment**. Instant; no Git change needed. | < 1 min |
| Need the code reverted too | `git revert <merge-commit>` on a branch → PR → merge. Cloudflare redeploys automatically. | minutes |
| Forms misbehaving but site fine | Remove `CRM_WEBHOOK_URL` in Pages settings and redeploy. Forms then fail honestly with the fallback email while the issue is investigated. | minutes |
| CRM intake misbehaving | Apps Script → *Deploy → Manage deployments* → archive the Web App deployment (the URL stops accepting). No CRM data is touched. | < 1 min |
| Middleware blocks something it shouldn't | Edit `src/site-policy.js`, or as an emergency, roll back the deployment (row 1). | minutes |

Every change on this branch is an ordinary Git commit, so each one is reviewable and individually revertible.

## 5. History: removed GitHub Pages workflow

`.github/workflows/pages.yml` ("Deploy to GitHub Pages") was removed on this branch. It targeted GitHub Pages, which is not enabled, so its deploy job failed on every push to `main`, and its PR comments wrongly told reviewers that GitHub Pages would publish the site. Its full contents remain in Git history (`git show main:.github/workflows/pages.yml`). Its public-file allowlist was carried forward into `src/site-policy.js` / `scripts/build-public.mjs`.
