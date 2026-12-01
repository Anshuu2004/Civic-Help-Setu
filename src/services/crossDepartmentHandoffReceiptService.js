/**
 * Cross-Department Service Handoff Receipt (#1870)
 */
export function issueHandoffReceipt(fromDept, toDept, referenceToken) {
  if (!fromDept || !toDept || !referenceToken) {
    throw new Error('fromDept, toDept, and referenceToken are required.');
  }
  return {
    receiptId: `RCPT-${Date.now().toString(36).toUpperCase()}`,
    fromDept,
    toDept,
    referenceToken,
    issuedAt: new Date().toISOString(),
  };
}
