/**
 * Offline-First Application Preparation Workspace (#1872)
 *
 * Lets citizens prepare application checklists and draft notes offline,
 * syncing only explicit non-PII progress states when connectivity returns.
 */

export function createOfflinePrepWorkspace(serviceId, checklistItems = []) {
  return {
    workspaceId: `WS-${Date.now().toString(36).toUpperCase()}`,
    serviceId,
    offlineReady: true,
    completedItems: 0,
    totalItems: checklistItems.length,
    items: checklistItems.map((item, idx) => ({ id: `item-${idx + 1}`, label: item, done: false })),
  };
}
