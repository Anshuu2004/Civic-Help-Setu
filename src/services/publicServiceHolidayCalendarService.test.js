import { describe, it, expect, beforeEach } from 'vitest';
import { PublicServiceHolidayCalendarService } from './publicServiceHolidayCalendarService.js';

describe('PublicServiceHolidayCalendarService (#1534)', () => {
  let calendar;

  beforeEach(() => {
    calendar = new PublicServiceHolidayCalendarService();
  });

  it('determines office open/closed status based on official gazetted holidays', () => {
    calendar.registerHoliday({
      date: '2026-08-15',
      name: 'Independence Day',
      jurisdiction: 'NATIONAL',
      gazetteNotification: 'DoPT Central Govt Holiday Circular 2026'
    });

    const closedCheck = calendar.isOfficeOpen('2026-08-15');
    expect(closedCheck.isOpen).toBe(false);
    expect(closedCheck.reason).toContain('Independence Day');

    const openCheck = calendar.isOfficeOpen('2026-08-18'); // Tuesday
    expect(openCheck.isOpen).toBe(true);
  });
});
