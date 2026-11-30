import { describe, it, expect, beforeEach } from 'vitest';
import {
  ScreenReaderAnnouncerService,
  ANNOUNCEMENT_PRIORITY
} from './screenReaderAnnouncerService';

describe('ScreenReaderAnnouncerService', () => {
  let service;

  beforeEach(() => {
    service = new ScreenReaderAnnouncerService();
  });

  it('queues polite announcements for non-blocking state updates', () => {
    const res = service.announce('Filtering services by state: Maharashtra', ANNOUNCEMENT_PRIORITY.POLITE);
    expect(res.announced).toBe(true);
    expect(res.entry.priority).toBe('polite');
    expect(service.getActivePoliteMessage()).toBe('Filtering services by state: Maharashtra');
  });

  it('emits assertive live announcement for critical form validation errors', () => {
    const res = service.announceFormState('VALIDATION_ERRORS', { errorCount: 3 });
    expect(res.announced).toBe(true);
    expect(res.entry.priority).toBe('assertive');
    expect(res.entry.message).toContain('Form submission contains 3 errors');
    expect(service.getActiveAssertiveMessage()).toContain('3 errors');
  });

  it('handles standard autosave and submission success patterns', () => {
    const auto = service.announceFormState('AUTOSAVE_SUCCESS');
    expect(auto.announced).toBe(true);
    expect(auto.entry.message).toContain('Draft auto-saved successfully');

    const sub = service.announceFormState('SUBMISSION_CONFIRMED', { refNo: 'ACK-9922' });
    expect(sub.announced).toBe(true);
    expect(sub.entry.message).toContain('ACK-9922');
  });
});
