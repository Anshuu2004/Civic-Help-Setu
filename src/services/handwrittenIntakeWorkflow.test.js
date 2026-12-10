import { describe, expect, it } from 'vitest';
import { DISCLAIMER } from './handwrittenCounterIntakeService';
import {
  DELETE_REASONS,
  PERMANENT_SUBMIT_CODES,
  buildCounterSchema,
  canIntake,
  canonicalJson,
  chainIntakeAudit,
  createHandwrittenIntakeWorkflow,
  describeIntakeForm,
  findIdentityNumberFields,
  listIntakeForms,
  looksLikeIdentityNumber,
  payloadHash,
  resolveIntakeOffice,
  resolveIntakeRole,
  validateIntakeRecord,
  verifyIntakeAuditChain,
} from './handwrittenIntakeWorkflow';
import { createMemoryIntakeStore } from './handwrittenIntakeMemoryStore';
import { HANDWRITTEN_INTAKE_FORMS, getIntakeForm } from '../data/handwrittenIntakeForms';
import { getCounterJourneyById } from '../data/civicCounterJourneyData';
import { FIXTURE_NOW, SAMPLE_VALUES, STAFF_REF, buildVerifiedPayload, clone, newTestIntakeId, rehashCoreAudit } from '../../tests/helpers/handwrittenIntakeFixtures';

// All records are synthetic (tests/helpers/handwrittenIntakeFixtures.js).
const DAY = 24 * 3600 * 1000;
const SOUTH = 'delhi-south-collectorate';
const RTO = 'delhi-rto-sarai-kale-khan';
const staff = { ref: 'stf-server-staff', role: 'counter_staff', officeId: SOUTH };
const supervisor = { ref: 'stf-server-super', role: 'supervisor', officeId: SOUTH };
const rtoStaff = { ref: 'stf-server-rto', role: 'counter_staff', officeId: RTO };
const headOffice = { ref: 'stf-server-admin', role: 'supervisor', officeId: '*' };
const valueText = Object.values(SAMPLE_VALUES).filter((v) => v.length > 4);
const holdsNoValues = (data) => valueText.every((v) => !JSON.stringify(data).includes(v));

function setup({ retentionDays } = {}) {
  let t = FIXTURE_NOW;
  const store = createMemoryIntakeStore();
  const workflow = createHandwrittenIntakeWorkflow({ store, nowMs: () => t, retentionDays });
  return { store, workflow, tick: (ms) => { t += ms; } };
}

describe('form layouts and the counter journey', () => {
  it('every layout points at a real journey, counter and office', () => {
    for (const form of HANDWRITTEN_INTAKE_FORMS) {
      const d = describeIntakeForm(form);
      expect(d).not.toBeNull();
      const journey = getCounterJourneyById(form.journeyId);
      expect(journey.counters.some((c) => c.id === form.counterId)).toBe(true);
      expect(d.officeId).toBe(journey.officeId);
      expect(form.fields.some((f) => /aadhaar|pan|photo|biometric/i.test(f.key))).toBe(false);
    }
  });

  it('lists layouts by office and journey, and leaves out broken ones', () => {
    expect(listIntakeForms({ officeId: SOUTH }).map((f) => f.id)).toEqual(['income-certificate-application']);
    expect(listIntakeForms({ officeId: '*' }).length).toBe(HANDWRITTEN_INTAKE_FORMS.length);
    expect(listIntakeForms({ officeId: '*', journeyId: 'driving-licence-delhi-rto' }).map((f) => f.id)).toEqual(['driving-licence-application']);
    expect(listIntakeForms({ officeId: '' })).toEqual([]);
    const broken = [{ ...HANDWRITTEN_INTAKE_FORMS[0], journeyId: 'no-such-journey' }];
    expect(listIntakeForms({ officeId: '*' }, broken)).toEqual([]);
  });

  it('expects the chosen script only on fields written in the language of the form', () => {
    const form = getIntakeForm('income-certificate-application');
    const schema = buildCounterSchema(form, { formScript: 'Deva' });
    expect(schema.fields.find((f) => f.key === 'applicantName').expectedScript).toBe('Deva');
    expect(schema.fields.find((f) => f.key === 'pinCode').expectedScript).toBeUndefined();
    expect(buildCounterSchema(form, { formScript: 'unknown' }).fields.every((f) => f.expectedScript === undefined)).toBe(true);
  });
});

