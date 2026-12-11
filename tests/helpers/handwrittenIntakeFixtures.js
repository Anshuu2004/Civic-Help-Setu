/**
 * Synthetic records for the handwritten counter intake tests (#2756).
 *
 * Everything here is invented: names, numbers and addresses are made up, and the records are
 * typed by hand through the core service (src/services/handwrittenCounterIntakeService.js)
 * exactly as the staff page does. Nothing here measures recognition accuracy.
 */
import { randomUUID } from 'node:crypto';
import { createCounterRecord, sha256Hex } from '../../src/services/handwrittenCounterIntakeService.js';
import { buildCounterSchema, buildIntakePayload } from '../../src/services/handwrittenIntakeWorkflow.js';
import { getIntakeForm } from '../../src/data/handwrittenIntakeForms.js';

export const FIXTURE_NOW = Date.parse('2026-12-09T10:00:00Z');
export const STAFF_REF = 'stf-0123456789abcdef01234567';
export const OTHER_STAFF_REF = 'stf-fedcba9876543210fedcba98';

/** Synthetic values; every one is easy to search for in stored or logged data. */
export const SAMPLE_VALUES = Object.freeze({
  applicantName: 'Synthetic Asha Kumari',
  guardianName: 'Synthetic Ramesh Kumar',
  dateOfBirth: '10-04-1990',
  mobileNumber: '9800012345',
  address: 'House 12, Demo Nagar',
  pinCode: '110001',
  purpose: 'Synthetic scholarship',
  vehicleClass: 'LMV',
});

export const newTestIntakeId = () => `hci-${randomUUID()}`;

/**
 * A completed, verified payload, built the way the page builds it: edit every field, verify
 * every field one by one, complete, then add the counter context and audit log.
 */
export function buildVerifiedPayload({
  formId = 'income-certificate-application',
  values = {},
  staff = { id: STAFF_REF, role: 'counter_staff' },
  formScript = 'Latn',
  now = () => FIXTURE_NOW,
} = {}) {
  const form = getIntakeForm(formId);
  const record = createCounterRecord(buildCounterSchema(form, { formScript }), null, { now });
  for (const field of form.fields) {
    record.edit(staff, field.key, Object.prototype.hasOwnProperty.call(values, field.key) ? values[field.key] : SAMPLE_VALUES[field.key]);
    record.verify(staff, field.key);
  }
  const completed = record.complete(staff);
  return buildIntakePayload({ completed, auditLog: record.auditLog(), form, formScript });
}

/**
 * Re-number and re-hash an edited core audit log the way the core hashes it, so a test can
 * build a log whose chain is valid but whose content is wrong (for example a missing
 * `verified` event). This is what a modified client could send.
 */
export function rehashCoreAudit(events) {
  let prev = '0'.repeat(64);
  return events.map((event, index) => {
    const body = { ...event };
    delete body.hash;
    body.seq = index + 1;
    body.prevHash = prev;
    const hash = sha256Hex(JSON.stringify(body));
    prev = hash;
    return { ...body, hash };
  });
}

export const clone = (value) => JSON.parse(JSON.stringify(value));
