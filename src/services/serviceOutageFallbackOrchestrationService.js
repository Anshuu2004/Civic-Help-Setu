/**
 * Service Outage Fallback Orchestration (#1876)
 *
 * Routes citizens to offline CSC centers, toll-free helplines, or cached
 * static guides when a primary government portal is experiencing an outage.
 */

export function selectOutageFallbackChannel(serviceStatus = {}) {
  if (serviceStatus.primaryOnline) {
    return { mode: 'PRIMARY_PORTAL', url: serviceStatus.primaryUrl };
  }
  if (serviceStatus.helpline) {
    return { mode: 'TOLL_FREE_HELPLINE', helpline: serviceStatus.helpline, offlineGuideAvailable: true };
  }
  return { mode: 'OFFLINE_CSC_CENTER', offlineGuideAvailable: true };
}
