/**
 * Civic Document Checklist Schema Registry (#1871)
 */
export function validateChecklistSchema(schema) {
  if (!schema || !schema.serviceId || !Array.isArray(schema.requiredDocs)) {
    return { valid: false, error: 'serviceId and requiredDocs array are required.' };
  }
  return { valid: true, docCount: schema.requiredDocs.length };
}
