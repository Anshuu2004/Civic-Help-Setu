/**
 * Civic API Version Sunset Migration Planner (#1886)
 *
 * Plans and tracks deprecation notices, minimum notice windows (>= 90 days),
 * and consumer migration readiness before retiring legacy civic API versions.
 */

export const MIN_SUNSET_NOTICE_DAYS = 90;

export function createApiSunsetPlan(spec) {
  if (!spec || !spec.apiVersion || !spec.replacementVersion || !spec.sunsetDate) {
    throw new Error('apiVersion, replacementVersion, and sunsetDate are required.');
  }

  const announcedMs = Date.parse(spec.announcedAt || new Date().toISOString());
  const sunsetMs = Date.parse(spec.sunsetDate);
  const noticeDays = Math.floor((sunsetMs - announcedMs) / (1000 * 60 * 60 * 24));

  return {
    apiVersion: spec.apiVersion,
    replacementVersion: spec.replacementVersion,
    sunsetDate: spec.sunsetDate,
    noticeDays,
    meetsMinimumNotice: noticeDays >= MIN_SUNSET_NOTICE_DAYS,
    readyForDeprecation: noticeDays >= MIN_SUNSET_NOTICE_DAYS,
  };
}
