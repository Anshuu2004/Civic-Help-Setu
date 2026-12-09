/**
 * Complaint acknowledgement and reference slip (#2851)
 *
 * Builds a small, accessible (tagged, real text) PDF that acknowledges a complaint with only four
 * facts: the reference number, the submission timestamp, the category and the official status URL.
 * Nothing else from the complaint (name, phone, address, description, attachments) is ever read into
 * the slip, so it cannot leak into the file.
 *
 * Draft, submitted and official are three different states and the slip says which one it is:
 *   draft      no slip: a draft has no reference number the citizen can quote
 *   submitted  acknowledgement of receipt only, not a decision and not an official status
 *   official   the department has confirmed the record; only an officer or an admin may mark it
 *
 * The PDF writer is dependency free and ASCII only. Validation limits (reference length, category
 * list, allowed status-URL hosts) are configuration that only an admin can change, and every slip
 * and every configuration change is appended to an audit log (reference numbers and role names only).
 */

export const SLIP_STATUSES = Object.freeze(['draft', 'submitted', 'official']);
export const SLIP_ROLES = Object.freeze(['citizen', 'officer', 'admin']);

export const DEFAULT_SLIP_CONFIG = Object.freeze({
  referenceMinLength: 6,
  referenceMaxLength: 40,
  referencePrefixes: Object.freeze([]),
  allowedHostSuffixes: Object.freeze(['.gov.in', '.nic.in']),
  categories: Object.freeze([
    Object.freeze({ id: 'roads_footpaths', label: 'Roads and footpaths' }),
    Object.freeze({ id: 'water_supply', label: 'Water supply' }),
    Object.freeze({ id: 'sanitation_waste', label: 'Sanitation and waste' }),
    Object.freeze({ id: 'street_lighting', label: 'Street lighting' }),
    Object.freeze({ id: 'drainage', label: 'Drainage and flooding' }),
    Object.freeze({ id: 'other', label: 'Other civic issue' }),
  ]),
});

export const STATUS_LABELS = Object.freeze({
  draft: 'Draft (not submitted)',
  submitted: 'Submitted - acknowledgement of receipt only',
  official: 'Official status confirmed by the department',
});

const SLIP_FIELDS = Object.freeze(['referenceNumber', 'submittedAt', 'categoryId', 'status', 'statusUrl']);
const KNOWN_NON_SLIP_FIELDS = Object.freeze(['ownerId']);
const REFERENCE_CHARS = /^[A-Za-z0-9][A-Za-z0-9\-/]*$/;
const DIGITS_ONLY = /^\d+$/;
const SENSITIVE_QUERY_KEY = /token|otp|pass|secret|key|aadhaar|aadhar|phone|mobile|email|session/i;
const MIN_YEAR = 2000;
const FUTURE_SKEW_MS = 5 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;

export class SlipError extends Error {
  constructor(code, message, details = []) {
    super(message);
    this.name = 'SlipError';
    this.code = code;
    this.details = details;
  }
}

