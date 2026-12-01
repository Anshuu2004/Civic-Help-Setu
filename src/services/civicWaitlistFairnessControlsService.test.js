import { describe, it, expect } from 'vitest';
import { sortWaitlistFairly } from './civicWaitlistFairnessControlsService';

describe('Civic Appointment Waitlist Fairness Controls (#1877)', () => {
  it('orders priority accommodations first and preserves FIFO within tiers', () => {
    const sorted = sortWaitlistFairly([
      { id: 'u2', enqueuedAt: '2026-03-15T10:05:00Z', isPriorityAccommodation: false },
      { id: 'u1', enqueuedAt: '2026-03-15T10:00:00Z', isPriorityAccommodation: false },
      { id: 'p1', enqueuedAt: '2026-03-15T10:10:00Z', isPriorityAccommodation: true },
    ]);
    expect(sorted.map((x) => x.id)).toEqual(['p1', 'u1', 'u2']);
  });
});
