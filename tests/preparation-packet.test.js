import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/preparation-packet.js';
import { clearPreparationPacketsForTesting } from '../src/services/applicationPreparationPacketService.js';
import { getAllServices } from '../src/services/serviceCatalog.js';

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('preparation-packet API handler', () => {
  beforeEach(() => {
    clearPreparationPacketsForTesting();
  });

  it('generates printable packet on GET/POST and rejects PII in citizenNotes', async () => {
    const targetId = getAllServices()[0].id;

    const getRes = makeRes();
    await handler({ method: 'GET', url: `/api/preparation-packet?serviceId=${encodeURIComponent(targetId)}`, headers: {} }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.packet.officialSection.isOfficial).toBe(true);
    expect(getRes.body.printableText).toContain('APPLICATION PREPARATION PACKET');

    const piiRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/preparation-packet/generate',
        headers: {},
        body: { serviceId: targetId, citizenNotes: 'Email citizen@example.com' },
      },
      piiRes
    );
    expect(piiRes.statusCode).toBe(400);
    expect(piiRes.body.error).toBe('pii_rejected');
  });

  it('enforces role auth on POST /template and returns audit log', async () => {
    const targetId = getAllServices()[0].id;

    const unauthRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/preparation-packet/template',
        headers: {},
        body: { serviceId: targetId, officialGuidanceNote: 'Note' },
      },
      unauthRes
    );
    expect(unauthRes.statusCode).toBe(401);

    const okRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/preparation-packet/template',
        headers: { 'x-actor-role': 'admin' },
        body: { serviceId: targetId, officialGuidanceNote: 'Bring original fee receipt.' },
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);

    const logRes = makeRes();
    await handler(
      { method: 'GET', url: '/api/preparation-packet/audit-log', headers: { 'x-actor-role': 'admin' } },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBe(1);
  });
});