function plain(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normaliseConfig(config) {
  const base = plain(config) ? config : DEFAULT_SLIP_CONFIG;
  return {
    referenceMinLength: base.referenceMinLength,
    referenceMaxLength: base.referenceMaxLength,
    referencePrefixes: [...(base.referencePrefixes || [])],
    allowedHostSuffixes: [...(base.allowedHostSuffixes || [])],
    categories: (base.categories || []).map((c) => ({ id: c.id, label: c.label })),
  };
}

export function validateConfig(config) {
  const errors = [];
  if (!plain(config)) return ['Configuration must be an object.'];
  const { referenceMinLength: min, referenceMaxLength: max } = config;
  if (!Number.isInteger(min) || min < 4 || min > 30) errors.push('referenceMinLength must be a whole number from 4 to 30.');
  if (!Number.isInteger(max) || max < 8 || max > 64) errors.push('referenceMaxLength must be a whole number from 8 to 64.');
  if (Number.isInteger(min) && Number.isInteger(max) && min > max) errors.push('referenceMinLength must not exceed referenceMaxLength.');
  if (!Array.isArray(config.referencePrefixes) || config.referencePrefixes.length > 20
    || config.referencePrefixes.some((p) => typeof p !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9\-/]{0,11}$/.test(p))) {
    errors.push('referencePrefixes must be at most 20 short alphanumeric prefixes.');
  }
  if (!Array.isArray(config.allowedHostSuffixes) || config.allowedHostSuffixes.length < 1 || config.allowedHostSuffixes.length > 20
    || config.allowedHostSuffixes.some((s) => typeof s !== 'string' || !/^\.[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(s))) {
    errors.push('allowedHostSuffixes must be 1 to 20 suffixes such as ".gov.in".');
  }
  if (!Array.isArray(config.categories) || config.categories.length < 1 || config.categories.length > 40) {
    errors.push('categories must list 1 to 40 categories.');
  } else {
    const seen = new Set();
    config.categories.forEach((c, i) => {
      if (!plain(c) || typeof c.id !== 'string' || !/^[a-z][a-z0-9_]{1,39}$/.test(c.id)) {
        errors.push(`categories[${i}].id must be lower-case letters, digits and underscores.`);
      } else if (seen.has(c.id)) {
        errors.push(`categories[${i}].id "${c.id}" is duplicated.`);
      } else {
        seen.add(c.id);
      }
      if (!plain(c) || typeof c.label !== 'string' || c.label.trim().length < 2 || c.label.length > 60
        || !/^[\x20-\x7E]+$/.test(c.label) || /[<>]/.test(c.label)) {
        errors.push(`categories[${i}].label must be 2 to 60 printable ASCII characters without angle brackets.`);
      }
    });
  }
  return errors;
}

/** Validates the five slip inputs against the configuration. Returns a list of readable errors. */
export function validateSlipInput(input, config = DEFAULT_SLIP_CONFIG, now = new Date()) {
  const cfg = normaliseConfig(config);
  const errors = [];
  if (!plain(input)) return [{ field: 'complaint', message: 'Complaint details are missing.' }];

  if (!SLIP_STATUSES.includes(input.status)) {
    errors.push({ field: 'status', message: 'Choose draft, submitted or official.' });
  }

  const ref = typeof input.referenceNumber === 'string' ? input.referenceNumber.trim() : '';
  if (!ref) {
    errors.push({ field: 'referenceNumber', message: 'Enter the complaint reference number.' });
  } else if (ref.length < cfg.referenceMinLength || ref.length > cfg.referenceMaxLength) {
    errors.push({ field: 'referenceNumber', message: `Reference number must be ${cfg.referenceMinLength} to ${cfg.referenceMaxLength} characters.` });
  } else if (!REFERENCE_CHARS.test(ref)) {
    errors.push({ field: 'referenceNumber', message: 'Reference number may use only letters, digits, "-" and "/".' });
  } else if (DIGITS_ONLY.test(ref) && (ref.length === 10 || ref.length === 12)) {
    errors.push({ field: 'referenceNumber', message: 'A 10 or 12 digit number looks like a phone or ID number. Use the complaint reference instead.' });
  } else if (cfg.referencePrefixes.length > 0
    && !cfg.referencePrefixes.some((p) => ref.toUpperCase().startsWith(p.toUpperCase()))) {
    errors.push({ field: 'referenceNumber', message: `Reference number must start with one of: ${cfg.referencePrefixes.join(', ')}.` });
  }

  const submitted = typeof input.submittedAt === 'string' ? new Date(input.submittedAt) : null;
  if (!submitted || Number.isNaN(submitted.getTime()) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(input.submittedAt)
    || !/(Z|[+-]\d{2}:?\d{2})$/.test(input.submittedAt)) {
    errors.push({ field: 'submittedAt', message: 'Enter the submission date and time with a time zone, for example 2026-12-09T10:30:00+05:30.' });
  } else if (submitted.getUTCFullYear() < MIN_YEAR) {
    errors.push({ field: 'submittedAt', message: `Submission time must be in ${MIN_YEAR} or later.` });
  } else if (submitted.getTime() > now.getTime() + FUTURE_SKEW_MS) {
    errors.push({ field: 'submittedAt', message: 'Submission time cannot be in the future.' });
  }

  if (!cfg.categories.some((c) => c.id === input.categoryId)) {
    errors.push({ field: 'categoryId', message: 'Choose a category from the list.' });
  }

  const urlError = checkStatusUrl(input.statusUrl, cfg);
  if (urlError) errors.push({ field: 'statusUrl', message: urlError });
  return errors;
}

function checkStatusUrl(value, cfg) {
  if (typeof value !== 'string' || !value.trim()) return 'Enter the official status URL.';
  if (value.length > 300) return 'Status URL is too long.';
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return 'Status URL is not a valid web address.';
  }
  if (url.protocol !== 'https:') return 'Status URL must start with https://.';
  if (url.username || url.password) return 'Status URL must not contain a user name or password.';
  const host = url.hostname.toLowerCase();
  if (!cfg.allowedHostSuffixes.some((s) => host.endsWith(s.toLowerCase()))) {
    return `Status URL must be on an official domain (${cfg.allowedHostSuffixes.join(', ')}).`;
  }
  for (const key of url.searchParams.keys()) {
    if (SENSITIVE_QUERY_KEY.test(key)) return 'Status URL must not carry a token, key, phone or identity value.';
  }
  return '';
}

