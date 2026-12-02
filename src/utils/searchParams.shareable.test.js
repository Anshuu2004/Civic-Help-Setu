import { describe, it, expect } from 'vitest';
import {
  buildShareableDirectoryUrl,
  buildShareableFilterParams,
  decodeShareableDirectoryFilters,
  isSensitiveShareText
} from './searchParams.js';

const known = {
  categories: ['All', 'Certificates', 'Identity'],
  departments: ['Revenue', 'Transport']
};

describe('shareable directory filter URL (#1944)', () => {
  it('encodes and decodes supported non-sensitive filter and sort choices', () => {
    const url = buildShareableDirectoryUrl(
      '/services',
      {
        searchQuery: 'birth certificate',
        category: 'Certificates',
        department: 'Revenue',
        mode: 'Online',
        difficulty: 'Easy',
        fee: 'Free',
        speed: 'Fast',
        sortBy: 'speed-asc',
        state: 'Tamil Nadu',
        district: 'Chennai'
      },
      known
    );

    expect(url).toContain('/services?');
    expect(url).toContain('q=birth+certificate');
    expect(url).toContain('cat=Certificates');
    expect(url).toContain('mode=Online');
    expect(url).toContain('sort=speed-asc');

    const decoded = decodeShareableDirectoryFilters(url.split('?')[1], known);
    expect(decoded.searchQuery).toBe('birth certificate');
    expect(decoded.category).toBe('Certificates');
    expect(decoded.department).toBe('Revenue');
    expect(decoded.mode).toBe('Online');
    expect(decoded.difficulty).toBe('Easy');
    expect(decoded.fee).toBe('Free');
    expect(decoded.speed).toBe('Fast');
    expect(decoded.sortBy).toBe('speed-asc');
    expect(decoded.state).toBe('Tamil Nadu');
    expect(decoded.district).toBe('Chennai');
  });

  it('ignores unknown or invalid parameters safely', () => {
    const decoded = decodeShareableDirectoryFilters(
      'cat=UnknownCat&mode=Teleport&sort=hacked&unknownParam=123&token=secret_jwt',
      known
    );

    expect(decoded.category).toBe('All');
    expect(decoded.mode).toBe('All');
    expect(decoded.sortBy).toBe('relevance');
    expect(decoded).not.toHaveProperty('unknownParam');
    expect(decoded).not.toHaveProperty('token');
  });

  it('excludes personal data, free-text case details, and auth tokens from shareable URLs', () => {
    expect(isSensitiveShareText('1234 5678 9012')).toBe(true);
    expect(isSensitiveShareText('ABCDE1234F')).toBe(true);
    expect(isSensitiveShareText('user@example.com')).toBe(true);
    expect(isSensitiveShareText('Bearer eyJhbGciOiJIUzI1NiJ9')).toBe(true);

    const params = buildShareableFilterParams(
      {
        searchQuery: 'my aadhaar 1234 5678 9012',
        eligibility: 'widow pension case #4455',
        category: 'Certificates',
        token: 'secret-auth-token',
        email: 'citizen@example.com',
        state: 'user@example.com'
      },
      known
    );

    const serialized = params.toString();
    expect(serialized).toContain('cat=Certificates');
    expect(serialized).not.toContain('1234');
    expect(serialized).not.toContain('elig');
    expect(serialized).not.toContain('widow');
    expect(serialized).not.toContain('token');
    expect(serialized).not.toContain('email');
    expect(serialized).not.toContain('state=');
  });
});

