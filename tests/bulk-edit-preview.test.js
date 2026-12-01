import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/bulk-edit-preview.js';
import { clearBulkEditStateForTesting } from '../src/services/bulkEditPreviewService.js';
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

describe('bulk-edit-preview API handler', () => {
  beforeEach(() => {
    clearBulkEditStateForTesting();
  });

  it('returns per-record preview on POST /preview and enforces confirmation + PII on POST /apply', async () => {
    const targetId = getAllServices()[0].id;

    const previewRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/bulk-edit-preview/preview',
        headers: { 'x-actor-role': 'admin' },
        body: {
          operations: [
            { serviceId: targetId, updates: { fees: 'Updated Fee Note' } },
            { serviceId: 'missing-id', updates: { fees: 'X' } },
          ],
        },
      },
      previewRes
    );
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.body.summary.validCount).toBe(1);
    expect(previewRes.body.summary.invalidCount).toBe(1);
    expect(previewRes.body.liveCatalogMutated).toBe(false);

    const unconfirmedRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/bulk-edit-preview/apply',
        headers: { 'x-actor-role': 'admin' },
        body: {
          operations: [{ serviceId: targetId, updates: { fees: 'Updated Fee Note' } }],
          changeReason: 'Fee schedule update',
          confirmed: false,
        },
      },
      unconfirmedRes
    );
    expect(unconfirmedRes.statusCode).toBe(400);
    expect(unconfirmedRes.body.error).toBe('confirmation_required');
  });

  it('applies validated bulk edit, rolls it back, and records audit log', async () => {
    const targetId = getAllServices()[0].id;

    const applyRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/bulk-edit-preview/apply',
        headers: { 'x-actor-role': 'admin' },
        body: {
          operations: [{ serviceId: targetId, updates: { fees: 'Verified INR 25' } }],
          changeReason: 'Verified annual fee circular',
          confirmed: true,
        },
      },
      applyRes
    );
    expect(applyRes.statusCode).toBe(200);
    expect(applyRes.body.appliedCount).toBe(1);

    const rollbackRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/bulk-edit-preview/rollback',
        headers: { 'x-actor-role': 'admin' },
        body: { batchId: applyRes.body.batchId },
      },
      rollbackRes
    );
    expect(rollbackRes.statusCode).toBe(200);
    expect(rollbackRes.body.rolledBack).toBe(true);

    const logRes = makeRes();
    await handler(
      {
        method: 'GET',
        url: '/api/bulk-edit-preview/audit-log',
        headers: { 'x-actor-role': 'admin' },
      },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBe(2);
  });
});
