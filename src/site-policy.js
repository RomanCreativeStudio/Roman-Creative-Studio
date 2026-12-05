/**
 * src/site-policy.js
 * ---------------------------------------------------------------------------
 * Single source of truth for which repository paths are PUBLIC website
 * files and which are INTERNAL (agency docs, CRM source, prospect data,
 * internal brand templates, tooling). Used by:
 *   - functions/_middleware.js  (blocks internal paths at the edge, 404)
 *   - scripts/build-public.mjs  (builds an allowlist-only dist/ folder)
 *   - tests
 */

// Root-level files that are part of the public site.
export const PUBLIC_ROOT_FILES = [
  'index.html', 'about.html', 'portfolio.html', 'pricing.html', 'blog.html',
  'contact.html', 'book.html', 'process.html', 'privacy.html', 'terms.html',
  '404.html', 'sitemap.xml', 'robots.txt', 'site.webmanifest', 'humans.txt',
  'security.txt', '_headers', '_redirects', 'CNAME'
];

// Directories copied whole.
export const PUBLIC_DIRS = [
  'assets/css', 'assets/js', 'assets/images', 'resources', 'services', 'portfolio', '.well-known'
];

// Individually allowlisted brand assets used by public pages.
export const PUBLIC_BRAND_FILES = [
  'favicon.svg', 'logo-icon.svg', 'logo-monogram.svg', 'logo-primary.svg',
  'logo-primary-white.svg', 'logo-stacked.svg', 'logo-stacked-white.svg',
  'logo-wordmark.svg', 'favicon-16x16.png', 'favicon-32x32.png',
  'apple-touch-icon.png', 'android-chrome-192x192.png', 'android-chrome-512x512.png',
  'og-image.jpg'
].map((f) => 'assets/brand/' + f);

const INTERNAL_PREFIXES = [
  '/agency/', '/docs/', '/crm/', '/outreach/', '/tests/', '/scripts/', '/src/',
  '/functions/', '/.github/', '/.git/', '/node_modules/', '/public/', '/dist/'
];

const INTERNAL_EXACT = new Set([
  '/README.md', '/ROADMAP.md', '/package.json', '/package-lock.json',
  '/design-system.html', '/design-system', '/wrangler.toml', '/wrangler.json',
  '/wrangler.jsonc', '/.dev.vars', '/.dev.vars.example', '/.gitignore', '/.nojekyll',
  '/playwright.config.mjs'
]);

const INTERNAL_EXTENSIONS = /\.(md|gs|csv|mjs|cjs|ts|map|env|log|yml|yaml|toml)$/i;

/** True when a URL pathname must never be served publicly. */
export function isInternalPath(pathname) {
  let p;
  try { p = decodeURIComponent(pathname); } catch (_) { return true; }
  p = p.replace(/\/{2,}/g, '/');
  if (p.includes('..')) return true;
  const lower = p.toLowerCase();
  if (INTERNAL_EXACT.has(p) || INTERNAL_EXACT.has(lower)) return true;
  if (INTERNAL_PREFIXES.some((pre) => lower.startsWith(pre) || lower + '/' === pre)) return true;
  if (INTERNAL_EXTENSIONS.test(lower)) return true;
  if (lower.startsWith('/assets/brand/')) {
    return !PUBLIC_BRAND_FILES.includes(lower.slice(1)) && !PUBLIC_BRAND_FILES.includes(p.slice(1));
  }
  // Allow js only from the public asset folder.
  if (lower.endsWith('.js') && !lower.startsWith('/assets/js/')) return true;
  return false;
}
