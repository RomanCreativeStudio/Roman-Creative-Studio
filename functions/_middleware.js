/**
 * Cloudflare Pages middleware — runs before static assets are served.
 * Defence in depth: even if the Pages build output directory is the
 * repository root, internal files (agency docs, CRM source, prospect CSVs,
 * internal brand templates, tooling) are answered with the site's 404 page.
 * The preferred fix is ALSO to deploy only dist/ (scripts/build-public.mjs);
 * see docs/reconstruction/DEPLOYMENT.md.
 */
import { isInternalPath } from '../src/site-policy.js';

const PRODUCTION_HOSTS = new Set(['romancreativestudio.co', 'www.romancreativestudio.co']);

export async function onRequest(context) {
  const url = new URL(context.request.url);

  if (!url.pathname.startsWith('/api/') && isInternalPath(url.pathname)) {
    let body = 'Not Found';
    let type = 'text/plain; charset=utf-8';
    try {
      const page = await context.env.ASSETS.fetch(new URL('/404.html', url.origin));
      if (page.ok) { body = await page.text(); type = 'text/html; charset=utf-8'; }
    } catch (_) { /* fall back to plain text */ }
    return new Response(body, {
      status: 404,
      headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
    });
  }

  const response = await context.next();
  if (!PRODUCTION_HOSTS.has(url.hostname)) {
    // Keep *.pages.dev previews out of search results.
    const res = new Response(response.body, response);
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return res;
  }
  return response;
}
