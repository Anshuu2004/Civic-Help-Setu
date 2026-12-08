import { describe, it, expect } from 'vitest';
import { DEADLINE_RULES, calculateDeadline, parseHolidays } from './applicationDeadlineRulesService.js';

describe('applicationDeadlineRulesService', () => {
  it('requires a source and citation on every rule', () => {
    for (const rule of DEADLINE_RULES) {
      expect(rule.source.url).toMatch(/^https:/);
      expect(rule.citation).toBeTruthy();
    }
  });

  it('counts calendar days without the start day, across month, year and leap boundaries', () => {
    expect(calculateDeadline('rti-reply', { startDate: '2026-01-01' }).dueDate).toBe('2026-01-31');
    expect(calculateDeadline('rti-reply', { startDate: '2026-12-15' }).dueDate).toBe('2027-01-14');
    expect(calculateDeadline('rti-reply', { startDate: '2028-02-01' }).dueDate).toBe('2028-03-02');
    expect(calculateDeadline('rti-second-appeal', { startDate: '2026-01-01' }).dueDate).toBe('2026-04-01');
  });

  it('warns and offers the next open day without moving the date', () => {
    // 30 days after 2026-01-02 is Sunday 2026-02-01; Monday is entered as a holiday.
    const result = calculateDeadline('rti-reply', { startDate: '2026-01-02', holidays: ['2026-02-02'] });
    expect(result.dueDate).toBe('2026-02-01');
    expect(result.nextOpenDay).toBe('2026-02-03');
    expect(result.ambiguous).toBe(true);
    expect(result.warnings[0]).toContain('Sunday');
  });

  it('shows grace days as an assumption and flags rules not checked recently', () => {
    const result = calculateDeadline('rti-reply', { startDate: '2026-01-01', graceDays: 5, today: '2028-01-01' });
    expect(result.dueDate).toBe('2026-02-05');
    expect(result.assumptions.join(' ')).toContain('5 extra grace');
    expect(result.warnings.join(' ')).toContain('not been checked');
    expect(calculateDeadline('rti-reply', { startDate: '2026-01-01', today: '2026-12-01' }).ambiguous).toBe(false);
  });

  it('rejects bad input', () => {
    expect(calculateDeadline('nope', { startDate: '2026-01-01' }).ok).toBe(false);
    expect(calculateDeadline('rti-reply', { startDate: '2026-02-30' }).ok).toBe(false);
    expect(calculateDeadline('rti-reply', {}).ok).toBe(false);
    for (const graceDays of [-1, 1.5, 366, 'x']) {
      expect(calculateDeadline('rti-reply', { startDate: '2026-01-01', graceDays }).ok).toBe(false);
    }
    expect(parseHolidays('2026-01-26, bad 2026-13-01')).toEqual({
      holidays: ['2026-01-26'],
      invalid: ['bad', '2026-13-01'],
    });
  });
});
