/**
 * Printable Application Preparation Packet Service (#1522)
 *
 * Builds structured, printable application preparation packets from Civic Help Setu
 * service catalog records, keeping official facts (source URL, lastVerified, fees,
 * steps, documents) strictly separate from citizen-entered checklist progress and notes.
 * Enforces zero-PII validation, safe storage migration, and role-gated template updates.
 */

import { getAllServices } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const PREPARATION_PACKET_KEY = 'civicbridge_preparation_packets_v1';
export const PREPARATION_PACKET_AUDIT_KEY = 'civicbridge_preparation_packet_audit_v1';
export const PACKET_SCHEMA_VERSION = 1;
export const ALLOWED_PACKET_ADMIN_ROLES = Object.freeze(['admin', 'maintainer']);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const SENSITIVE_KEYWORD_RE = /\b(?:otp|password|pin|biometric)\s*[:=]\s*\S+/i;

let inMemoryTemplates = new Map();
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return (
    EMAIL_RE.test(text) ||
    PHONE_RE.test(text) ||
    AADHAAR_RE.test(text) ||
    SENSITIVE_KEYWORD_RE.test(text)
  );
}

export function authorizePacketAdmin(actor) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for official packet template updates.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_PACKET_ADMIN_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to update official packet templates.`,
    };
  }
  return { authorized: true, role };
}

function toStringList(val) {
  if (!Array.isArray(val)) return [];
  return val.filter((item) => typeof item === 'string' && item.trim()).map((s) => s.trim());
}

export function buildApplicationPreparationPacket({
  serviceId = '',
  checkedDocuments = [],
  citizenNotes = '',
  services = null,
} = {}) {
  const cleanNotes = typeof citizenNotes === 'string' ? citizenNotes.trim() : '';
  if (hasForbiddenPII(cleanNotes)) {
    const err = new Error('Citizen notes must not contain Aadhaar numbers, emails, phone numbers, passwords, or OTPs.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const catalog = Array.isArray(services) ? services : getAllServices();
  const target = serviceId ? catalog.find((s) => s.id === serviceId) : catalog[0] || null;
  if (!target) {
    const err = new Error(`Service "${serviceId}" not found.`);
    err.status = 404;
    throw err;
  }

  const templateNote = inMemoryTemplates.get(target.id) || null;
  const officialUrl = safeHttpUrl(target.officialUrl || target.applyUrl || target.sourceUrl || '') || '';
  const docs = toStringList(target.documents);
  const steps = toStringList(target.steps);
  const checkedSet = new Set(Array.isArray(checkedDocuments) ? checkedDocuments : []);

  const checklist = docs.map((doc, idx) => ({
    id: `doc-${idx + 1}`,
    label: doc,
    checked: checkedSet.has(doc) || checkedSet.has(`doc-${idx + 1}`),
  }));

  const checkedCount = checklist.filter((c) => c.checked).length;
  const readinessPercent = checklist.length > 0 ? Math.round((checkedCount / checklist.length) * 100) : 100;

  return {
    schemaVersion: PACKET_SCHEMA_VERSION,
    packetId: `pkt-${target.id}-${Date.now().toString(36)}`,
    generatedAt: new Date().toISOString(),
    officialSection: {
      isOfficial: true,
      serviceId: target.id,
      serviceName: target.name || target.title || target.id,
      department: typeof target.department === 'string' && target.department ? target.department : 'Unverified / Not listed',
      jurisdiction: typeof target.jurisdiction === 'string'
        ? target.jurisdiction
        : typeof target.state === 'string'
          ? target.state
          : 'Unknown / Unverified',
      officialUrl: officialUrl || 'Unverified / No official URL listed',
      hasVerifiedUrl: Boolean(officialUrl),
      lastVerified: target.lastVerified || 'Unverified / Date not listed',
      fees: typeof target.fees === 'string' && target.fees ? target.fees : 'Unverified / Check official portal',
      timeline: typeof target.timeline === 'string' && target.timeline ? target.timeline : 'Unverified / Check official portal',
      steps: steps.length > 0 ? steps : ['Verify procedural steps on the official authority portal.'],
      officialGuidanceNote: templateNote,
    },
    userSection: {
      isOfficial: false,
      checklist,
      checkedCount,
      totalDocuments: checklist.length,
      readinessPercent,
      citizenNotes: cleanNotes,
    },
  };
}

export function formatPrintablePacketText(packet) {
  if (!packet || !packet.officialSection) return '';
  const o = packet.officialSection;
  const u = packet.userSection || { checklist: [], citizenNotes: '' };
  const lines = [
    `=== APPLICATION PREPARATION PACKET ===`,
    `Service       : ${o.serviceName} (${o.serviceId})`,
    `Department    : ${o.department}`,
    `Jurisdiction  : ${o.jurisdiction}`,
    `Official URL  : ${o.officialUrl}`,
    `Last Verified : ${o.lastVerified}`,
    `Fees          : ${o.fees}`,
    `Timeline      : ${o.timeline}`,
    ``,
    `--- REQUIRED DOCUMENTS CHECKLIST ---`,
    ...(u.checklist.length > 0
      ? u.checklist.map((c) => `[${c.checked ? 'x' : ' '}] ${c.label}`)
      : ['(No documents listed; verify on official portal)']),
    ``,
    `--- APPLICATION STEPS (OFFICIAL GUIDANCE) ---`,
    ...o.steps.map((st, idx) => `${idx + 1}. ${st}`),
    ``,
    `--- CITIZEN NOTES (UNOFFICIAL / USER-ENTERED) ---`,
    u.citizenNotes || '(None)',
  ];
  return lines.join('\n');
}

export function migrateLegacyPacketDraft(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    schemaVersion: PACKET_SCHEMA_VERSION,
    serviceId: String(raw.serviceId || ''),
    checkedDocuments: Array.isArray(raw.checkedDocuments) ? raw.checkedDocuments.filter((d) => typeof d === 'string') : [],
    citizenNotes: typeof raw.citizenNotes === 'string' && !hasForbiddenPII(raw.citizenNotes) ? raw.citizenNotes : '',
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : new Date().toISOString(),
  };
}

export function savePreparationPacketDraft({ serviceId, checkedDocuments = [], citizenNotes = '' } = {}) {
  if (hasForbiddenPII(citizenNotes)) {
    throw new Error('Citizen notes must not contain personal data.');
  }
  const draft = {
    schemaVersion: PACKET_SCHEMA_VERSION,
    serviceId: String(serviceId || ''),
    checkedDocuments: Array.isArray(checkedDocuments) ? checkedDocuments : [],
    citizenNotes: typeof citizenNotes === 'string' ? citizenNotes.trim() : '',
    savedAt: new Date().toISOString(),
  };
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(PREPARATION_PACKET_KEY) || '{}');
      const map = existing && typeof existing === 'object' ? existing : {};
      map[draft.serviceId] = draft;
      storage.setItem(PREPARATION_PACKET_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
  }
  return draft;
}

export function loadPreparationPacketDraft(serviceId) {
  const storage = getStorage();
  if (!storage || !serviceId) return null;
  try {
    const parsed = JSON.parse(storage.getItem(PREPARATION_PACKET_KEY) || '{}');
    return migrateLegacyPacketDraft(parsed?.[serviceId]);
  } catch {
    return null;
  }
}

export function publishOfficialPacketTemplate({ serviceId, officialGuidanceNote = '', actor = null, services = null } = {}) {
  const auth = authorizePacketAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const clean = typeof officialGuidanceNote === 'string' ? officialGuidanceNote.trim() : '';
  if (hasForbiddenPII(clean)) {
    const err = new Error('Official guidance note must not contain personal data.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }
  const catalog = Array.isArray(services) ? services : getAllServices();
  if (!catalog.some((s) => s.id === serviceId)) {
    const err = new Error(`Service "${serviceId}" not found.`);
    err.status = 404;
    throw err;
  }

  inMemoryTemplates.set(serviceId, clean);
  inMemoryAuditLog = [
    {
      action: 'PACKET_TEMPLATE_UPDATED',
      serviceId,
      actorRole: auth.role,
      timestamp: new Date().toISOString(),
    },
    ...inMemoryAuditLog,
  ].slice(0, 100);

  return { serviceId, officialGuidanceNote: clean };
}

export function getPacketAuditLog({ actor = null } = {}) {
  const auth = authorizePacketAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  return [...inMemoryAuditLog];
}

export function clearPreparationPacketsForTesting() {
  inMemoryTemplates = new Map();
  inMemoryAuditLog = [];
}
