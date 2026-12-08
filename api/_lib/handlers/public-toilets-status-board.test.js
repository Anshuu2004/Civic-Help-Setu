import { describe, it, expect, beforeEach } from 'vitest';
import {
  createPublicToiletHandler,
  validateToiletSubmissionPayload,
} from './public-toilets.js';
import { FirestoreToiletStore } from '../publicToiletStore.js';
import { ToiletFirestoreFixture } from '../../../tests/helpers/toiletFirestore.js';

const baseCorrection = {
  facilityId: 'pt-blr-ward150-001',
  reportType: 'correction',
  field: 'facilities',
  proposedValue: 'Handwashing station has no water',
  description: 'Visited today and the tap was dry.',
};

describe('Public toilet status board API (#1107)', () => {
  let db;
  let handler;

  beforeEach(() => {
    db = new ToiletFirestoreFixture();
    handler = createPublicToiletHandler({ getStore: async () => new FirestoreToiletStore(db) });
  });

  const createMockRes = () => ({
    statusCode: 200,
    headers: {},
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
    setHeader(key, value) { this.headers[key] = value; },
  });

  it('accepts anonymous correction reports', () => {
    expect(validateToiletSubmissionPayload(baseCorrection)).toEqual([]);
  });

  it('rejects correction reports that include reporter identity or location history', () => {
    const withIdentity = validateToiletSubmissionPayload({
      ...baseCorrection,
      reporterName: 'A citizen',
      userLocationHistory: [{ lat: 12.9, lng: 77.6 }],
    });
    expect(withIdentity.some((error) => error.includes('reporter identity'))).toBe(true);
  });

  it('accepts optional essential-facility observations on community feedback', () => {
    const errors = validateToiletSubmissionPayload({
      facilityId: 'pt-blr-ward150-001',
      reportType: 'citizen_feedback',
      rating: 4,
      cleanlinessLevel: 'clean',
      description: 'Visited in the evening and the facilities were usable.',
      observedWater: true,
      observedHandwashing: false,
      observedLighting: true,
      observedAccessibleStall: true,
      observedMaintenanceOk: true,
    });
    expect(errors).toEqual([]);
  });

  it('requires field=closure for closure reports', () => {
    const errors = validateToiletSubmissionPayload({
      facilityId: 'pt-blr-ward150-001',
      reportType: 'closure_report',
      field: 'facilities',
      description: 'Gate was locked and a notice said closed.',
    });
    expect(errors.some((error) => error.includes('field=closure'))).toBe(true);
  });

  it('stores a correction report with its proposed field and value', async () => {
    const req = {
      method: 'POST',
      headers: { 'x-forwarded-for': '127.0.0.1', 'idempotency-key': 'correction-key-123456' },
      body: baseCorrection,
    };
    const res = createMockRes();

    await handler(req, res);

    expect(res.statusCode).toBe(201);
    expect(res.body.receiptSeal).toMatch(/^PT-/);
    const stored = [...db.records.values()][0];
    expect(stored.reportType).toBe('correction');
    expect(stored.field).toBe('facilities');
    expect(stored.proposedValue).toBe('Handwashing station has no water');
    expect(stored.reporterIdentity).toBeUndefined();
  });
});
