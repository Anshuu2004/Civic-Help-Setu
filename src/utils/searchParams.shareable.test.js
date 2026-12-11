import { describe, it, expect } from 'vitest';
import {
  buildShareableDirectoryUrl,
  buildShareableFilterParams,
  decodeShareableDirectoryFilters,
  isSensitiveShareText,
  listOmittedShareFilters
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


describe('personal-details screening for directory links (#1964)', () => {
  it.each([
    'Aadhaar update',
    'aadhaar card enrollment',
    'PAN card',
    'PAN Card Application Form (49A/49AA)',
    'password reset',
    'OTP not received',
    'case status',
    'application number',
    'auth letter',
    'birth certificate 2024',
    'pincode 110001',
  ])('keeps the ordinary search "%s" shareable', (text) => {
    expect(isSensitiveShareText(text)).toBe(false);
    expect(buildShareableFilterParams({ searchQuery: text }, known).get('q')).toBe(text);
  });

  it.each([
    ['an Aadhaar-like number', 'aadhaar 1234 5678 9012'],
    ['a dashed Aadhaar-like number', '1234-5678-9012'],
    ['a PAN', 'abcde1234f'],
    ['an email address', 'help me citizen@example.com'],
    ['a mobile number', '+91 9876543210'],
    ['a mobile number written 5 + 5', '98765 43210'],
    ['a long account-like number', 'ration 123456789'],
    ['the first 8 digits of a spaced Aadhaar number', 'aadhaar 1234 5678'],
    ['an OTP with its value', 'otp 482913'],
    ['a token with its value', 'token=ab12cd34'],
    ['a bearer token', 'Bearer abcdefghijkl'],
    ['a JWT', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig'],
    ['a case number', 'widow pension case #4455'],
    ['an application number', 'application no. 2024/17'],
    ['a complaint reference', 'complaint id CMP77'],
  ])('treats %s as personal details', (_name, text) => {
    expect(isSensitiveShareText(text)).toBe(true);
    expect(buildShareableFilterParams({ searchQuery: text }, known).has('q')).toBe(false);
  });

  it('lists the choices a shared link leaves out', () => {
    expect(listOmittedShareFilters({ searchQuery: 'birth certificate' })).toEqual([]);
    expect(listOmittedShareFilters({ searchQuery: 'case no 4455' })).toEqual(['search']);
    expect(listOmittedShareFilters({ searchQuery: 'pension', eligibility: 'widow' })).toEqual(['eligibility']);
    expect(listOmittedShareFilters({ eligibility: '   ' })).toEqual([]);
    expect(listOmittedShareFilters()).toEqual([]);
  });
});
