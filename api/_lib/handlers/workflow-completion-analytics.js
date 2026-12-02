/* global process */
/**
 * api/_lib/handlers/workflow-completion-analytics.js
 *
 * Server-side API handler for Civic Service Workflow Completion Analytics (#1915).
 *
 * Routes (under /api/workflow-completion-analytics):
 *   GET  /api/workflow-completion-analytics/summary   -> aggregate step metrics with k-cohort suppression (maintainer/analyst/admin)
 *   GET  /api/workflow-completion-analytics/audit-log -> policy update audit log (maintainer/admin)
 *   POST /api/workflow-completion-analytics/event     -> record opt-in allowlisted step event (rejects identifiers/replay)
 *   POST /api/workflow-completion-analytics/policy    -> update cohort threshold / retention days (maintainer/admin)
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import {
  WorkflowCompletionAnalyticsService,
  authorizeAnalyticsMaintainer,
  hasProhibitedTrackingPayload
} from '../../../src/services/privacySafeFeatureAnalyticsService.js';

const rateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });
const analyticsService = new WorkflowCompletionAnalyticsService({ minCohortThreshold: 10, retentionDays: 30 });

async function resolveActor(req) {
  if (req?.auth && req.auth.userId) {
    return req.auth;
  }
  try {
    if (!process.env.CLERK_SECRET_KEY) return null;
    const { createClerkClient } = await import('@clerk/clerk-sdk-node');
    const clerkClient = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
    const authHeader = req.headers?.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) return null;
    const { sub: userId, role, publicMetadata } = await clerkClient.verifyToken(token);
    return {
      userId,
      role: role || publicMetadata?.role || 'citizen',
      jurisdiction: publicMetadata?.jurisdiction || ''
    };
  } catch {
    return null;
  }
}

function getSubRoute(req) {
  const rawUrl = String(req.url || '/');
  const pathname = rawUrl.split('?')[0];
  const idx = pathname.indexOf('/workflow-completion-analytics');
  if (idx === -1) return '/';
  const sub = pathname.slice(idx + '/workflow-completion-analytics'.length);
  return sub || '/';
}

export default async function handler(req, res) {
  const key = clientKey(req);
  const rate = rateLimiter.take(key);
  if (!rate.allowed) {
    return res.status(429).json({
      error: 'rate_limit_exceeded',
      retryAfterSeconds: rate.retryAfterSeconds,
      message: 'Too many requests. Please retry shortly.'
    });
  }

  const method = String(req.method || 'GET').toUpperCase();
  const subRoute = getSubRoute(req);

  if (method === 'POST' && subRoute === '/event') {
    const body = req.body || {};
    if (hasProhibitedTrackingPayload(body)) {
      return res.status(400).json({
        error: 'prohibited_tracking_or_identifier',
        message: 'Identifiers, session replay, and PII payloads are prohibited.'
      });
    }
    const result = analyticsService.recordStepEvent({
      workflowKey: body.workflowKey,
      stepKey: body.stepKey,
      outcome: body.outcome || 'entered',
      optInAnalytics: body.optInAnalytics !== false,
      extra: body.extra || null
    });
    if (!result.ok) {
      return res.status(result.code || 400).json({ error: result.error, message: result.message });
    }
    return res.status(201).json(result);
  }

  if (method === 'GET' && (subRoute === '/' || subRoute === '/summary')) {
    const actor = await resolveActor(req);
    const workflowKey = String(req.query?.workflowKey || 'all');
    const summary = analyticsService.getStepCompletionSummary({ workflowKey, actor });
    if (!summary.ok) {
      return res.status(summary.code || 403).json({ error: summary.error });
    }
    return res.status(200).json(summary);
  }

  if (method === 'GET' && subRoute === '/audit-log') {
    const actor = await resolveActor(req);
    const auth = authorizeAnalyticsMaintainer(actor);
    if (!auth.allowed) {
      return res.status(auth.reason === 'authentication_required' ? 401 : 403).json({ error: auth.reason });
    }
    return res.status(200).json({ auditLog: analyticsService.getAuditLog() });
  }

  if (method === 'POST' && subRoute === '/policy') {
    const actor = await resolveActor(req);
    const body = req.body || {};
    const result = analyticsService.updatePolicy({
      minCohortThreshold: body.minCohortThreshold,
      retentionDays: body.retentionDays,
      actor
    });
    if (!result.ok) {
      return res.status(result.code || 400).json({ error: result.error });
    }
    return res.status(200).json(result);
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

export function resetWorkflowAnalyticsForTesting() {
  analyticsService.minCohortThreshold = 10;
  analyticsService.retentionDays = 30;
  analyticsService.buckets = new Map();
  analyticsService.auditLog = [];
}
