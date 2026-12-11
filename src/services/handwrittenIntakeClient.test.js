import { describe, expect, it } from 'vitest';
import {
  HANDWRITTEN_INTAKE_API,
  createDemoIntakeClient,
  createHttpIntakeClient,
  createSyntheticDemoRecogniser,
  newIntakeId,
  runRecogniser,
  toQueueSender,
} from './handwrittenIntakeClient';
import { INTAKE_ID_RE } from './handwrittenIntakeWorkflow';
import { getIntakeForm } from '../data/handwrittenIntakeForms';
import { buildVerifiedPayload, clone, rehashCoreAudit } from '../../tests/helpers/handwrittenIntakeFixtures';

// Clients of the handwritten intake page (#2756). All data is synthetic.
function fakeFetch(reply) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return typeof reply === 'function' ? reply(url, init) : reply;
  };
  return { calls, impl };
}
const jsonResponse = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe('record ids', () => {
  it('are hci- plus a random UUID', () => {
    const ids = new Set(Array.from({ length: 50 }, newIntakeId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(INTAKE_ID_RE);
  });
});

describe('HTTP client', () => {
  it('sends the session token and JSON body to the intake API', async () => {
    const f = fakeFetch(jsonResponse(201, { ok: true, duplicate: false }));
    const client = createHttpIntakeClient({ getToken: async () => 'session-token', fetchImpl: f.impl });
    const res = await client.submit('hci-x', { a: 1 });
    expect(res).toMatchObject({ ok: true, duplicate: false, status: 201 });
    expect(f.calls[0].url).toBe(`${HANDWRITTEN_INTAKE_API}/records`);
    expect(f.calls[0].init).toMatchObject({ method: 'POST', credentials: 'same-origin' });
    expect(f.calls[0].init.headers).toMatchObject({ Authorization: 'Bearer session-token', 'Content-Type': 'application/json' });
    expect(JSON.parse(f.calls[0].init.body)).toEqual({ intakeId: 'hci-x', record: { a: 1 } });
    await client.deleteRecord('hci-a/b', 'entered_in_error');
    expect(f.calls[1].url).toBe(`${HANDWRITTEN_INTAKE_API}/records/hci-a%2Fb/delete`);
  });

  it('turns failures into codes the queue understands', async () => {
    const offline = createHttpIntakeClient({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
    expect(await offline.whoami()).toEqual({ ok: false, code: 'network_error', status: 0 });
    const conflict = createHttpIntakeClient({ fetchImpl: async () => jsonResponse(409, { code: 'idempotency_conflict' }) });
    expect(await conflict.submit('hci-x', {})).toMatchObject({ ok: false, status: 409, code: 'idempotency_conflict' });
    const limited = createHttpIntakeClient({ fetchImpl: async () => ({ ok: false, status: 429, json: async () => { throw new Error('no body'); } }) });
    expect((await limited.submit('hci-x', {})).code).toBe('rate_limited');
    const broken = createHttpIntakeClient({ fetchImpl: async () => ({ ok: false, status: 502, json: async () => { throw new Error('html'); } }) });
    expect((await broken.submit('hci-x', {})).code).toBe('request_failed');
  });

  it('works without a token when the session getter fails', async () => {
    const f = fakeFetch(jsonResponse(401, { code: 'authentication_required' }));
    const client = createHttpIntakeClient({ getToken: async () => { throw new Error('signed out'); }, fetchImpl: f.impl });
    expect((await client.whoami()).code).toBe('authentication_required');
    expect(f.calls[0].init.headers.Authorization).toBeUndefined();
  });
});

describe('queue sender', () => {
  it('marks refusals that a retry cannot fix as permanent', async () => {
    const reply = (result) => toQueueSender({ submit: async () => result });
    expect(await reply({ ok: true })({}, 'hci-x')).toEqual({ ok: true });
    expect(await reply({ ok: false, code: 'not_verified' })({}, 'hci-x')).toEqual({ ok: false, error: 'not_verified', permanent: true });
    expect(await reply({ ok: false, code: 'idempotency_conflict' })({}, 'hci-x')).toMatchObject({ permanent: true });
    for (const code of ['network_error', 'rate_limited', 'storage_unavailable', 'authentication_required', 'invalid_token']) {
      expect(await reply({ ok: false, code })({}, 'hci-x')).toEqual({ ok: false, error: code, permanent: false });
    }
    expect(await reply(null)({}, 'hci-x')).toEqual({ ok: false, error: 'unknown', permanent: false });
  });
});

describe('recogniser hook', () => {
  const form = getIntakeForm('driving-licence-application');

  it('falls back to manual entry when there is no recogniser or it fails', async () => {
    expect(await runRecogniser(null, { form })).toBeNull();
    expect(await runRecogniser({}, { form })).toBeNull();
    expect(await runRecogniser({ recognise: async () => { throw new Error('model missing'); } }, { form })).toBeNull();
    expect(await runRecogniser({ recognise: async () => ({ fields: 'nope' }) }, { form })).toBeNull();
    const out = { engine: { name: 'x', version: '1' }, fields: [] };
    expect(await runRecogniser({ recognise: async () => out }, { form })).toBe(out);
  });

  it('the demo stand-in is labelled synthetic and only fills fields of the layout', async () => {
    const demo = createSyntheticDemoRecogniser();
    const out = await runRecogniser(demo, { form });
    expect(out.engine.name).toBe('synthetic-demo-sample');
    const keys = out.fields.map((f) => f.key);
    expect(keys).toContain('vehicleClass');
    expect(keys).not.toContain('purpose');
    expect(keys.every((k) => form.fields.some((f) => f.key === k))).toBe(true);
  });
});

describe('demo client', () => {
  it('runs the real checks in the tab and can pretend to be offline', async () => {
    const client = createDemoIntakeClient();
    expect(client.mode).toBe('demo');
    expect((await client.whoami()).actor.role).toBe('counter_staff');
    const record = buildVerifiedPayload();
    const id = newIntakeId();
    client.setOffline(true);
    expect(await client.submit(id, record)).toMatchObject({ ok: false, code: 'network_error' });
    client.setOffline(false);
    expect((await client.submit(id, record)).ok).toBe(true);
    expect((await client.submit(id, record)).duplicate).toBe(true);
    const bad = clone(record);
    bad.audit.splice(bad.audit.findIndex((e) => e.type === 'verified'), 1);
    bad.audit = rehashCoreAudit(bad.audit);
    expect((await client.submit(newIntakeId(), bad)).code).toBe('not_verified');
    expect((await client.records()).code).toBe('forbidden');
    expect(client.setRole('root')).toBe('counter_staff');
    client.setRole('supervisor');
    expect((await client.records()).items).toHaveLength(1);
    expect((await client.config()).recogniser).toBe('none');
  });
});
