/**
 * POST /api/inquiry — Cloudflare Pages Function.
 * Validates a website form submission and delivers it to the CRM intake
 * endpoint. See src/inquiry-core.js and docs/reconstruction/DEPLOYMENT.md.
 */
import { handleInquiry } from '../../src/inquiry-core.js';

export const onRequest = (context) => handleInquiry(context.request, context.env);
