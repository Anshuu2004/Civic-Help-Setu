import { describe, it, expect, beforeEach } from 'vitest';
import {
  SavedServiceFollowUpService,
  REMINDER_FREQUENCY,
  TASK_STATUS
} from './savedServiceFollowUpService';

describe('SavedServiceFollowUpService', () => {
  let service;

  beforeEach(() => {
    service = new SavedServiceFollowUpService();
  });

  it('creates task reminders successfully for a registered user', () => {
    const res = service.createTaskReminder('user_123', {
      serviceCode: 'IN-EPFO-CLAIM',
      taskTitle: 'Upload signed Annexure K for pension transfer',
      targetDueDate: '2026-12-10T12:00:00.000Z',
      reminderFrequency: REMINDER_FREQUENCY.TWO_DAYS_BEFORE
    });

    expect(res.success).toBe(true);
    expect(res.task.id).toBeDefined();
    expect(res.task.status).toBe(TASK_STATUS.PENDING);
    expect(res.task.serviceCode).toBe('IN-EPFO-CLAIM');
  });

  it('rejects task creation without required attributes or valid date', () => {
    const invalid = service.createTaskReminder('user_123', {
      serviceCode: 'IN-EPFO-CLAIM',
      taskTitle: '',
      targetDueDate: 'invalid-date'
    });

    expect(invalid.success).toBe(false);
  });

  it('triggers alert when task is due within 48 hours for TWO_DAYS_BEFORE frequency', () => {
    service.createTaskReminder('user_123', {
      serviceCode: 'IN-PAN-CORR',
      taskTitle: 'Submit biometric verification token',
      targetDueDate: '2026-12-03T10:00:00.000Z',
      reminderFrequency: REMINDER_FREQUENCY.TWO_DAYS_BEFORE
    });

    // Reference time: 24 hours before due date
    const refDate = new Date('2026-12-02T10:00:00.000Z');
    const alerts = service.checkDueReminders(refDate);

    expect(alerts.length).toBe(1);
    expect(alerts[0].alertReason).toBe('DUE_WITHIN_48_HOURS');
    expect(alerts[0].hoursRemaining).toBe(24);
  });

  it('marks task as OVERDUE if reference time has passed the target due date', () => {
    const res = service.createTaskReminder('user_456', {
      serviceCode: 'IN-RATION-KYC',
      taskTitle: 'Complete FPS eKYC check',
      targetDueDate: '2026-11-20T10:00:00.000Z',
      reminderFrequency: REMINDER_FREQUENCY.DAILY
    });

    const refDate = new Date('2026-11-25T10:00:00.000Z');
    const alerts = service.checkDueReminders(refDate);

    expect(alerts.length).toBe(1);
    expect(alerts[0].alertReason).toBe('TASK_OVERDUE');

    const updatedTask = service.tasks.get(res.task.id);
    expect(updatedTask.status).toBe(TASK_STATUS.OVERDUE);
  });

  it('prevents user from modifying another user’s task', () => {
    const res = service.createTaskReminder('user_owner', {
      serviceCode: 'IN-VOTER-EPIC',
      taskTitle: 'Download digital EPIC copy',
      targetDueDate: '2026-12-15T10:00:00.000Z'
    });

    const attempt = service.markTaskStatus(res.task.id, 'user_intruder', TASK_STATUS.COMPLETED);
    expect(attempt.success).toBe(false);
    expect(attempt.code).toBe('FORBIDDEN');
  });
});
