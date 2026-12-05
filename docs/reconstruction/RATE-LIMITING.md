# Rate Limiting & Abuse Controls: Reliability Review

**Question:** is the `/api/inquiry` rate limit reliable across Cloudflare isolates?
**Short answer:** **No, not on its own, and it was never meant to be the only control.** The code-level limiter is a best-effort speed bump. Production protection needs two dashboard settings: **Turnstile** (bot verification) and a **WAF rate-limiting rule** (edge burst control). Both are free and need no code change; the code is already wired for them.

## 1. How the code limiter behaves (`src/inquiry-core.js` → `checkRateLimit`)

Policy: 5 submissions per 10 minutes per visitor (key = salted SHA-256 of `CF-Connecting-IP`), checked **before** the body is parsed.

| Backend (first available wins) | Consistency across isolates / locations | Failure behaviour | Verdict |
|---|---|---|---|
| **In-memory map** (default, no binding) | **None.** Each V8 isolate has its own counter. Cloudflare runs many isolates per location, in every location, and recycles them freely. A determined sender spread across isolates or locations gets far more than 5 | n/a | Speed bump only |
| **KV** (`INQUIRY_KV` binding) | **Eventually consistent:** writes can take up to about a minute to be visible in other locations; read-then-write is **not atomic** (concurrent requests can both pass); KV also limits writes to the same key to about 1 per second | **Fixed in this round:** if KV errors (e.g. the free plan's daily write quota, about 1,000 writes/day at the time of writing; *verify*), the limiter falls back to memory instead of failing the submission. Before the fix, an abuse spike could have exhausted the KV quota and broken the form for real visitors | Better than memory; not a hard limit |
| **Workers Rate Limiting binding** (`INQUIRY_RATE_LIMITER`) | Counters are **per Cloudflare location** and intentionally permissive; periods of 10 or 60 seconds only | Falls back to memory on error (fixed in this round) | Good for bursts; *verify* the binding is supported for Pages Functions on your plan |
| **Durable Object counter** (not implemented) | Strongly consistent, globally correct | — | The only truly global option. Needs a separate Worker (Pages Functions can't define Durable Objects) and more moving parts. Not recommended at current traffic |

**Conclusion:** none of the in-code backends is a guaranteed global limit, and that's acceptable. The controls below do the real work, in front of the Function.

## 2. Layered controls (current state)

| Layer | Stops | Status |
|---|---|---|
| 1. **WAF rate-limiting rule** (zone level, runs before Functions) | Bursts from one IP | **Owner action**, see §3 |
| 2. **Turnstile** (server-verified) | Automated bots, including distributed ones | Code ready; **owner action**: create a widget, set the secret, add the site key |
| 3. Origin allowlist (production + this project's previews only) | Cross-site form posting | Active in code |
| 4. Honeypot + minimum fill time (2.5 s) + 24 h form expiry | Naive bots | Active in code |
| 5. Code rate limiter (§1) | Casual repeats | Active (best effort) |
| 6. 16 KB body cap, strict field validation | Oversized/malformed payloads | Active in code |
| 7. CRM idempotency (Submission ID) + Apps Script lock | Duplicate rows from retries | Active in `CRM_Inquiries.gs` |

## 3. Remaining production configuration requirements

| # | Setting | Required? | Where | Value |
|---|---|---|---|---|
| R1 | `CRM_WEBHOOK_URL`, `CRM_WEBHOOK_SECRET` | **Required** (otherwise forms honestly fail) | Pages → Settings → Variables and Secrets (Production) | See `DEPLOYMENT.md` §2 |
| R2 | Turnstile widget + `TURNSTILE_SECRET_KEY` + site key in `<meta name="rcs-turnstile-sitekey">` on `contact.html`, `book.html`, `blog.html` | **Required for production** (strongly recommended) | Cloudflare → Turnstile; Pages secrets; a one-line HTML change per page | Widget mode "Managed"; hostnames: apex, `www`, `roman-creative-studio.pages.dev` |
| R3 | `REQUIRE_TURNSTILE=true` | Recommended, once R2 is done | Pages variables (Production) | Prevents silently running without bot protection if the secret is removed |
| R4 | WAF rate-limiting rule | **Required for production** | Security → WAF → Rate limiting rules | If: `http.request.uri.path eq "/api/inquiry" and http.request.method eq "POST"`. Characteristic: IP. **Threshold: 3 requests per 10 seconds → Block.** The free plan restricts the period and block duration (often to 10 s); *verify* what your plan offers and use the longest available |
| R5 | `RATE_LIMIT_SALT` | Recommended | Pages secret | Random string; keeps rate-limit keys from being reversible to IPs |
| R6 | KV binding `INQUIRY_KV` | Optional | Pages → Settings → Bindings | Improves the code limiter; safe now that quota errors degrade gracefully |
| R7 | Apps Script notification quota | Awareness | — | `MailApp` has a daily recipient quota (100/day on consumer Google accounts, higher on Workspace; *verify*). A flood can exhaust owner notifications. **Records are still stored**, and notification failure never fails the submission |
| R8 | Monitoring | Recommended | Pages → Functions → Logs / Real-time logs | Function logs carry `{evt:"inquiry", outcome, code}` without personal data. Watch for `rate_limited`, `rejected`, `degraded`, `crm_*` |

## 4. Acceptance tests for these controls
Covered in `STAGING-AND-ACCEPTANCE.md` §3 (B10–B13): a burst triggers the WAF block or a 429; a missing Turnstile token is rejected; a degraded KV keeps the form working.
