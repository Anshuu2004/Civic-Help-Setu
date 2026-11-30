import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  PACKAGE_SCHEMA,
  buildPackage,
  createExpiringLink,
  verifyPackage,
} from './portabilityPackageService.js';
import { setCurrentActor } from './accessControl';

const store = new Map();
const storage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, String(value)),
};

describe('portabilityPackageService', () => {
  beforeEach(() => {
    store.clear();
    setCurrentActor({ id: 'alice' });
    storage.setItem(
      'civicbridge_saved_rich',
      JSON.stringify([
        { serviceId: 'income-certificate', ownerUserId: 'alice', apiKey: 'sk-private' },
        { serviceId: 'ration-card', ownerUserId: 'bob' },
        { serviceId: 'pan-card' },
      ])
    );
  });
  afterEach(() => setCurrentActor(null));

  it('exports only the account owner records, without secrets, matching the manifest', async () => {
    const pkg = await buildPackage('alice', ['saved_services'], { storage });
    const text = JSON.stringify(pkg);
    expect(pkg.manifest.sections).toMatchObject([{ name: 'savedServices', records: 1 }]);
    expect(text).not.toContain('sk-private');
    expect(text).not.toContain('ration-card');
    expect(text).not.toContain('pan-card');
    expect(Object.keys(pkg)).toEqual(PACKAGE_SCHEMA.required);
    expect(await verifyPackage(pkg)).toEqual([]);
  });

  it('handles an account with no records', async () => {
    store.clear();
    const pkg = await buildPackage('alice', ['saved_services', 'checklist_progress'], { storage });
    expect(pkg.manifest.sections.map((section) => section.records)).toEqual([0, 0]);
    expect(await verifyPackage(pkg)).toEqual([]);
  });

  it('refuses another account, no account, no category and unlisted categories', async () => {
    await expect(buildPackage('bob', ['saved_services'], { storage })).rejects.toThrow('account owner');
    await expect(buildPackage('', ['saved_services'], { storage })).rejects.toThrow();
    await expect(buildPackage('alice', [], { storage })).rejects.toThrow('at least one');
    await expect(buildPackage('alice', ['profile'], { storage })).rejects.toThrow('unsupported');
    await expect(buildPackage('alice', ['vault'], { storage })).rejects.toThrow('unsupported');
  });

  it('detects edits, extra sections, secrets and bad versions', async () => {
    const pkg = await buildPackage('alice', ['saved_services'], { storage });
    const copy = () => structuredClone(pkg);
    const edited = copy();
    edited.data.savedServices[0].name = 'changed';
    expect((await verifyPackage(edited))[0]).toContain('does not match');
    const extra = copy();
    extra.data.vault = [];
    expect(await verifyPackage(extra)).toHaveLength(2);
    const secret = copy();
    secret.data.savedServices[0].password = 'x';
    expect((await verifyPackage(secret)).join()).toContain('secret');
    const version = copy();
    version.manifest.schemaVersion = '9';
    expect(await verifyPackage(version)).toContain('Unsupported schema version.');
    expect(await verifyPackage(null)).toHaveLength(1);
  });

  it('revokes the download link when it expires, and only once', () => {
    vi.useFakeTimers();
    const urlApi = { createObjectURL: vi.fn(() => 'blob:one'), revokeObjectURL: vi.fn() };
    const onExpire = vi.fn();
    const link = createExpiringLink('{}', { minutes: 5, urlApi, onExpire });
    vi.advanceTimersByTime(5 * 60000 - 1);
    expect(link.isActive()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(link.isActive()).toBe(false);
    link.revoke();
    expect(urlApi.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(onExpire).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
