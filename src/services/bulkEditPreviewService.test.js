import { describe, it, expect, beforeEach } from 'vitest';
import {
  previewBulkCatalogEdit,
  applyBulkEditPreview,
  rollbackBulkEditBatch,
  listCatalogServicesForBulkEdit,
  getBulkEditAuditLog,
  clearBulkEditStateForTesting,
} from './bulkEditPreviewService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-1',
    name: 'Birth Certificate',
    department: 'Health',
    jurisdiction: 'Maharashtra',
    fees: 'INR 20',
  },
  {
    id: 'svc-2',
    name: 'Death Certificate',
    department: 'Health',
    jurisdiction: 'Delhi',
    fees: 'INR 20',
  },
];

describe('bulkEditPreviewService', () => {
  beforeEach(() => {
    clearBulkEditStateForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('produces per-record validation preview without mutating catalog, applies valid edits, and supports rollback', () => {
    const preview = previewBulkCatalogEdit({
      operations: [
        { serviceId: 'svc-1', updates: { fees: 'INR 30', sourceUrl: 'https://aaplesarkar.mahaonline.gov.in' } },
        { serviceId: 'svc-2', updates: { fees: 'INR 30' } }, // Delhi denied for Maharashtra maintainer
        { serviceId: 'svc-missing', updates: { fees: 'INR 10' } },
      ],
      actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
      services: SAMPLE_SERVICES,
    });

    expect(preview.liveCatalogMutated).toBe(false);
    expect(preview.summary.validCount).toBe(1);
    expect(preview.summary.invalidCount).toBe(2);
    expect(preview.records[0].diffs.length).toBe(2);

    const applied = applyBulkEditPreview({
      operations: [{ serviceId: 'svc-1', updates: { fees: 'INR 30' } }],
      changeReason: 'Updated municipal fee schedule.',
      confirmed: true,
      actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
      services: SAMPLE_SERVICES,
    });
    expect(applied.appliedCount).toBe(1);
    expect(applied.recoverable).toBe(true);
    expect(listCatalogServicesForBulkEdit({ services: SAMPLE_SERVICES })[0].fees).toBe('INR 30');

    const rolled = rollbackBulkEditBatch({ batchId: applied.batchId, actor: { role: 'admin' } });
    expect(rolled.rolledBack).toBe(true);
    expect(listCatalogServicesForBulkEdit({ services: SAMPLE_SERVICES })[0].fees).toBe('INR 20');

    const log = getBulkEditAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBe(2);
  });

  it('requires confirmation, rejects PII, unsafe URLs, and unauthorized roles', () => {
    expect(() =>
      applyBulkEditPreview({
        operations: [{ serviceId: 'svc-1', updates: { fees: 'INR 50' } }],
        changeReason: 'Missing confirmation flag.',
        confirmed: false,
        actor: { role: 'admin' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/confirmation/i);

    expect(() =>
      applyBulkEditPreview({
        operations: [{ serviceId: 'svc-1', updates: { fees: 'INR 50' } }],
        changeReason: 'Contact officer@example.com',
        confirmed: true,
        actor: { role: 'admin' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/personal data/i);

    const unsafePreview = previewBulkCatalogEdit({
      operations: [{ serviceId: 'svc-1', updates: { sourceUrl: 'javascript:alert(1)' } }],
      actor: { role: 'admin' },
      services: SAMPLE_SERVICES,
    });
    expect(unsafePreview.records[0].valid).toBe(false);

    expect(() =>
      previewBulkCatalogEdit({
        operations: [{ serviceId: 'svc-1', updates: { fees: 'INR 50' } }],
        actor: { role: 'citizen' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/not permitted/i);
  });
});
