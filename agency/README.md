# Agency — Internal Files

This folder contains Roman Creative Studio's internal operating system.
These files are **never deployed** to the public website.

Access requires GitHub collaborator permissions on this repository.

## Structure

```
agency/
  docs/         — Company OS (phases 1–12, all SOPs, playbooks)
  brand/        — Brand guidelines, templates, internal design assets
  templates/    — Invoice, letterhead, proposal templates
  finance/      — Financial models, pricing strategy, cash flow
  hr/           — Hiring, onboarding, succession planning
```

## Security Model

The GitHub Actions deployment workflow (`/.github/workflows/pages.yml`) uses
an explicit allowlist. Only files inside `public/` are copied to the
deployment artifact. Nothing in `agency/` is ever uploaded to GitHub Pages.

> **Hosting note (Reconstruction Phase 00, 2026-12-05):** Roman Creative Studio's own website is now served by **Cloudflare Pages** (owner-designated). GitHub Pages references in this document are historical and kept for the record; they are not current deployment instructions. See `docs/reconstruction/DEPLOYMENT.md`. The "never uploaded" statement above was enforced by the old GitHub Pages workflow's allowlist, which Cloudflare does not use: until the Cloudflare build output is confirmed as `dist/`, `functions/_middleware.js` is what blocks `agency/` from being served. This folder is also readable by anyone on GitHub while the repository is public.

The team accesses these files at:
`github.com/4kingdomzspod/roman-creative-studio/tree/main/agency`
