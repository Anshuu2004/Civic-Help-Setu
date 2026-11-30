export class ServiceCardFreshnessVisualService {
  constructor() {
    this.freshnessRecords = new Map();
  }

  calculateFreshnessVisualProps(serviceId, verifiedDateStr, officialCitation) {
    if (!verifiedDateStr) {
      return {
        serviceId,
        badgeStyle: 'UNVERIFIED',
        badgeColor: '#dc2626',
        badgeText: 'Unverified Citation',
        iconType: 'ALERT',
        citation: officialCitation || 'None',
        tooltip: 'No verified official source date recorded. Treat fees and rules as tentative.'
      };
    }

    const verifiedMs = new Date(verifiedDateStr).getTime();
    const daysAgo = Math.floor((Date.now() - verifiedMs) / (1000 * 60 * 60 * 24));

    if (daysAgo <= 30) {
      return {
        serviceId,
        badgeStyle: 'FRESH',
        badgeColor: '#16a34a',
        badgeText: `Verified (${daysAgo === 0 ? 'Today' : `${daysAgo}d ago`})`,
        iconType: 'CHECK_CIRCLE',
        citation: officialCitation || 'Official Portal',
        tooltip: 'Verified against official ministerial gazette or circular within the past 30 days.'
      };
    }

    if (daysAgo <= 90) {
      return {
        serviceId,
        badgeStyle: 'NEEDS_REVIEW',
        badgeColor: '#ca8a04',
        badgeText: `Verified ${daysAgo}d ago`,
        iconType: 'CLOCK',
        citation: officialCitation || 'Official Portal',
        tooltip: 'Source verified between 30 and 90 days ago. Scheduled for contributor review.'
      };
    }

    return {
      serviceId,
      badgeStyle: 'STALE',
      badgeColor: '#b91c1c',
      badgeText: 'Outdated (>90d)',
      iconType: 'ALERT_TRIANGLE',
      citation: officialCitation || 'Official Portal',
      tooltip: 'Verification date exceeds 90 days. Please verify with official department portal before applying.'
    };
  }
}
