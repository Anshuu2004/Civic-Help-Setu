import { describe, it, expect } from 'vitest';
import { withApiErrorContract } from '../api/_lib/errorContract.js';
import { enforceRequestSecurity } from '../api/_lib/requestSecurity.js';
import noticeOrderExplainer from '../api/_lib/handlers/notice-order-explainer.js';
import caregiverChecklist from '../api/_lib/handlers/caregiver-document-checklist.js';
import seniorProxy from '../api/_lib/handlers/senior-proxy-assistance.js';
import mgnregaEvidence from '../api/_lib/handlers/mgnrega-evidence-builder.js';
import pmKisanGuide from '../api/_lib/handlers/pm-kisan-exception-guide.js';
import schemeRenewal from '../api/_lib/handlers/scheme-renewal-calendar.js';

function createMockRes() {
  const headers = new Map();
  const res = {
    statusCode: 200,
    writableEnded: false,
    headersSent: false,
    body: null,
    setHeader(k, v) {
      headers.set(String(k).toLowerCase(), String(v));
    },
    getHeader(k) {
      return headers.get(String(k).toLowerCase());
    },
    removeHeader(k) {
      headers.delete(String(k).toLowerCase());
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.headersSent = true;
      this.writableEnded = true;
      return this;
    },
    end(payload) {
      this.body = payload;
      this.headersSent = true;
      this.writableEnded = true;
      return this;
    },
  };
  return res;
}

describe('Civic Service API Contract Tests (#1584)', () => {
  it('enforces standardized error envelope and correlation headers via withApiErrorContract', async () => {
    const wrapped = withApiErrorContract(async (_req, res) =>
      res.status(429).json({ error: 'rate_limit_exceeded', retryAfterSeconds: 12 })
    );
    const res = createMockRes();
    await wrapped({ method: 'GET', headers: {} }, res);

    expect(res.statusCode).toBe(429);
    expect(res.getHeader('x-correlation-id')).toBeTruthy();
    expect(res.getHeader('cache-control')).toBe('no-store');
    expect(res.getHeader('retry-after')).toBe('12');
    expect(res.body.ok).toBe(false);
    expect(res.body.success).toBe(false);
    expect(res.body.correlationId).toBeTruthy();
    expect(res.body.retryable).toBe(true);
  });

  it('enforces 401 unauthorized, 400 pii_rejected, and 405 method_not_allowed contracts across handlers', async () => {
    const protectedEndpoints = [
      {
        name: 'notice-order-explainer',
        handler: noticeOrderExplainer,
        unauthReq: { method: 'GET', url: '/audit-log', headers: {} },
        piiUrl: '/',
        opts: { authUserOverride: { userId: 'contract-tester', role: 'reviewer' } },
      },
      { name: 'caregiver-document-checklist', handler: caregiverChecklist, unauthReq: { method: 'GET', url: '/', headers: {}, query: {} }, piiUrl: '/households' },
      { name: 'senior-proxy-assistance', handler: seniorProxy, unauthReq: { method: 'GET', url: '/activity', headers: {}, query: {} }, piiUrl: '/delegations' },
      { name: 'mgnrega-evidence-builder', handler: mgnregaEvidence, unauthReq: { method: 'GET', url: '/', headers: {}, query: {} }, piiUrl: '/cases' },
      { name: 'pm-kisan-exception-guide', handler: pmKisanGuide, unauthReq: { method: 'POST', url: '/diagnose', headers: {}, body: {} }, piiUrl: '/diagnose' },
      { name: 'scheme-renewal-calendar', handler: schemeRenewal, unauthReq: { method: 'GET', url: '/export-ics', headers: {} }, piiUrl: '/save' },
    ];

    for (const ep of protectedEndpoints) {
      // 1. Unauthenticated -> 401
      const unauthRes = createMockRes();
      await ep.handler(ep.unauthReq, unauthRes);
      expect(unauthRes.statusCode, `${ep.name} unauthenticated status`).toBe(401);

      // 2. Forbidden PII -> 400
      const piiRes = createMockRes();
      await ep.handler(
        {
          method: 'POST',
          url: ep.piiUrl,
          headers: { 'x-user-id': 'contract-tester', authorization: 'Bearer contract-tester' },
          body: { note: 'Aadhaar 1234 5678 9012' },
        },
        piiRes
      );
      expect(piiRes.statusCode, `${ep.name} PII rejection status`).toBe(400);
      expect(piiRes.body, `${ep.name} PII error payload`).toBeTruthy();

      // 3. Unsupported method -> 405
      const methodRes = createMockRes();
      await ep.handler(
        {
          method: 'PATCH',
          url: '/',
          headers: { 'x-user-id': 'contract-tester', authorization: 'Bearer contract-tester' },
          body: {},
        },
        methodRes,
        ep.opts
      );
      expect(methodRes.statusCode, `${ep.name} method_not_allowed status`).toBe(405);
    }
  });

  it('rejects mutating requests from untrusted origins via enforceRequestSecurity', () => {
    const res = createMockRes();
    const verdict = enforceRequestSecurity(
      {
        method: 'POST',
        headers: { origin: 'https://evil-untrusted.example.com', host: 'civichelpset.org' },
      },
      res
    );
    expect(verdict.allowed).toBe(false);
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('ORIGIN_NOT_ALLOWED');
  });
});
