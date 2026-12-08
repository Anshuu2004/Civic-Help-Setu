import { describe, it, expect, beforeEach } from 'vitest';
import { FormValidationSummaryService } from './formValidationSummaryService';

describe('FormValidationSummaryService', () => {
  let service;

  beforeEach(() => {
    service = new FormValidationSummaryService();
  });

  const sampleErrors = [
    { fieldId: 'input-pincode', fieldLabel: 'Postal Pincode', message: 'Must be exactly 6 digits.' },
    { fieldId: 'input-full-name', fieldLabel: 'Applicant Full Name', message: 'Name cannot be blank.' },
    { fieldId: 'select-tehsil', fieldLabel: 'Tehsil', message: 'Tehsil selection is required.' }
  ];

  const domOrder = ['input-full-name', 'input-pincode', 'select-tehsil'];

  it('compiles and reorders errors matching DOM sequence with anchor links', () => {
    const summary = service.compileValidationSummary(sampleErrors, domOrder);
    expect(summary.isValid).toBe(false);
    expect(summary.errorCount).toBe(3);
    expect(summary.firstErrorFieldId).toBe('input-full-name');
    expect(summary.summaryList[0].fieldId).toBe('input-full-name');
    expect(summary.summaryList[0].targetHref).toBe('#input-full-name');
    expect(summary.announcementText).toContain('There are 3 errors on this page');
  });

  it('returns valid state when no errors exist', () => {
    const valid = service.compileValidationSummary([]);
    expect(valid.isValid).toBe(true);
    expect(valid.errorCount).toBe(0);
    expect(valid.summaryList.length).toBe(0);
  });

  it('resolves focus target instructions for keyboard accessibility', () => {
    const target = service.resolveFocusTarget('input-pincode');
    expect(target.targetId).toBe('input-pincode');
    expect(target.focusAction).toBe('FOCUS_AND_SCROLL_INTO_VIEW');
    expect(target.ariaDescribedBy).toBe('input-pincode-error');
  });
});
