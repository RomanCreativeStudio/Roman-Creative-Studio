#!/usr/bin/env node
/**
 * scripts/waf-rule.mjs
 * Generates the Cloudflare WAF custom-rule expression that blocks internal
 * repository paths on the romancreativestudio.co zone, and exports a matcher
 * with the same logic so tests can prove the rule covers every internal path
 * that has EVER existed in Git history (old Pages deployments and rollbacks
 * contain those files).
 *
 *   node scripts/waf-rule.mjs            # print the expression to paste
 *
 * Why a zone rule: it runs before Pages/Workers, so it protects the custom
 * domain whichever deployment is live (including rollbacks to old
 * deployments) and also when Pages Functions are skipped (Fail Open).
 * It does NOT cover *.pages.dev or *.workers.dev (not on the zone): those
 * need Cloudflare Access / workers.dev disablement.
 *
 * Cloudflare Pages serves "x.html" at "/x" (and "/x/" for x/index.html), so
 * HTML rules are written as prefixes, not exact ".html" matches.
 */
import { PUBLIC_BRAND_FILES } from '../src/site-policy.js';

export const WAF_PREFIXES = [
  '/agency/', '/docs/', '/crm/', '/outreach/', '/tests/', '/scripts/', '/src/',
  '/functions/', '/public/', '/node_modules/', '/dist/', '/.git', // .git covers .github/ and .gitignore
  '/.dev.vars', '/.nojekyll', '/design-system', '/package', '/playwright.config', '/wrangler'
];
export const WAF_EXTENSIONS = ['md', 'csv', 'gs', 'yml', 'yaml', 'toml', 'jsonc', 'mjs', 'cjs', 'ts', 'map', 'env', 'log'];
// Everything under /assets/brand/ except the allowlisted public logos/icons.
export const WAF_BRAND_ALLOW = PUBLIC_BRAND_FILES.map((f) => '/' + f.toLowerCase());

const P = 'lower(http.request.uri.path)';
const q = (s) => JSON.stringify(s);

export function wafExpression() {
  const parts = [
    ...WAF_PREFIXES.map((p) => `starts_with(${P}, ${q(p)})`),
    `lower(http.request.uri.path.extension) in {${WAF_EXTENSIONS.map(q).join(' ')}}`,
    `(starts_with(${P}, "/assets/brand/") and not (${P} in {${WAF_BRAND_ALLOW.map(q).join(' ')}}))`,
    `http.request.uri.path contains "//"`,
    `http.request.uri.path contains ".."`
  ];
  return '(' + parts.join('\n or ') + ')';
}

/** Same logic as wafExpression(), for tests. `path` as Cloudflare sees it. */
export function wafMatches(path) {
  const l = path.toLowerCase();
  const base = l.split('/').pop();
  const ext = base.includes('.') ? base.split('.').pop() : '';
  return WAF_PREFIXES.some((p) => l.startsWith(p)) ||
    WAF_EXTENSIONS.includes(ext) ||
    (l.startsWith('/assets/brand/') && !WAF_BRAND_ALLOW.includes(l)) ||
    path.includes('//') || path.includes('..');
}

/** URL forms Cloudflare Pages may serve a repository file under. */
export function servedForms(file) {
  const p = '/' + file;
  const forms = [p];
  if (p.endsWith('/index.html')) forms.push(p.slice(0, -'index.html'.length), p.slice(0, -'/index.html'.length));
  else if (p.endsWith('.html')) forms.push(p.slice(0, -5), p.slice(0, -5) + '/');
  return forms;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const e = wafExpression();
  console.log(e);
  console.error(`\n(${e.length} characters; Cloudflare limit 4096. Action: Block. Zone: romancreativestudio.co)`);
}
