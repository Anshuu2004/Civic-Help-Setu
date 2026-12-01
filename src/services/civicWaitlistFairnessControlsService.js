/**
 * Civic Appointment Waitlist Fairness Controls (#1877)
 *
 * Orders appointment waitlists deterministically using FIFO arrival order
 * with transparent priority accommodations for senior citizens and PwD.
 */

export function sortWaitlistFairly(entries = []) {
  return [...entries].sort((a, b) => {
    const prioA = a.isPriorityAccommodation ? 1 : 0;
    const prioB = b.isPriorityAccommodation ? 1 : 0;
    if (prioB !== prioA) return prioB - prioA;
    return Date.parse(a.enqueuedAt || 0) - Date.parse(b.enqueuedAt || 0);
  });
}
