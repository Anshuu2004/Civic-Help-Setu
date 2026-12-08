/**
 * Saved Service Task Follow-Up Reminder Service
 * Issue #1550: Create follow-up reminders for saved service tasks
 *
 * Provides citizens with configurable task reminders, deadline alerts,
 * and escalation schedules without storing confidential credentials or sensitive IDs.
 */

export const REMINDER_FREQUENCY = {
  DAILY: 'DAILY',
  TWO_DAYS_BEFORE: 'TWO_DAYS_BEFORE',
  ONE_WEEK_BEFORE: 'ONE_WEEK_BEFORE',
  CUSTOM_DATE: 'CUSTOM_DATE'
};

export const TASK_STATUS = {
  PENDING: 'PENDING',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  OVERDUE: 'OVERDUE'
};

export class SavedServiceFollowUpService {
  constructor() {
    this.tasks = new Map(); // taskId -> TaskRecord
  }

  /**
   * Creates a saved service task with a follow-up reminder schedule
   */
  createTaskReminder(userId, payload) {
    if (!userId || typeof userId !== 'string') {
      return { success: false, code: 'UNAUTHORIZED', message: 'User identification required.' };
    }

    if (!payload.serviceCode || !payload.taskTitle) {
      return {
        success: false,
        code: 'INVALID_INPUT',
        message: 'Service code and task title are required.'
      };
    }

    const dueDate = new Date(payload.targetDueDate);
    if (isNaN(dueDate.getTime())) {
      return {
        success: false,
        code: 'INVALID_DATE',
        message: 'Target due date is invalid.'
      };
    }

    const taskId = `task_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const taskRecord = {
      id: taskId,
      userId,
      serviceCode: String(payload.serviceCode).trim().toUpperCase(),
      serviceName: payload.serviceName || 'Civic Service Task',
      taskTitle: String(payload.taskTitle).trim(),
      notes: payload.notes ? String(payload.notes).trim() : '',
      targetDueDate: dueDate.toISOString(),
      reminderFrequency: payload.reminderFrequency || REMINDER_FREQUENCY.TWO_DAYS_BEFORE,
      status: TASK_STATUS.PENDING,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      remindersSentCount: 0,
      lastReminderSentAt: null
    };

    this.tasks.set(taskId, taskRecord);

    return {
      success: true,
      task: taskRecord
    };
  }

  /**
   * Evaluates pending tasks against reference time to generate active notifications
   */
  checkDueReminders(referenceDate = new Date()) {
    const now = referenceDate.getTime();
    const activeAlerts = [];

    for (const task of this.tasks.values()) {
      if (task.status === TASK_STATUS.COMPLETED) continue;

      const dueTime = new Date(task.targetDueDate).getTime();
      const diffMs = dueTime - now;
      const diffHours = diffMs / (1000 * 60 * 60);

      let shouldAlert = false;
      let alertReason = '';

      if (diffMs < 0) {
        task.status = TASK_STATUS.OVERDUE;
        shouldAlert = true;
        alertReason = 'TASK_OVERDUE';
      } else if (task.reminderFrequency === REMINDER_FREQUENCY.TWO_DAYS_BEFORE && diffHours <= 48 && diffHours > 0) {
        shouldAlert = true;
        alertReason = 'DUE_WITHIN_48_HOURS';
      } else if (task.reminderFrequency === REMINDER_FREQUENCY.ONE_WEEK_BEFORE && diffHours <= 168 && diffHours > 0) {
        shouldAlert = true;
        alertReason = 'DUE_WITHIN_ONE_WEEK';
      } else if (task.reminderFrequency === REMINDER_FREQUENCY.DAILY && diffHours <= 24 && diffHours > 0) {
        shouldAlert = true;
        alertReason = 'DUE_TODAY';
      }

      if (shouldAlert) {
        activeAlerts.push({
          taskId: task.id,
          userId: task.userId,
          serviceCode: task.serviceCode,
          taskTitle: task.taskTitle,
          targetDueDate: task.targetDueDate,
          alertReason,
          hoursRemaining: Math.max(0, Math.round(diffHours))
        });
      }
    }

    return activeAlerts;
  }

  markTaskStatus(taskId, userId, status) {
    const task = this.tasks.get(taskId);
    if (!task) {
      return { success: false, code: 'NOT_FOUND', message: 'Task not found.' };
    }
    if (task.userId !== userId) {
      return { success: false, code: 'FORBIDDEN', message: 'Cannot modify task belonging to another citizen.' };
    }
    if (!Object.values(TASK_STATUS).includes(status)) {
      return { success: false, code: 'INVALID_STATUS', message: 'Unknown task status.' };
    }

    task.status = status;
    task.updatedAt = new Date().toISOString();

    return { success: true, task };
  }

  getUserTasks(userId) {
    return Array.from(this.tasks.values()).filter(t => t.userId === userId);
  }
}

export default SavedServiceFollowUpService;
