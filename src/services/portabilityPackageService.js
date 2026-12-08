import {
  PRIVACY_EXPORT_CATEGORIES,
  PRIVACY_EXPORT_FORBIDDEN_KEYS,
  buildPrivacyExportData,
} from './privacyExportService.js';

export const PACKAGE_SCHEMA_VERSION = '1.0.0';
export const LINK_MINUTES = 5;

/** Category id to the section name it is exported under. Profile is previewed elsewhere. */
export const SECTIONS = {
  saved_services: 'savedServices',
  journey_metadata: 'journeyMetadata',
  checklist_progress: 'checklistProgress',
  consent_history: 'consentHistory',
};

export const PACKAGE_CATEGORIES = PRIVACY_EXPORT_CATEGORIES.filter(({ id }) => SECTIONS[id]);

export const PACKAGE_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['manifest', 'data'],
  additionalProperties: false,
  properties: {
    manifest: {
      type: 'object',
      required: ['schemaVersion', 'createdAt', 'sections', 'excluded'],
      properties: {
        schemaVersion: { const: PACKAGE_SCHEMA_VERSION },
        createdAt: { type: 'string', format: 'date-time' },
        sections: {
          type: 'array',
          items: {
            type: 'object',
            required: ['name', 'records', 'sha256'],
            properties: {
              name: { enum: Object.values(SECTIONS) },
              records: { type: 'integer', minimum: 0 },
              sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
            },
          },
        },
        excluded: { type: 'array', items: { type: 'string' } },
      },
    },
    data: {
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(Object.values(SECTIONS).map((name) => [name, { type: 'array' }])),
    },
  },
};

export const EXCLUDED = [
  'Passwords, tokens, PINs and other secrets',
  'Records owned by other accounts, and records with no recorded owner',
  'Document vault files and document numbers',
  'Profile details (preview and export them in the Privacy export centre)',
];

export const DELETION_NOTE =
  'Creating or downloading a package deletes nothing. To erase data afterwards, use "Clear my data" on the Privacy page. Deleting there does not remove copies you have already downloaded; delete those files yourself.';

async function sha256(text) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Throws if the account does not match the signed-in actor or a category is not allowed. */
export async function buildPackage(userId, categories, { storage, now = new Date() } = {}) {
  if (Array.isArray(categories) && categories.some((id) => !SECTIONS[id])) {
    throw new Error('The package contains an unsupported category.');
  }
  const data = buildPrivacyExportData(userId, categories, storage ? { storage } : {});
  const sections = [];
  for (const [name, records] of Object.entries(data)) {
    sections.push({ name, records: records.length, sha256: await sha256(JSON.stringify(records)) });
  }
  return {
    manifest: {
      schemaVersion: PACKAGE_SCHEMA_VERSION,
      createdAt: now.toISOString(),
      sections,
      excluded: EXCLUDED,
    },
    data,
  };
}

const hasForbiddenKey = (value) =>
  Boolean(value) &&
  typeof value === 'object' &&
  Object.entries(value).some(
    ([key, child]) => (!Array.isArray(value) && PRIVACY_EXPORT_FORBIDDEN_KEYS.test(key)) || hasForbiddenKey(child)
  );

/** Returns a list of problems; an empty list means the package matches its manifest. */
export async function verifyPackage(pkg) {
  const manifest = pkg?.manifest;
  const data = pkg?.data;
  if (!manifest || !data || !Array.isArray(manifest.sections)) return ['The manifest or data is missing.'];
  const problems = [];
  if (manifest.schemaVersion !== PACKAGE_SCHEMA_VERSION) problems.push('Unsupported schema version.');
  const names = manifest.sections.map((section) => section.name);
  for (const name of Object.keys(data)) {
    if (!names.includes(name)) problems.push(`Section ${name} is not listed in the manifest.`);
    if (!Object.values(SECTIONS).includes(name)) problems.push(`Section ${name} is not allowed.`);
  }
  for (const section of manifest.sections) {
    const records = data[section.name];
    if (!Array.isArray(records)) {
      problems.push(`Section ${section.name} is missing.`);
    } else if (records.length !== section.records || (await sha256(JSON.stringify(records))) !== section.sha256) {
      problems.push(`Section ${section.name} does not match the manifest.`);
    }
  }
  if (hasForbiddenKey(data)) problems.push('The data contains a field that may hold a secret.');
  return problems;
}

/**
 * A download link that stops working after a few minutes. It exists only in this browser tab and
 * is never uploaded. Expiry cannot affect a file that has already been saved.
 */
export function createExpiringLink(
  content,
  { minutes = LINK_MINUTES, urlApi = URL, timers = globalThis, now = Date.now, onExpire } = {}
) {
  const url = urlApi.createObjectURL(new Blob([content], { type: 'application/json' }));
  const expiresAt = now() + minutes * 60000;
  let active = true;
  const revoke = () => {
    if (!active) return;
    active = false;
    timers.clearTimeout(timer);
    urlApi.revokeObjectURL(url);
  };
  const timer = timers.setTimeout(() => {
    revoke();
    onExpire?.();
  }, minutes * 60000);
  return { url, expiresAt, revoke, isActive: () => active && now() < expiresAt };
}
