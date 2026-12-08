import { describe, it, expect } from 'vitest';
import { selectOutageFallbackChannel } from './serviceOutageFallbackOrchestrationService';

describe('Service Outage Fallback Orchestration (#1876)', () => {
  it('routes to helpline when primary portal is down', () => {
    const res = selectOutageFallbackChannel({ primaryOnline: false, helpline: '1967' });
    expect(res.mode).toBe('TOLL_FREE_HELPLINE');
    expect(res.helpline).toBe('1967');
  });
});
