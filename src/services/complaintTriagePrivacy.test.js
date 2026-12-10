/**
 * Name, address and document redaction for the complaint triage workflow (#2752).
 * All examples are SYNTHETIC sentences written for these tests; they show the rules
 * work on these patterns and say nothing about coverage of real complaints.
 */
import { describe, expect, it } from 'vitest';
import {
  personalDataKeys,
  redactComplaintText,
  redactNote,
  residualPersonalData,
  toTriageText,
  withoutTokens,
} from './complaintTriagePrivacy.js';

const red = (text) => redactComplaintText(text);

describe('redactComplaintText: names', () => {
  it.each([
    ['My name is Ravi Kumar and the streetlight is broken', 'My name is [name] and the streetlight is broken'],
    ['Mr. Sharma said the drain overflows', '[name] said the drain overflows'],
    ['Complaint by Smt Lata Devi w/o Mohan Lal about garbage', 'Complaint by [name] w/o [name] about garbage'],
    ['Reported by son of Harish Chandra yesterday', 'Reported by son of [name] yesterday'],
  ])('redacts %s', (input, expected) => {
    const out = red(input);
    expect(out.text).toBe(expected);
    expect(out.counts.name).toBeGreaterThan(0);
  });

  it('redacts Hindi honorifics and "mera naam" but keeps the following postposition', () => {
    expect(red('श्री रमेश के घर के पास नाली बंद है').text).toBe('[name] के घर के पास नाली बंद है');
    expect(red('मेरा नाम सुनीता है और पानी नहीं आ रहा').text).toBe('मेरा नाम [name] है और पानी नहीं आ रहा');
  });

  it('documents the known over-redaction of a capitalised word after "I am" and of "Dr"', () => {
    expect(red('I am Writing about the road').text).toBe('I am [name] about the road');
    expect(red('Dr said the garbage is a health risk').text).toBe('[name] the garbage is a health risk');
  });
});

describe('redactComplaintText: addresses and documents', () => {
  it.each([
    ['The streetlight near house no 12/3 is broken', 'The streetlight near [address] is broken'],
    ['The drain at Flat 4B overflows', 'The drain at [address] overflows'],
    ['Garbage near #45 market lane not collected', 'Garbage near [address] market lane not collected'],
    ['Pothole at 14 Gandhi Road for two weeks', 'Pothole at [address] for two weeks'],
    ['Water logging (PIN 110 001) every monsoon', 'Water logging (PIN [address]) every monsoon'],
    ['मकान नंबर 45 के पास पानी नहीं आ रहा', '[address] के पास पानी नहीं आ रहा'],
  ])('redacts %s', (input, expected) => {
    const out = red(input);
    expect(out.text).toBe(expected);
    expect(out.counts.address).toBe(1);
  });

  it('redacts PAN, passport and vehicle numbers', () => {
    const out = red('PAN ABCDE1234F, passport J8369854, cars DL 3C AB 1234 and mh12ab1234');
    expect(out.text).toBe('PAN [id], passport [id], cars [id] and [id]');
    expect(out.counts.id_document).toBe(4);
  });

  it('keeps dates, ward codes and ordinary numbers', () => {
    expect(red('Water stopped on 12 Dec 2026 in ward N-01').text).toBe('Water stopped on 12 Dec 2026 in ward N-01');
    expect(red('ward N-02 drain blocked since 3 days').text).toBe('ward N-02 drain blocked since 3 days');
  });

  it('still applies the core rules for e-mail, phone numbers and links', () => {
    const out = red('Call 9876543210 or mail a.b@example.com, photo at https://example.org/x');
    expect(out.text).not.toMatch(/9876543210|example\.com|example\.org/);
    expect(out.counts).toMatchObject({ long_number: 1, email: 1, url: 1 });
  });

  it('leaves text without personal data unchanged and reports nothing', () => {
    const out = red('The drain near the school overflows every time it rains');
    expect(out).toEqual({ text: 'The drain near the school overflows every time it rains', counts: {}, redactedAny: false });
  });
});

describe('helpers', () => {
  it('maps name and address tokens to [id] for the core so their letters are not language text', () => {
    expect(toTriageText('[name] said [address] is flooded [email]')).toBe('[id] said [id] is flooded [email]');
  });

  it('removes tokens for length checks', () => {
    expect(withoutTokens('[name] [address] [number]')).toBe('');
    expect(withoutTokens('[name] drain blocked')).toBe('drain blocked');
  });

  it('finds personal data the redaction missed with the routing service PII guard', () => {
    expect(residualPersonalData('drain blocked near the market')).toEqual([]);
    expect(residualPersonalData('aadhaar 2345 6789 0123').length).toBeGreaterThan(0);
    expect(residualPersonalData(red('aadhaar 2345 6789 0123').text)).toEqual([]);
  });

  it('lists personal-data keys at any depth of a request body', () => {
    expect(personalDataKeys({ description: 'x', name: 'y', meta: { phone: 1, gps: { lat: 1 } } })).toEqual(['name', 'meta.phone', 'meta.gps', 'meta.gps.lat']);
    expect(personalDataKeys({ description: 'x', wardId: 'N-01', danger: false })).toEqual([]);
  });

  it('redacts notes and reports anything left', () => {
    expect(redactNote('Spoke to Mr Verma on 9876543210', 500)).toEqual({ text: 'Spoke to [name] on [number]', counts: { long_number: 1, name: 1 }, remaining: [] });
    expect(redactNote('x'.repeat(600), 500).text).toHaveLength(500);
  });
});
