# Roman Creative Studio

Premium digital agency helping businesses build, grow, and scale through strategy, design, and technology.

**Website:** [romancreativestudio.co](https://romancreativestudio.co)  
**Contact:** Alexander@romancreativestudio.co

---

## What We Do

We build digital experiences that grow businesses — from brand identity and custom websites to SEO, automation, and ongoing care.

| Phase | Services |
|-------|----------|
| **Build** | Brand Identity · Custom Websites · Landing Pages · Redesigns |
| **Grow** | Local SEO · Conversion Optimization · Analytics |
| **Scale** | Website Care · Hosting · AI Automation · CRM Integrations |

---

## Repository Structure

```
/
├── index.html              # Homepage
├── about.html              # About page
├── pricing.html            # Pricing
├── portfolio.html          # Portfolio
├── process.html            # Our process
├── blog.html               # Blog
├── contact.html            # Contact
├── book.html               # Booking
├── design-system.html      # Live design system reference
├── services/               # Industry-specific service pages
│   ├── dentist-websites.html
│   └── church-websites.html
├── resources/              # Lead magnet guides
│   ├── website-audit-checklist.html
│   ├── local-seo-guide.html
│   └── conversion-rate-guide.html
├── assets/
│   ├── css/                # Design tokens → base → layout → components
│   ├── js/                 # Site JavaScript
│   ├── images/             # Photography and logo
│   └── brand/              # Brand asset files
└── docs/                   # Agency Operating System (AOS v1.0)
    ├── AuditReport.md
    ├── brand/
    ├── design-system/
    ├── website/
    ├── sales/
    ├── client-experience/
    ├── marketing/
    ├── operations/
    ├── growth/
    └── roadmap/
```

---

## Agency Operating System

The `/docs` folder is the Roman Creative Studio internal operating system — covering brand identity, design system, sales process, client journey, marketing strategy, operations standards, and growth planning.

Start here: [docs/AuditReport.md](docs/AuditReport.md)

---

## Tech Stack

- **Production hosting:** Cloudflare (owner-confirmed; project, origin and deployment settings pending independent verification)
- **Source control:** GitHub; legacy GitHub Pages references are historical or unverified, not authoritative deployment instructions.
- **Domain:** romancreativestudio.co
- **Stack:** Vanilla HTML · CSS Custom Properties · Vanilla JS
- **Design System:** 4-layer CSS architecture — `tokens.css` → `base.css` → `layout.css` → `components.css`
- **No build system** — static source; confirm Cloudflare deployment directory and exclusions before changing deployment. `.nojekyll` is retained for legacy compatibility.
- **Brand colors:** Charcoal `#0C0E11` · Dark `#1B1E23` · Gold `#D4AF37` · Warm white `#F0EFE9`
