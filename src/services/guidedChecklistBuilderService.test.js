import { describe, it, expect, beforeEach } from 'vitest';
import { GuidedChecklistBuilderService } from './guidedChecklistBuilderService.js';

describe('GuidedChecklistBuilderService (#1531)', () => {
  let builder;

  beforeEach(() => {
    builder = new GuidedChecklistBuilderService();
  });

  it('generates customized document checklists tailored to applicant circumstances', () => {
    const checklist = builder.buildChecklist('pension-application', {
      isMinor: false,
      isEmployed: true,
      isOwnerOfProperty: true
    });

    expect(checklist.checklistId).toMatch(/^CHK-BLD-[A-F0-9]{12}$/);
    expect(checklist.totalItems).toBe(3); // Identity, Employer, Property
    expect(checklist.items.some(i => i.itemId === 'minor-guardian-consent')).toBe(false);
    expect(checklist.items.some(i => i.itemId === 'property-mutation-deed')).toBe(true);
  });

  it('includes minor guardianship requirements when applicant is under 18', () => {
    const minorChecklist = builder.buildChecklist('passport-application', { isMinor: true });
    expect(minorChecklist.items.some(i => i.itemId === 'minor-guardian-consent')).toBe(true);
  });
});
