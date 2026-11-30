import crypto from 'node:crypto';

export class DocumentExpiryCalendarService {
  constructor() {
    this.documents = new Map();
  }

  registerDocument(docData = {}) {
    const {
      documentName,
      issuingAuthority,
      expiryDate,
      reminderDaysBefore = [60, 30, 7],
      renewalPortalUrl = 'https://parivahan.gov.in'
    } = docData;

    if (!documentName || !expiryDate) {
      throw new Error('documentName and expiryDate are required.');
    }

    const docId = `DOC-EXP-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const docEntry = {
      docId,
      documentName,
      issuingAuthority: issuingAuthority || 'State / Central Department',
      expiryDate,
      reminderDaysBefore,
      renewalPortalUrl,
      createdAt: new Date().toISOString()
    };

    this.documents.set(docId, docEntry);
    return docEntry;
  }

  evaluateReminders(currentDate = new Date()) {
    const activeAlerts = [];
    const currentTime = new Date(currentDate).getTime();

    for (const doc of this.documents.values()) {
      const expiryTime = new Date(doc.expiryDate).getTime();
      const daysUntilExpiry = Math.ceil((expiryTime - currentTime) / (1000 * 60 * 60 * 24));

      if (daysUntilExpiry < 0) {
        activeAlerts.push({
          docId: doc.docId,
          documentName: doc.documentName,
          status: 'EXPIRED',
          message: `${doc.documentName} expired ${Math.abs(daysUntilExpiry)} days ago. Immediate renewal required.`,
          daysRemaining: daysUntilExpiry,
          renewalPortalUrl: doc.renewalPortalUrl
        });
      } else {
        // Check if matching any configured reminder thresholds
        const matchingThreshold = doc.reminderDaysBefore.find(d => daysUntilExpiry <= d && daysUntilExpiry > d - 7);
        if (matchingThreshold || daysUntilExpiry <= 7) {
          activeAlerts.push({
            docId: doc.docId,
            documentName: doc.documentName,
            status: 'RENEWAL_DUE',
            message: `${doc.documentName} expires in ${daysUntilExpiry} days. Begin renewal workflow.`,
            daysRemaining: daysUntilExpiry,
            renewalPortalUrl: doc.renewalPortalUrl
          });
        }
      }
    }

    return activeAlerts;
  }
}
