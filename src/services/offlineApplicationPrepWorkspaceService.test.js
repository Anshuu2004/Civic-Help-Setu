import { describe, it, expect } from 'vitest';
import { createOfflinePrepWorkspace } from './offlineApplicationPrepWorkspaceService';

describe('Offline-First Application Preparation Workspace (#1872)', () => {
  it('initializes an offline-ready workspace with checklist items', () => {
    const ws = createOfflinePrepWorkspace('svc-ration', ['Address Proof', 'Photo']);
    expect(ws.offlineReady).toBe(true);
    expect(ws.totalItems).toBe(2);
    expect(ws.completedItems).toBe(0);
  });
});
