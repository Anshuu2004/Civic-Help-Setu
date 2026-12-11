import { describe, it, expect } from 'vitest';
import { checkField, checkForm, findForm, latestVerified, loadForms, validateForm } from './civicFormPracticeService.js';

const forms = loadForms();
const form = findForm('residence-certificate-practice', forms);
const good = {
  name: 'Lakshmi Devi Rao',
  dob: '1985-07-14',
  house: '12 Kumbar Lane, Near the Old Well',
  town: 'Greenfield',
  pin: '999001',
  category: 'General',
  moved: '2021-04-01',
  proof: 'rent',
};

describe('published practice forms', () => {
  it('include the residence certificate form with unique slugs and issues', () => {
    expect(form).not.toBeNull();
    expect(new Set(forms.map((f) => f.slug)).size).toBe(forms.length);
  });
  for (const f of forms) {
    it(`${f.slug} passes validation and shows a verified date`, () => {
      expect(validateForm(f)).toEqual([]);
      expect(latestVerified(f)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  }
});

describe('validateForm', () => {
  it('rejects a form with something that looks like a real phone or ID number, or a bad source', () => {
    const f = structuredClone(form);
    f.persona[0].value = 'Call 9876543210';
    f.sources = [{ label: 'Blog', url: 'https://example.com/', checkedOn: '2026-12-10' }];
    const text = validateForm(f).join(' | ');
    expect(text).toContain('long digit run');
    expect(text).toContain('gov.in or nic.in');
  });

  it('rejects a field that cannot be checked, a missing field type and a missing mistake note', () => {
    const f = structuredClone(form);
    delete f.fields[0].expectFact;
    delete f.fields[1].mistake;
    f.fields = f.fields.filter((x) => x.type !== 'attachment');
    const text = validateForm(f).join(' | ');
    expect(text).toContain('expectFact');
    expect(text).toContain('needs mistake');
    expect(text).toContain('at least one attachment field');
  });
});

describe('checking answers', () => {
  it('accepts every correct answer, ignoring extra spaces, capitals and punctuation in text', () => {
    expect(checkForm(form, good).ok).toBe(true);
    expect(checkField(form, form.fields[0], '  lakshmi   DEVI rao ')).toBeNull();
    expect(checkField(form, form.fields[2], '12 Kumbar Lane Near the Old Well')).toBeNull();
  });

  it('explains an empty field with its hint', () => {
    expect(checkField(form, form.fields[0], '')).toContain('is empty');
    expect(checkForm(form, {}).filled).toBe(0);
  });

  it('catches a misspelt name, a swapped date, a bad date and a wrong PIN, each with the mistake note', () => {
    expect(checkField(form, form.fields[0], 'Lakshmi Rao')).toContain('exactly');
    expect(checkField(form, form.fields[1], '1985-14-07')).toContain('real calendar date');
    expect(checkField(form, form.fields[1], '1985-07-04')).toContain('does not match');
    expect(checkField(form, form.fields[4], '99901')).toContain('PIN');
  });

  it('explains a wrong category and a wrong attachment by name', () => {
    expect(checkField(form, form.fields[5], 'Other category (not on the card)')).toContain('Wrongly claiming a category');
    const msg = checkField(form, form.fields[7], 'photo');
    expect(msg).toContain('You attached "Photo of the applicant (invented)"');
    expect(msg).toContain('Rent agreement');
  });

  it('returns one error per wrong field and ok only when none are left', () => {
    const r = checkForm(form, { ...good, town: 'Elsewhere', pin: '' });
    expect(Object.keys(r.errors).sort()).toEqual(['pin', 'town']);
    expect(r.ok).toBe(false);
    expect(r.filled).toBe(7);
  });
});