describe('roles and office scope', () => {
  it('reads the intake role and office from public metadata only', () => {
    expect(resolveIntakeRole({ counterIntakeRole: 'counter_staff' }, 'citizen')).toBe('counter_staff');
    expect(resolveIntakeRole({ counterIntakeRole: ' Supervisor ' }, 'citizen')).toBe('supervisor');
    expect(resolveIntakeRole({ counterIntakeRole: 'citizen' }, 'citizen')).toBeNull();
    expect(resolveIntakeRole({}, 'admin')).toBe('supervisor');
    expect(resolveIntakeRole(null, 'moderator')).toBeNull();
    expect(resolveIntakeOffice({ counterOfficeId: SOUTH }, 'citizen')).toBe(SOUTH);
    expect(resolveIntakeOffice({ counterOfficeId: 'Not A Slug' }, 'citizen')).toBe('');
    expect(resolveIntakeOffice({}, 'admin')).toBe('*');
  });

  it('gives counter staff submit and status only', () => {
    expect(canIntake(staff, 'submit')).toBe(true);
    expect(canIntake(staff, 'list')).toBe(false);
    expect(canIntake(staff, 'delete')).toBe(false);
    expect(canIntake(supervisor, 'delete')).toBe(true);
    expect(canIntake({ role: 'citizen' }, 'submit')).toBe(false);
    expect(canIntake(null, 'submit')).toBe(false);
  });
});

describe('identity numbers', () => {
  it('spots Aadhaar-like and PAN-like numbers, native digits included', () => {
    expect(looksLikeIdentityNumber('1234 5678 9012')).toBe(true);
    expect(looksLikeIdentityNumber('1234-5678-9012')).toBe(true);
    expect(looksLikeIdentityNumber('१२३४१२३४१२३४')).toBe(true);
    expect(looksLikeIdentityNumber('ABCDE1234F')).toBe(true);
    expect(looksLikeIdentityNumber('110001')).toBe(false);
    expect(looksLikeIdentityNumber('House 12, Demo Nagar')).toBe(false);
  });

  it('skips phone fields, where +91 numbers are long', () => {
    const form = getIntakeForm('income-certificate-application');
    expect(findIdentityNumberFields(form, { ...SAMPLE_VALUES, mobileNumber: '+919800012345', address: 'ID 1234 5678 9012' })).toEqual(['address']);
  });
});

