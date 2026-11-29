import { describe, it, expect } from 'vitest';
import handler from '../api/_lib/handlers/service-catalog-export.js';

function mockRes() {
  const out = { statusCode: 200, body: null };
  return {
    status(code) {
      out.statusCode = code;
      return this;
    },
    json(payload) {
      out.body = payload;
      return out;
    },
  };
}

describe('service-catalog-export API handler', () => {
  it('lists available fields, validates unknown fields (400), and rejects PII (400)', async () => {
    const fields = await handler({ method: 'GET', url: '/fields', headers: {} }, mockRes());
    expect(fields.statusCode).toBe(200);
    expect(fields.body.publicFields).toContain('name');
    expect(fields.body.adminOnlyFields).toContain('internalNotes');

    const badField = await handler(
      {
        method: 'POST',
        url: '/export',
        headers: { 'x-user-id': 'citizen-1' },
        body: { selectedFields: ['nonexistentField'] },
      },
      mockRes()
    );
    expect(badField.statusCode).toBe(400);

    const pii = await handler(
      {
        method: 'POST',
        url: '/export',
        headers: { 'x-user-id': 'citizen-1' },
        body: { category: '1234 5678 9012', selectedFields: ['id'] },
      },
      mockRes()
    );
    expect(pii.statusCode).toBe(400);
    expect(pii.body.error).toBe('pii_rejected');
  });

  it('enforces role authorization on restricted fields and exports public CSV/JSON', async () => {
    const citizenRestricted = await handler(
      {
        method: 'POST',
        url: '/export',
        headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' },
        body: { selectedFields: ['id', 'internalNotes'] },
      },
      mockRes()
    );
    expect(citizenRestricted.statusCode).toBe(403);

    const publicCsv = await handler(
      {
        method: 'POST',
        url: '/export',
        headers: { 'x-user-id': 'citizen-1', 'x-user-role': 'citizen' },
        body: { selectedFields: ['id', 'name', 'category'], format: 'csv' },
      },
      mockRes()
    );
    expect(publicCsv.statusCode).toBe(200);
    expect(publicCsv.body.format).toBe('csv');
    expect(publicCsv.body.recordCount).toBeGreaterThan(0);
  });
});