export function formatIst(iso) {
  const t = new Date(iso).getTime();
  const d = new Date(t + IST_OFFSET_MS);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} IST (UTC+05:30)`;
}

/**
 * Checks permission, status rules and input, and returns the slip facts. Throws SlipError.
 * Only the five slip fields are read; other fields on the complaint are ignored and only their
 * names are returned in omittedFields so a screen can say "not included".
 */
export function buildSlipFacts(complaint, actor, config = DEFAULT_SLIP_CONFIG, now = new Date()) {
  if (!plain(actor) || !SLIP_ROLES.includes(actor.role)) {
    throw new SlipError('FORBIDDEN', 'Your role is not allowed to create acknowledgement slips.');
  }
  if (!plain(complaint)) throw new SlipError('INVALID', 'Complaint details are missing.');
  if (complaint.status === 'draft') {
    throw new SlipError('DRAFT_NOT_ELIGIBLE', 'A draft has no reference number yet. Submit the complaint first, then create the slip.');
  }
  if (actor.role === 'citizen') {
    if (!actor.id || complaint.ownerId !== actor.id) {
      throw new SlipError('FORBIDDEN', 'You can create a slip only for your own complaint.');
    }
    if (complaint.status === 'official') {
      throw new SlipError('FORBIDDEN', 'Only an officer or an admin can issue a slip with official status.');
    }
  }
  const errors = validateSlipInput(complaint, config, now);
  if (errors.length > 0) {
    throw new SlipError('INVALID', 'The slip details need correcting.', errors);
  }
  const cfg = normaliseConfig(config);
  const category = cfg.categories.find((c) => c.id === complaint.categoryId);
  const omittedFields = Object.keys(complaint)
    .filter((k) => !SLIP_FIELDS.includes(k) && !KNOWN_NON_SLIP_FIELDS.includes(k))
    .sort();
  const submittedIso = new Date(complaint.submittedAt).toISOString();
  return {
    referenceNumber: complaint.referenceNumber.trim(),
    submittedAtIso: submittedIso,
    submittedAtText: formatIst(submittedIso),
    categoryId: category.id,
    categoryLabel: category.label,
    status: complaint.status,
    statusLabel: STATUS_LABELS[complaint.status],
    statusUrl: new URL(complaint.statusUrl.trim()).toString(),
    issuedAtIso: now.toISOString(),
    omittedFields,
  };
}

/** The visible text blocks of the slip, in reading order. Used by the PDF and by the on-screen preview. */
export function buildSlipBlocks(facts) {
  const notice = facts.status === 'official'
    ? 'The department has confirmed this record. Check the official status page below for the current position.'
    : 'This slip only acknowledges that the complaint was received. It is not a decision and it is not an official status. Check the official status page below for the department position.';
  return [
    { tag: 'H1', font: 'bold', size: 18, lines: ['Complaint Acknowledgement Slip'] },
    { tag: 'P', font: 'regular', size: 11, lines: [notice] },
    { tag: 'H2', font: 'bold', size: 12, lines: ['Reference number'] },
    { tag: 'P', font: 'regular', size: 14, lines: [facts.referenceNumber] },
    { tag: 'H2', font: 'bold', size: 12, lines: ['Submitted on'] },
    { tag: 'P', font: 'regular', size: 12, lines: [facts.submittedAtText] },
    { tag: 'H2', font: 'bold', size: 12, lines: ['Category'] },
    { tag: 'P', font: 'regular', size: 12, lines: [facts.categoryLabel] },
    { tag: 'H2', font: 'bold', size: 12, lines: ['Status of this slip'] },
    { tag: 'P', font: 'regular', size: 12, lines: [facts.statusLabel] },
    { tag: 'H2', font: 'bold', size: 12, lines: ['Official status page'] },
    { tag: 'P', font: 'regular', size: 11, lines: [facts.statusUrl] },
    { tag: 'P', font: 'regular', size: 10, lines: ['Quote the reference number when you contact the department. Personal details, the description and attachments of the complaint are deliberately not printed on this slip. Never share OTPs or passwords with anyone who calls about this complaint.'] },
    { tag: 'P', font: 'regular', size: 9, lines: [`Slip created ${facts.issuedAtIso}`] },
  ];
}

// ---------------------------------------------------------------------------------------------
// PDF writer (PDF 1.4, Helvetica, WinAnsi, tagged, ASCII only)
// ---------------------------------------------------------------------------------------------

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 56;
const AVG_CHAR_EM = 0.56; // conservative average Helvetica glyph width

function asciiOnly(text) {
  return String(text).replace(/[^\x20-\x7E]/g, '?');
}

function pdfString(text) {
  return `(${asciiOnly(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')})`;
}

export function wrapText(text, size, width = PAGE_W - 2 * MARGIN) {
  const max = Math.max(8, Math.floor(width / (size * AVG_CHAR_EM)));
  const out = [];
  let line = '';
  const push = (word) => {
    let w = word;
    while (w.length > max) {
      if (line) { out.push(line); line = ''; }
      out.push(w.slice(0, max));
      w = w.slice(max);
    }
    if (!line) line = w;
    else if ((line + ' ' + w).length <= max) line += ' ' + w;
    else { out.push(line); line = w; }
  };
  asciiOnly(text).split(/\s+/).filter(Boolean).forEach(push);
  if (line) out.push(line);
  return out.length ? out : [''];
}

function pdfDate(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

/** Returns the PDF as a string of single-byte characters (all code points are below 128). */
export function buildPdfFromBlocks(blocks, { title, issuedAtIso }) {
  const wrapped = blocks.map((b) => ({ ...b, lines: b.lines.flatMap((l) => wrapText(l, b.size)) }));
  let y = PAGE_H - MARGIN;
  const content = [];
  const structTags = [];

  // Decorative top rule is an artifact, not content for a screen reader.
  content.push('/Artifact BMC');
  content.push(`0.1 0.25 0.45 rg ${MARGIN} ${PAGE_H - MARGIN + 14} ${PAGE_W - 2 * MARGIN} 3 re f`);
  content.push('EMC');

  wrapped.forEach((b, mcid) => {
    const lead = Math.round(b.size * 1.35);
    y -= b.size + (b.tag === 'H2' ? 8 : 2);
    const fontName = b.font === 'bold' ? 'F2' : 'F1';
    content.push(`/${b.tag} <</MCID ${mcid}>> BDC`);
    content.push('BT');
    content.push('0 0 0 rg');
    content.push(`/${fontName} ${b.size} Tf`);
    content.push(`${lead} TL`);
    content.push(`${MARGIN} ${y} Td`);
    b.lines.forEach((line, i) => {
      content.push(`${pdfString(line)} Tj`);
      if (i < b.lines.length - 1) content.push('T*');
    });
    content.push('ET');
    content.push('EMC');
    y -= lead * (b.lines.length - 1) + 6;
    structTags.push(b.tag);
  });

  if (y < MARGIN) throw new SlipError('LAYOUT', 'The slip text is too long for one page.');

  const stream = content.join('\n');
  const n = blocks.length;
  // Object numbers: 1 catalog, 2 pages, 3 page, 4 font, 5 bold font, 6 struct root, 7 content,
  // 8 document element, 9 parent tree, 10 info, 11.. one structure element per block.
  const firstElem = 11;
  const objects = [];
  objects[1] = `<< /Type /Catalog /Pages 2 0 R /Lang (en-IN) /MarkInfo << /Marked true >> /StructTreeRoot 6 0 R /ViewerPreferences << /DisplayDocTitle true >> >>`;
  objects[2] = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>';
  objects[3] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 7 0 R /StructParents 0 /Tabs /S >>`;
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[5] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objects[6] = '<< /Type /StructTreeRoot /K 8 0 R /ParentTree 9 0 R >>';
  objects[7] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  const kids = structTags.map((_, i) => `${firstElem + i} 0 R`).join(' ');
  objects[8] = `<< /Type /StructElem /S /Document /P 6 0 R /K [${kids}] >>`;
  objects[9] = `<< /Nums [0 [${kids}]] >>`;
  objects[10] = `<< /Title ${pdfString(title)} /Producer (Civic Help Setu) /CreationDate (${pdfDate(issuedAtIso)}) >>`;
  structTags.forEach((tag, i) => {
    objects[firstElem + i] = `<< /Type /StructElem /S /${tag} /P 8 0 R /Pg 3 0 R /K ${i} >>`;
  });

  let out = '%PDF-1.4\n';
  const offsets = [];
  for (let i = 1; i < objects.length; i += 1) {
    offsets[i] = out.length;
    out += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i += 1) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 10 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  void n;
  return out;
}

export function pdfStringToBytes(pdf) {
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) bytes[i] = pdf.charCodeAt(i) & 0x7f;
  return bytes;
}

export function slipFileName(referenceNumber) {
  const safe = String(referenceNumber).replace(/[^A-Za-z0-9-]/g, '-').replace(/-+/g, '-').slice(0, 40);
  return `complaint-acknowledgement-${safe}.pdf`;
}

// ---------------------------------------------------------------------------------------------
// Configuration, audit log and persistence
// ---------------------------------------------------------------------------------------------

export const SLIP_STATE_KEY = 'civicbridge_complaint_slip_state_v1';
const MAX_AUDIT = 200;

export function createSlipStore(storage = null) {
  let state = { config: normaliseConfig(DEFAULT_SLIP_CONFIG), audit: [] };
  const target = storage || (typeof localStorage !== 'undefined' ? localStorage : null);

  const persist = () => {
    if (!target) return false;
    try {
      target.setItem(SLIP_STATE_KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  };

  const load = () => {
    if (!target) return;
    try {
      const raw = target.getItem(SLIP_STATE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (plain(parsed) && validateConfig(parsed.config).length === 0 && Array.isArray(parsed.audit)) {
        state = { config: normaliseConfig(parsed.config), audit: parsed.audit.slice(-MAX_AUDIT) };
      }
    } catch {
      /* corrupt or unavailable storage: keep the defaults */
    }
  };
  load();

  const record = (action, actor, outcome, referenceNumber = null, now = new Date()) => {
    const seq = (state.audit.length ? state.audit[state.audit.length - 1].seq : 0) + 1;
    const entry = {
      seq,
      at: now.toISOString(),
      action,
      actorRole: plain(actor) && SLIP_ROLES.includes(actor.role) ? actor.role : 'unknown',
      outcome,
      referenceNumber: referenceNumber && REFERENCE_CHARS.test(String(referenceNumber)) ? String(referenceNumber).slice(0, 64) : null,
    };
    state = { ...state, audit: [...state.audit, entry].slice(-MAX_AUDIT) };
    persist();
    return entry;
  };

  return {
    getConfig: () => normaliseConfig(state.config),
    getAudit: () => state.audit.map((e) => ({ ...e })),

    /** Creates the slip facts and PDF bytes, and records the attempt (allowed or refused). */
    issueSlip(complaint, actor, now = new Date()) {
      const ref = plain(complaint) ? complaint.referenceNumber : null;
      try {
        const facts = buildSlipFacts(complaint, actor, state.config, now);
        const pdf = buildPdfFromBlocks(buildSlipBlocks(facts), {
          title: `Complaint acknowledgement ${facts.referenceNumber}`,
          issuedAtIso: facts.issuedAtIso,
        });
        record('slip_issued', actor, 'allowed', facts.referenceNumber, now);
        return { facts, pdf, bytes: pdfStringToBytes(pdf), fileName: slipFileName(facts.referenceNumber) };
      } catch (err) {
        record('slip_issued', actor, err instanceof SlipError ? `refused_${err.code.toLowerCase()}` : 'error', ref, now);
        throw err;
      }
    },

    /** Admin only. Replaces validated configuration and records the change. */
    updateConfig(patch, actor, now = new Date()) {
      if (!plain(actor) || actor.role !== 'admin') {
        record('config_updated', actor, 'refused_forbidden', null, now);
        throw new SlipError('FORBIDDEN', 'Only an admin can change the slip settings.');
      }
      const next = { ...state.config, ...(plain(patch) ? patch : {}) };
      const errors = validateConfig(next);
      if (errors.length > 0) {
        record('config_updated', actor, 'refused_invalid', null, now);
        throw new SlipError('INVALID', 'The settings need correcting.', errors.map((message) => ({ field: 'config', message })));
      }
      state = { ...state, config: normaliseConfig(next) };
      record('config_updated', actor, 'allowed', null, now);
      return normaliseConfig(next);
    },

    reset() {
      state = { config: normaliseConfig(DEFAULT_SLIP_CONFIG), audit: [] };
      persist();
    },
  };
}