describe('payload checks on the server', () => {
  it('accepts a record whose every field was verified by staff', () => {
    const payload = buildVerifiedPayload();
    const checked = validateIntakeRecord(payload);
    expect(checked).toMatchObject({ ok: true, fieldCount: 7, verifierCount: 1, auditEventCount: payload.audit.length });
    expect(payload.context).toMatchObject({ journeyId: 'income-certificate-delhi-south', counterId: 'verification', officeId: SOUTH, formScript: 'Latn' });
    expect(payload.disclaimer).toBe(DISCLAIMER);
  });

  it('accepts records in other scripts and with native digits', () => {
    const payload = buildVerifiedPayload({ formScript: 'Deva', values: { applicantName: 'आशा', pinCode: '११०००१' } });
    expect(validateIntakeRecord(payload).ok).toBe(true);
    expect(payload.values.pinCode).toBe('110001');
  });

  it('refuses unknown shapes, layouts and fields', () => {
    const base = buildVerifiedPayload();
    expect(validateIntakeRecord(null).code).toBe('invalid_record');
    expect(validateIntakeRecord({ ...base, extra: 1 }).code).toBe('invalid_record');
    expect(validateIntakeRecord({ ...base, schemaId: 'other-form' }).code).toBe('unknown_form');
    expect(validateIntakeRecord({ ...base, values: { ...base.values, aadhaarNumber: 'x' } }).errors).toContain('values');
    expect(validateIntakeRecord({ ...base, values: { ...base.values, address: 'a\u0000b' } }).errors).toContain('values.address');
    expect(validateIntakeRecord({ ...base, disclaimer: 'eligible' }).errors).toContain('disclaimer');
    expect(validateIntakeRecord({ ...base, context: { ...base.context, officeId: RTO } }).errors).toContain('context');
    expect(validateIntakeRecord({ ...base, verifiedBy: [] }).errors).toContain('verifiedBy');
    expect(validateIntakeRecord({ ...base, analytics: { ...base.analytics, perField: { applicantName: { band: 'high', script: 'Latn', corrected: 0, distance: 'none', text: 'x' } } } }).errors).toContain('analytics.perField');
  });

  it('error lists name fields, never values', () => {
    const base = buildVerifiedPayload();
    const res = validateIntakeRecord({ ...base, disclaimer: 'x', values: { ...base.values, address: 'a\u0000b' } });
    expect(holdsNoValues(res)).toBe(true);
  });

  it('refuses a tampered audit chain', () => {
    const payload = buildVerifiedPayload();
    const tampered = clone(payload);
    tampered.audit[2].staffId = 'stf-someone-else';
    expect(validateIntakeRecord(tampered).code).toBe('audit_invalid');
    const truncated = clone(payload);
    truncated.audit = truncated.audit.slice(1);
    expect(validateIntakeRecord(truncated).code).toBe('audit_invalid');
  });

  it('refuses an audit log carrying values, even with a valid chain', () => {
    const payload = clone(buildVerifiedPayload());
    payload.audit[1] = { ...payload.audit[1], note: 'Synthetic Asha Kumari' };
    payload.audit = rehashCoreAudit(payload.audit);
    expect(validateIntakeRecord(payload).code).toBe('audit_invalid');
  });

  it('refuses a record where a field has no verification, even with a valid chain', () => {
    const payload = clone(buildVerifiedPayload());
    const idx = payload.audit.findIndex((e) => e.type === 'verified' && e.field === 'pinCode');
    payload.audit.splice(idx, 1);
    payload.audit = rehashCoreAudit(payload.audit);
    const res = validateIntakeRecord(payload);
    expect(res).toMatchObject({ ok: false, code: 'not_verified', errors: ['pinCode'] });
  });

  it('refuses a field edited again after it was verified', () => {
    const payload = clone(buildVerifiedPayload());
    const completed = payload.audit.pop();
    const lastEdit = payload.audit.find((e) => e.type === 'edited' && e.field === 'address');
    payload.audit.push({ ...lastEdit }, completed);
    payload.audit = rehashCoreAudit(payload.audit);
    expect(validateIntakeRecord(payload)).toMatchObject({ code: 'not_verified', errors: ['address'] });
  });

  it('refuses identity numbers in free-text fields', () => {
    const payload = buildVerifiedPayload({ values: { address: 'Card 1234 5678 9012' } });
    expect(validateIntakeRecord(payload)).toMatchObject({ ok: false, code: 'identity_number_rejected', errors: ['address'] });
  });

  it('marks server refusals that a retry cannot fix as permanent', () => {
    for (const code of ['not_verified', 'audit_invalid', 'identity_number_rejected', 'idempotency_conflict', 'wrong_office']) {
      expect(PERMANENT_SUBMIT_CODES).toContain(code);
    }
    for (const code of ['network_error', 'rate_limited', 'storage_unavailable', 'unauthenticated']) {
      expect(PERMANENT_SUBMIT_CODES).not.toContain(code);
    }
  });
});

describe('server audit chain', () => {
  it('chains entries and does not depend on stored key order', () => {
    const a = chainIntakeAudit(null, { type: 'x', atMs: 1 });
    const b = chainIntakeAudit(a, { type: 'y', atMs: 2 });
    expect(b.prevHash).toBe(a.hash);
    const reordered = [a, Object.fromEntries(Object.entries(b).reverse())];
    expect(verifyIntakeAuditChain(reordered)).toEqual({ ok: true, brokenAt: null });
    expect(verifyIntakeAuditChain([a, { ...b, type: 'z' }])).toEqual({ ok: false, brokenAt: 1 });
    expect(canonicalJson({ b: 1, a: [1, { d: 2, c: undefined }] })).toBe('{"a":[1,{"d":2}],"b":1}');
  });
});

