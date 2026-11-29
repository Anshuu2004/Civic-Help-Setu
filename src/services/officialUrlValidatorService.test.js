import { describe, it, expect } from 'vitest';
import {
  validateOfficialServiceUrl,
  runBatchOfficialUrlValidation,
  registerAllowedOfficialDomain,
  getUrlValidationAuditLog,
  hasForbiddenPII,
} from './officialUrlValidatorService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('officialUrlValidatorService', () => {
  it('validates official gov URLs and rejects unsafe schemes, private hosts, and shorteners', () => {
    const valid = validateOfficialServiceUrl('https://pmkisan.gov.in/');
    expect(valid.valid).toBe(true);
    expect(valid.status).toBe('valid_official');

    const jsUrl = validateOfficialServiceUrl('javascript:alert(1)');
    expect(jsUrl.valid).toBe(false);
    expect(jsUrl.status).toBe('invalid');

    const ssrfUrl = validateOfficialServiceUrl('http://127.0.0.1:8080/admin');
    expect(ssrfUrl.valid).toBe(false);
    expect(ssrfUrl.issues.some((i) => i.code === 'private_or_loopback_host')).toBe(true);

    const shortUrl = validateOfficialServiceUrl('https://bit.ly/civic');
    expect(shortUrl.valid).toBe(false);
    expect(shortUrl.issues.some((i) => i.code === 'url_shortener_forbidden')).toBe(true);

    const nonGov = validateOfficialServiceUrl('https://crstn.org/');
    expect(nonGov.valid).toBe(true);
    expect(nonGov.status).toBe('needs_review');
  });

  it('supports batch validation, admin allowlisting, and PII rejection', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const citizenAllow = registerAllowedOfficialDomain({
      actorId: 'citizen-1',
      role: 'citizen',
      domain: 'crstn.org',
      storage,
    });
    expect(citizenAllow.ok).toBe(false);
    expect(citizenAllow.code).toBe(403);

    const adminAllow = registerAllowedOfficialDomain({
      actorId: 'admin-1',
      role: 'admin',
      domain: 'crstn.org',
      storage,
    });
    expect(adminAllow.ok).toBe(true);

    const batch = runBatchOfficialUrlValidation({
      records: [
        { id: 's1', name: 'Birth Cert', officialUrl: 'https://crstn.org/' },
        { id: 's2', name: 'Bad Link', officialUrl: 'javascript:void(0)' },
      ],
      storage,
    });
    expect(batch.validOfficialCount).toBe(1);
    expect(batch.invalidCount).toBe(1);

    const audit = getUrlValidationAuditLog({ actorId: 'admin-1', role: 'admin', storage });
    expect(audit.ok).toBe(true);
    expect(audit.entries).toHaveLength(1);
  });
});
