/**
 * GET /api/health — deployment verification endpoint.
 * Reports only whether integrations are configured (booleans), never values.
 */
import { configStatus } from '../../src/inquiry-core.js';

export const onRequestGet = ({ env }) =>
  new Response(JSON.stringify({ ok: true, service: 'rcs-site', config: configStatus(env) }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