describe('workflow over a store', () => {
  it('stores a verified record once and answers a repeat with the same record', async () => {
    const { store, workflow } = setup();
    const record = buildVerifiedPayload();
    const intakeId = newTestIntakeId();
    const first = await workflow.submit(staff, { intakeId, record });
    expect(first).toMatchObject({ ok: true, duplicate: false, record: { intakeId, status: 'received', fieldCount: 7, submittedByYou: true } });
    expect(holdsNoValues(first)).toBe(true);
    const second = await workflow.submit(staff, { intakeId, record: clone(record) });
    expect(second).toMatchObject({ ok: true, duplicate: true });
    const stored = await store.getRecord(intakeId);
    expect(stored.values.applicantName).toBe(SAMPLE_VALUES.applicantName);
    expect(stored.payloadHash).toBe(payloadHash(record));
    expect(stored.retainUntilMs).toBe(FIXTURE_NOW + 90 * DAY);
    expect(stored.submittedByRef).toBe('stf-server-staff');
    expect(stored.disclaimer).toBe(DISCLAIMER);
    const types = (await store.listAudit()).map((e) => e.type);
    expect(types).toEqual(['intake_received', 'intake_duplicate']);
  });

  it('refuses the same id with a different payload', async () => {
    const { workflow } = setup();
    const intakeId = newTestIntakeId();
    await workflow.submit(staff, { intakeId, record: buildVerifiedPayload() });
    const res = await workflow.submit(staff, { intakeId, record: buildVerifiedPayload({ values: { purpose: 'Something else' } }) });
    expect(res).toEqual({ ok: false, code: 'idempotency_conflict' });
  });

  it('two identical submissions at the same time create one record', async () => {
    const { store, workflow } = setup();
    const intakeId = newTestIntakeId();
    const record = buildVerifiedPayload();
    const results = await Promise.all([workflow.submit(staff, { intakeId, record }), workflow.submit(staff, { intakeId, record: clone(record) })]);
    expect(results.map((r) => r.duplicate).sort()).toEqual([false, true]);
    expect((await store.listRecords()).length).toBe(1);
  });

  it('checks role, office and body, and audits denials without values', async () => {
    const { store, workflow } = setup();
    const record = buildVerifiedPayload();
    expect(await workflow.submit({ ref: 'x', role: 'citizen', officeId: SOUTH }, { intakeId: newTestIntakeId(), record })).toEqual({ ok: false, code: 'forbidden' });
    expect(await workflow.submit({ ...staff, officeId: '' }, { intakeId: newTestIntakeId(), record })).toEqual({ ok: false, code: 'office_required' });
    expect((await workflow.submit(staff, { intakeId: 'not-an-id', record })).code).toBe('invalid_record');
    expect((await workflow.submit(staff, { intakeId: newTestIntakeId(), record, extra: true })).code).toBe('invalid_record');
    expect(await workflow.submit(rtoStaff, { intakeId: newTestIntakeId(), record })).toEqual({ ok: false, code: 'wrong_office' });
    expect((await workflow.submit(headOffice, { intakeId: newTestIntakeId(), record })).ok).toBe(true);
    const audit = await store.listAudit();
    expect(audit.filter((e) => e.type === 'denied').map((e) => e.code)).toEqual(['forbidden', 'wrong_office']);
    expect(holdsNoValues(audit)).toBe(true);
  });

  it('shows status to the office only, and lists for supervisors only', async () => {
    const { workflow } = setup();
    const intakeId = newTestIntakeId();
    await workflow.submit(staff, { intakeId, record: buildVerifiedPayload() });
    expect((await workflow.getRecord(staff, intakeId)).record.status).toBe('received');
    expect(await workflow.getRecord(rtoStaff, intakeId)).toEqual({ ok: false, code: 'not_found' });
    expect(await workflow.getRecord(staff, 'bad')).toEqual({ ok: false, code: 'not_found' });
    expect((await workflow.listRecords(staff)).code).toBe('forbidden');
    const list = await workflow.listRecords(supervisor, { limit: '5' });
    expect(list.items.map((i) => i.intakeId)).toEqual([intakeId]);
    expect(holdsNoValues(list)).toBe(true);
    expect((await workflow.listRecords({ ...supervisor, officeId: RTO })).items).toEqual([]);
  });

  it('a supervisor deletes the values of a record and keeps a value-free tombstone', async () => {
    const { store, workflow } = setup();
    const intakeId = newTestIntakeId();
    await workflow.submit(staff, { intakeId, record: buildVerifiedPayload() });
    expect((await workflow.deleteRecord(staff, intakeId, { reason: 'entered_in_error' })).code).toBe('forbidden');
    expect((await workflow.deleteRecord(supervisor, intakeId, { reason: 'because' })).code).toBe('invalid_reason');
    expect((await workflow.deleteRecord({ ...supervisor, officeId: RTO }, intakeId, { reason: DELETE_REASONS[0] })).code).toBe('not_found');
    const res = await workflow.deleteRecord(supervisor, intakeId, { reason: 'duplicate_paper_form' });
    expect(res).toMatchObject({ ok: true, alreadyDeleted: false, record: { status: 'deleted', deletedReason: 'duplicate_paper_form' } });
    const stored = await store.getRecord(intakeId);
    expect(stored.values).toBeNull();
    expect(stored.analytics).toBeNull();
    expect(holdsNoValues(stored)).toBe(true);
    expect((await workflow.deleteRecord(supervisor, intakeId, { reason: 'duplicate_paper_form' })).alreadyDeleted).toBe(true);
    // A deleted id cannot be filled again with a different payload.
    expect((await workflow.submit(staff, { intakeId, record: buildVerifiedPayload({ values: { purpose: 'Other' } }) })).code).toBe('idempotency_conflict');
  });

  it('retention deletes values after the retention period, per office', async () => {
    const { store, workflow, tick } = setup({ retentionDays: 30 });
    const south = newTestIntakeId();
    const rto = newTestIntakeId();
    await workflow.submit(staff, { intakeId: south, record: buildVerifiedPayload() });
    await workflow.submit(rtoStaff, { intakeId: rto, record: buildVerifiedPayload({ formId: 'driving-licence-application' }) });
    expect(await workflow.runRetention(supervisor)).toEqual({ ok: true, purged: 0 });
    expect((await workflow.runRetention(staff)).code).toBe('forbidden');
    tick(30 * DAY);
    expect(await workflow.runRetention(supervisor)).toEqual({ ok: true, purged: 1 });
    expect((await store.getRecord(south)).values).toBeNull();
    expect((await store.getRecord(south)).deletedReason).toBe('retention');
    expect((await store.getRecord(rto)).values).not.toBeNull();
    expect(await workflow.runRetention(headOffice)).toEqual({ ok: true, purged: 1 });
    expect((await store.getRecord(rto)).values).toBeNull();
    const runs = (await store.listAudit()).filter((e) => e.type === 'retention_run');
    expect(runs.map((e) => e.count)).toEqual([1, 1]);
  });

  it('clamps the retention period to a sane range', () => {
    expect(setup({ retentionDays: 0 }).workflow.retentionDays).toBe(90);
    expect(setup({ retentionDays: 5000 }).workflow.retentionDays).toBe(90);
    expect(setup({ retentionDays: 7 }).workflow.retentionDays).toBe(7);
  });

  it('the audit log is a valid value-free chain, filtered by office', async () => {
    const { workflow } = setup();
    await workflow.submit(staff, { intakeId: newTestIntakeId(), record: buildVerifiedPayload() });
    await workflow.submit(rtoStaff, { intakeId: newTestIntakeId(), record: buildVerifiedPayload({ formId: 'driving-licence-application' }) });
    expect((await workflow.auditLog(staff)).code).toBe('forbidden');
    const all = await workflow.auditLog(headOffice);
    expect(all.chain.ok).toBe(true);
    expect(all.entries.length).toBe(3);
    expect(holdsNoValues(all)).toBe(true);
    const south = await workflow.auditLog(supervisor);
    expect(south.entries.every((e) => !e.officeId || e.officeId === SOUTH)).toBe(true);
    expect(south.entries.some((e) => e.officeId === RTO)).toBe(false);
  });

  it('whoami lists the layouts of the office', async () => {
    const { workflow } = setup();
    const me = await workflow.whoami(staff);
    expect(me).toMatchObject({ ok: true, storage: 'memory', retentionDays: 90, forms: ['income-certificate-application'] });
    expect(me.actor.permissions).toEqual(['submit', 'view_status']);
    expect(me.actor.ref).toBe('stf-server-staff');
    expect((await workflow.whoami({ ...staff, officeId: '' })).forms).toEqual([]);
  });

  it('writes nothing when a step fails half way', async () => {
    const store = createMemoryIntakeStore();
    await expect(store.runInTransaction(async (tx) => {
      tx.putRecord({ intakeId: 'hci-x', officeId: SOUTH });
      tx.appendAudit({ type: 'intake_received' });
      throw new Error('crash');
    })).rejects.toThrow('crash');
    expect(await store.getRecord('hci-x')).toBeNull();
    expect(await store.listAudit()).toEqual([]);
    // The store still works afterwards.
    await store.runInTransaction(async (tx) => tx.appendAudit({ type: 'ok' }));
    expect((await store.listAudit()).length).toBe(1);
  });

  it('needs a store', () => {
    expect(() => createHandwrittenIntakeWorkflow({})).toThrow(/store/);
    expect(STAFF_REF).toMatch(/^stf-/);
  });
});
