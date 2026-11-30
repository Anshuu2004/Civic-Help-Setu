import { describe, it, expect } from 'vitest';
import {
  BASICS,
  LIMITS,
  SETTINGS,
  SOURCE,
  buildRequest,
  findHealthDetails,
} from './accommodationGuideService.js';

const input = { setting: 'governmentJob', barrier: 'The door is too heavy.', change: 'An automatic door.' };

describe('accommodationGuideService', () => {
  it('cites a section for every statement', () => {
    const statements = [...BASICS, ...Object.values(SETTINGS).flatMap((s) => s.escalation)];
    expect(statements.every((item) => /^\d+\(/.test(item.section))).toBe(true);
    expect(SOURCE.url).toMatch(/^https:\/\//);
  });

  it('offers the grievance officer route only for government employment', () => {
    const text = (key) => SETTINGS[key].escalation.map((item) => item.text).join(' ');
    expect(text('governmentJob')).toContain('Grievance Redressal Officer');
    expect(text('governmentService')).not.toContain('Grievance Redressal Officer');
    expect(text('other')).not.toContain('Grievance Redressal Officer');
  });

  it('builds a letter that asks for no health details', () => {
    const result = buildRequest(input);
    expect(result.ok).toBe(true);
    expect(result.letter).toContain('An automatic door.');
    expect(result.letter).not.toMatch(/diagnosis|medical/i);
    expect(result.warnings).toEqual([]);
  });

  it('ignores extra fields', () => {
    expect(buildRequest({ ...input, diagnosis: 'private' }).letter).not.toContain('private');
  });

  it('points out health words without blocking the request', () => {
    const result = buildRequest({ ...input, barrier: 'My diagnosis and medication make stairs hard.' });
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual(['diagnosis', 'medication']);
    expect(findHealthDetails('')).toEqual([]);
  });

  it('rejects missing and oversized answers', () => {
    expect(buildRequest(undefined).ok).toBe(false);
    expect(buildRequest({ ...input, setting: 'nowhere' }).ok).toBe(false);
    expect(buildRequest({ ...input, barrier: '   ' }).error).toContain('getting in your way');
    expect(buildRequest({ ...input, change: 42 }).error).toContain('change');
    expect(buildRequest({ ...input, change: 'a'.repeat(LIMITS.change + 1) }).ok).toBe(false);
    expect(buildRequest({ ...input, change: 'a'.repeat(LIMITS.change) }).ok).toBe(true);
  });
});
