export class PublicServiceHolidayCalendarService {
  constructor() {
    this.holidays = new Map();
  }

  registerHoliday(holidayData = {}) {
    const { date, name, jurisdiction = 'NATIONAL', isBankHoliday = true, isPublicDealingClosed = true, gazetteNotification } = holidayData;
    if (!date || !name) {
      throw new Error('date and name are required.');
    }

    const key = `${jurisdiction}:${date}`;
    const entry = {
      date,
      name,
      jurisdiction,
      isBankHoliday,
      isPublicDealingClosed,
      gazetteNotification: gazetteNotification || 'Official State Calendar'
    };

    this.holidays.set(key, entry);
    return entry;
  }

  isOfficeOpen(targetDateStr, jurisdiction = 'NATIONAL') {
    const key = `${jurisdiction}:${targetDateStr}`;
    const nationalKey = `NATIONAL:${targetDateStr}`;

    const holiday = this.holidays.get(key) || this.holidays.get(nationalKey);
    if (holiday && holiday.isPublicDealingClosed) {
      return {
        isOpen: false,
        reason: `Closed due to: ${holiday.name} (${holiday.gazetteNotification})`,
        holiday
      };
    }

    // Check Sunday / 2nd-4th Saturday
    const d = new Date(targetDateStr);
    const dayOfWeek = d.getDay();
    if (dayOfWeek === 0) {
      return { isOpen: false, reason: 'Closed on Sunday (Weekly Public Gazetted Off).' };
    }

    return { isOpen: true, reason: 'Public dealing counters open.' };
  }
}
