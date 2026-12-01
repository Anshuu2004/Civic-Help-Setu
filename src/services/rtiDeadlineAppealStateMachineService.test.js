import { describe, it, expect } from 'vitest';
import { RTI_STATES, evaluateRtiState } from './rtiDeadlineAppealStateMachineService';

describe('RTI Deadline & Appeal State Machine (#1867)', () => {
  it('transitions across statutory 30-day and 75-day appeal windows', () => {
    expect(evaluateRtiState(15)).toBe(RTI_STATES.FILED);
    expect(evaluateRtiState(35)).toBe(RTI_STATES.FIRST_APPEAL_ELIGIBLE);
    expect(evaluateRtiState(80)).toBe(RTI_STATES.SECOND_APPEAL_ELIGIBLE);
    expect(evaluateRtiState(40, true)).toBe(RTI_STATES.RESOLVED);
  });
});
