/**
 * USSD / SMS civic service status and complaint intake gateway (#2790).
 *
 * A pure, in-process engine for feature-phone flows. It has no network access, no
 * storage and no timers: the telecom aggregator, the complaint system, the status
 * source and the clock are injected, so a real deployment can wire them later.
 *
 *  - Two channels share one core: `handleUssd` (menu sessions, 182 character screens)
 *    and `handleSms` (command parser, 160 character replies).
 *  - The raw phone number is normalised, used to address replies and then dropped.
 *    All state is keyed by a keyed hash (HMAC-SHA-256) of the number.
 *  - Consent comes first. Nothing is stored for a subscriber before they agree and STOP
 *    erases everything except the pseudonymous audit chain.
 *  - A complaint is only submitted after the user explicitly confirms the summary AND
 *    proves control of the number with a short-lived single-use code.
 *  - Status is read from the injected provider. The gateway never invents or edits an
 *    official state. Humans can only review (appeal / correction) and annotate.
 *  - Keyword category suggestion is advisory and is shown to the user for confirmation.
 *
 * Messages are ASCII. The Hindi catalogue is romanised ("hi-Latn") draft text that needs
 * native-speaker review before launch.
 */

export const SCHEMA_VERSION = 'ussd-sms-gateway/1';
export const SERVICE_VERSION = '1.0.0';

export const USSD_MAX_CHARS = 182;
export const SMS_MAX_CHARS = 160;

export const CATEGORIES = Object.freeze(['WATER', 'ROAD', 'GARBAGE', 'STREETLIGHT', 'DRAIN', 'OTHER']);
export const LANGUAGES = Object.freeze(['en', 'hi-Latn']);
export const OFFICIAL_STATUSES = Object.freeze(['RECEIVED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'REJECTED']);
export const ROLES = Object.freeze(['operator', 'supervisor', 'auditor']);
export const REVIEW_TYPES = Object.freeze(['APPEAL', 'CORRECTION']);
export const REVIEW_DECISIONS = Object.freeze(['UPHELD', 'REJECTED', 'CORRECTED', 'NEEDS_INFO']);
export const CONSENT_TEXT_VERSION = 'consent-v1';

export const DEFAULT_CONFIG = Object.freeze({
  ussdSessionTtlMs: 120000,
  tokenTtlMs: 5 * 60000,
  verifiedTtlMs: 10 * 60000,
  tokenMaxAttempts: 3,
  lockoutFailures: 5,
  lockoutMs: 30 * 60000,
  draftTtlMs: 24 * 3600000,
  receiptRetentionMs: 180 * 86400000,
  reviewRetentionMs: 365 * 86400000,
  auditRetentionMs: 365 * 86400000,
  statusStaleAfterMs: 7 * 86400000,
  reviewSlaMs: 72 * 3600000,
  idempotencyWindowMs: 10 * 60000,
  maxNoteChars: 80,
  maxReasonChars: 140,
  maxInputChars: 300,
  maxTrackedKeys: 20000,
  submitAttempts: 3,
  rateLimits: {
    globalPerMin: { limit: 2000, windowMs: 60000 },
    ussdPerMin: { limit: 30, windowMs: 60000 },
    smsPerMin: { limit: 10, windowMs: 60000 },
    tokenIssue: { limit: 3, windowMs: 10 * 60000 },
    submitPerDay: { limit: 5, windowMs: 86400000 },
    statusPerHour: { limit: 20, windowMs: 3600000 },
    reviewPerDay: { limit: 5, windowMs: 86400000 },
  },
  wardCodes: null,
  offlineHelpText: 'Visit your ward office or the municipal help desk.',
});

export class GatewayConfigError extends Error {
  constructor(issues) {
    super(`Invalid gateway config: ${issues.join('; ')}`);
    this.name = 'GatewayConfigError';
    this.issues = issues;
  }
}

/* ------------------------------------------------------------------ hashing */

const K256 = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const rotr = (x, n) => (x >>> n) | (x << (32 - n));

function sha256Bytes(bytes) {
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  h.forEach((v, i) => ov.setUint32(i * 4, v));
  return out;
}

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const utf8 = (s) => new TextEncoder().encode(String(s));

export function sha256Hex(text) {
  return toHex(sha256Bytes(utf8(text)));
}

export function hmacSha256Hex(key, message) {
  let k = utf8(key);
  if (k.length > 64) k = sha256Bytes(k);
  const ipad = new Uint8Array(64).fill(0x36);
  const opad = new Uint8Array(64).fill(0x5c);
  k.forEach((b, i) => { ipad[i] ^= b; opad[i] ^= b; });
  const m = utf8(message);
  const inner = new Uint8Array(64 + m.length);
  inner.set(ipad); inner.set(m, 64);
  const outer = new Uint8Array(64 + 32);
  outer.set(opad); outer.set(sha256Bytes(inner), 64);
  return toHex(sha256Bytes(outer));
}

export function constantTimeEqual(a, b) {
  const x = String(a);
  const y = String(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i += 1) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

/* ------------------------------------------------------------ input handling */

/** Normalises an Indian mobile number to +91XXXXXXXXXX or returns null. */
export function normalizeMsisdn(raw) {
  if (typeof raw !== 'string' || raw.length > 20) return null;
  const digits = raw.replace(/[\s-]/g, '');
  const m = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(digits);
  return m ? `+91${m[1]}` : null;
}

const PII_PATTERN = /(?:\d[ -]?){10,}|[\w.+-]+@[\w-]+\.[\w.-]+/;

export function containsPii(text) {
  return PII_PATTERN.test(String(text));
}

/** Strips control/format characters and markup-ish characters, caps length in code points. */
export function sanitizeText(value, maxChars) {
  let s = String(value ?? '').normalize('NFC');
  s = s.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/[<>`"\\]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim().replace(/^[=+\-@]+/, '').trim();
  return Array.from(s).slice(0, maxChars).join('');
}

export function isValidRef(ref) {
  return typeof ref === 'string' && /^[A-Z0-9-]{6,24}$/.test(ref);
}

const KEYWORDS = Object.freeze({
  WATER: ['water', 'pani', 'tap', 'pipeline', 'leak', 'leaking', 'tanker', 'supply'],
  ROAD: ['road', 'pothole', 'potholes', 'sadak', 'gadda', 'crack', 'bridge'],
  GARBAGE: ['garbage', 'kachra', 'waste', 'dustbin', 'trash', 'litter'],
  STREETLIGHT: ['streetlight', 'light', 'lights', 'lamp', 'andhera', 'dark'],
  DRAIN: ['drain', 'sewer', 'naali', 'nala', 'overflow', 'overflowing', 'sewage'],
});

/**
 * Advisory keyword category suggestion. Ties and no-match abstain to OTHER with
 * confidence 0. The caller must show the result to the user for confirmation.
 */
export function suggestCategory(text) {
  const tokens = String(text ?? '').toLowerCase().match(/[a-z]+/g) || [];
  const scores = {};
  let total = 0;
  for (const [cat, words] of Object.entries(KEYWORDS)) {
    const n = tokens.filter((t) => words.includes(t)).length;
    if (n > 0) { scores[cat] = n; total += n; }
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0 || (ranked.length > 1 && ranked[0][1] === ranked[1][1])) {
    return { category: 'OTHER', confidence: 0, advisory: true, method: 'keyword-v1' };
  }
  return { category: ranked[0][0], confidence: Number((ranked[0][1] / total).toFixed(2)), advisory: true, method: 'keyword-v1' };
}

/* ----------------------------------------------------------------- messages */

const CAT_LABEL = {
  en: { WATER: 'Water', ROAD: 'Road', GARBAGE: 'Garbage', STREETLIGHT: 'Streetlight', DRAIN: 'Drain', OTHER: 'Other' },
  'hi-Latn': { WATER: 'Pani', ROAD: 'Sadak', GARBAGE: 'Kachra', STREETLIGHT: 'Streetlight', DRAIN: 'Naali', OTHER: 'Anya' },
};
const STATUS_LABEL = {
  en: { RECEIVED: 'Received', ASSIGNED: 'Assigned', IN_PROGRESS: 'In progress', RESOLVED: 'Resolved', CLOSED: 'Closed', REJECTED: 'Rejected' },
  'hi-Latn': { RECEIVED: 'Praapt', ASSIGNED: 'Saunpa gaya', IN_PROGRESS: 'Chal raha hai', RESOLVED: 'Hal hua', CLOSED: 'Band', REJECTED: 'Asweekrit' },
};

export const MESSAGES = Object.freeze({
  en: {
    consent: () => 'Civic Help Setu. We use your number only to log complaints and show status. Details are never sent by SMS.\n1 Agree\n2 Decline',
    consentSms: () => 'Civic Help Setu uses your number only to log complaints and show status. Reply AGREE to continue, STOP to leave.',
    bye: () => 'Thank you. Goodbye.',
    declined: () => 'No problem. Nothing was saved. You can use your ward office instead.',
    main: () => 'Civic Help Setu\n1 New complaint\n2 Complaint status\n3 Language\n4 Help\n0 Exit',
    category: () => 'Complaint type\n1 Water\n2 Road\n3 Garbage\n4 Streetlight\n5 Drain\n6 Other\n0 Back',
    ward: () => 'Enter ward number (digits only). 0 to go back.',
    wardBad: () => 'Ward number not recognised. Enter digits only, or 0 to go back.',
    note: () => 'Describe the problem in a few words. Do not type phone, Aadhaar or other IDs. 0 to skip.',
    noteBad: () => 'Please remove phone numbers, IDs or emails and try again. 0 to skip.',
    confirm: (p) => `Submit? ${p.category}, ward ${p.ward}.\n1 Yes, submit\n2 Cancel`,
    cancelled: () => 'Cancelled. Nothing was submitted.',
    verifySent: () => 'A code was sent by SMS. Enter the code to continue. 0 to cancel.',
    verifyBad: (p) => `Wrong or expired code. ${p.left} tries left. 0 to cancel.`,
    verifyOk: () => 'Number verified. Send your request again if needed.',
    verifyNeedSms: () => 'Code sent. Reply VERIFY <code> to continue.',
    verifyBadSms: (p) => `Wrong or expired code. ${p.left} tries left.`,
    locked: () => 'Too many wrong codes. Try again later or visit your ward office.',
    submitted: (p) => `Complaint received. Ref ${p.ref}. Keep this ref. Status may take time to update.`,
    submitFailed: (p) => `Could not submit now. Nothing was filed. ${p.help}`,
    statusPick: (p) => `Your refs\n${p.lines}\nEnter number or ref. 0 to go back.`,
    statusNone: () => 'No refs found for this number. File a complaint first, or visit your ward office.',
    statusAsk: () => 'Enter your complaint ref. 0 to go back.',
    status: (p) => `Ref ${p.ref}: ${p.label} (as of ${p.asOf}).${p.stale ? ' May be out of date.' : ''}${p.appeal ? ' Appeal open.' : ''}`,
    statusUnavailable: () => 'Status unavailable right now. Not a final answer. Try later or visit your ward office.',
    statusNotLinked: () => 'Ref not found for this number.',
    langPick: () => 'Language\n1 English\n2 Hindi (Roman)\n0 Back',
    langSet: () => 'Language set to English.',
    help: (p) => `Help: dial to file or check a complaint. SMS: COMPLAINT, STATUS, APPEAL, LANG, STOP. ${p.help}`,
    stopped: () => 'Your data was deleted and consent withdrawn. Send AGREE to start again.',
    rateLimited: (p) => `Too many requests. Try again in ${p.minutes} min.`,
    invalid: () => 'Option not recognised.',
    needConsent: () => 'Please agree first. Reply AGREE.',
    smsDraft: (p) => `Draft ${p.id}: ${p.category}, ward ${p.ward}. Reply YES to submit, NO to cancel, CATEGORY 1-6 to change.`,
    smsNoDraft: () => 'No draft to confirm. Send COMPLAINT <ward> <text>.',
    smsUsage: () => 'Send COMPLAINT <ward> <text>, STATUS <ref>, APPEAL <ref> <reason>, HELP or STOP.',
    appealOpen: (p) => `Appeal ${p.id} recorded for ref ${p.ref}. A person will review it.`,
    appealDup: () => 'An appeal is already open for that ref.',
    inbox: (p) => `Update on ${p.id}: ${p.decision}. ${p.reason}`,
    cancelledDraft: () => 'Draft cancelled.',
    catChanged: (p) => `Category set to ${p.category}. Reply YES to submit.`,
  },
  'hi-Latn': {
    consent: () => 'Civic Help Setu. Hum aapka number sirf shikayat darj karne aur sthiti dikhane ke liye use karte hain. SMS me vivaran nahi bheja jata.\n1 Sahmat\n2 Mana',
    consentSms: () => 'Civic Help Setu aapka number sirf shikayat darj karne aur sthiti dikhane ke liye use karta hai. Jaari rakhne ke liye AGREE bhejein, chhodne ke liye STOP.',
    bye: () => 'Dhanyavaad. Namaste.',
    declined: () => 'Theek hai. Kuch save nahi hua. Aap ward karyalay ja sakte hain.',
    main: () => 'Civic Help Setu\n1 Nayi shikayat\n2 Shikayat sthiti\n3 Bhasha\n4 Madad\n0 Bahar',
    category: () => 'Shikayat prakar\n1 Pani\n2 Sadak\n3 Kachra\n4 Streetlight\n5 Naali\n6 Anya\n0 Peeche',
    ward: () => 'Ward number likhein (sirf ank). Peeche jane ke liye 0.',
    wardBad: () => 'Ward number galat hai. Sirf ank likhein ya 0 dabayein.',
    note: () => 'Samasya kuch shabdon me likhein. Phone, Aadhaar ya ID na likhein. Chhodne ke liye 0.',
    noteBad: () => 'Phone number, ID ya email hata kar phir likhein. Chhodne ke liye 0.',
    confirm: (p) => `Jama karein? ${p.category}, ward ${p.ward}.\n1 Haan\n2 Radd`,
    cancelled: () => 'Radd kiya. Kuch jama nahi hua.',
    verifySent: () => 'SMS se code bheja gaya. Code likhein. Radd ke liye 0.',
    verifyBad: (p) => `Code galat ya purana hai. ${p.left} mauke bache. Radd ke liye 0.`,
    verifyOk: () => 'Number satyapit. Zarurat ho to anurodh phir bhejein.',
    verifyNeedSms: () => 'Code bheja gaya. VERIFY <code> bhejein.',
    verifyBadSms: (p) => `Code galat ya purana hai. ${p.left} mauke bache.`,
    locked: () => 'Bahut galat code. Baad me koshish karein ya ward karyalay jayein.',
    submitted: (p) => `Shikayat praapt. Ref ${p.ref}. Ye ref sambhal kar rakhein. Sthiti badalne me samay lag sakta hai.`,
    submitFailed: (p) => `Abhi jama nahi ho saka. Kuch darj nahi hua. ${p.help}`,
    statusPick: (p) => `Aapke ref\n${p.lines}\nNumber ya ref likhein. Peeche ke liye 0.`,
    statusNone: () => 'Is number ke liye koi ref nahi. Pehle shikayat darj karein ya ward karyalay jayein.',
    statusAsk: () => 'Shikayat ref likhein. Peeche ke liye 0.',
    status: (p) => `Ref ${p.ref}: ${p.label} (${p.asOf} tak).${p.stale ? ' Puraani ho sakti hai.' : ''}${p.appeal ? ' Appeal khuli hai.' : ''}`,
    statusUnavailable: () => 'Sthiti abhi uplabdh nahi. Ye antim jawab nahi hai. Baad me koshish karein ya ward karyalay jayein.',
    statusNotLinked: () => 'Is number ke liye ref nahi mila.',
    langPick: () => 'Bhasha\n1 English\n2 Hindi (Roman)\n0 Peeche',
    langSet: () => 'Bhasha Hindi (Roman) set hui.',
    help: (p) => `Madad: shikayat ya sthiti ke liye dial karein. SMS: COMPLAINT, STATUS, APPEAL, LANG, STOP. ${p.help}`,
    stopped: () => 'Aapka data mita diya gaya aur sahmati vapas li gayi. Dobara shuru karne ke liye AGREE bhejein.',
    rateLimited: (p) => `Bahut anurodh. ${p.minutes} min baad koshish karein.`,
    invalid: () => 'Vikalp samajh nahi aaya.',
    needConsent: () => 'Pehle sahmati dein. AGREE bhejein.',
    smsDraft: (p) => `Draft ${p.id}: ${p.category}, ward ${p.ward}. Jama karne ke liye YES, radd ke liye NO, badalne ke liye CATEGORY 1-6.`,
    smsNoDraft: () => 'Pushti ke liye draft nahi. COMPLAINT <ward> <text> bhejein.',
    smsUsage: () => 'COMPLAINT <ward> <text>, STATUS <ref>, APPEAL <ref> <karan>, HELP ya STOP bhejein.',
    appealOpen: (p) => `Appeal ${p.id} ref ${p.ref} ke liye darj. Koi vyakti jaanch karega.`,
    appealDup: () => 'Is ref par appeal pehle se khuli hai.',
    inbox: (p) => `${p.id} par update: ${p.decision}. ${p.reason}`,
    cancelledDraft: () => 'Draft radd.',
    catChanged: (p) => `Prakar ${p.category} set. Jama karne ke liye YES.`,
  },
});

/* ---------------------------------------------------------------- the engine */

function validateConfig(config) {
  const issues = [];
  if (typeof config.secret !== 'string' || config.secret.length < 16) issues.push('secret must be a string of at least 16 characters');
  for (const k of ['ussdSessionTtlMs', 'tokenTtlMs', 'verifiedTtlMs', 'tokenMaxAttempts', 'lockoutFailures', 'lockoutMs', 'draftTtlMs',
    'receiptRetentionMs', 'reviewRetentionMs', 'auditRetentionMs', 'statusStaleAfterMs', 'reviewSlaMs', 'idempotencyWindowMs',
    'maxNoteChars', 'maxReasonChars', 'maxInputChars', 'maxTrackedKeys', 'submitAttempts']) {
    if (!Number.isInteger(config[k]) || config[k] <= 0) issues.push(`${k} must be a positive integer`);
  }
  for (const [name, r] of Object.entries(config.rateLimits)) {
    if (!r || !Number.isInteger(r.limit) || r.limit <= 0 || !Number.isInteger(r.windowMs) || r.windowMs <= 0) issues.push(`rateLimits.${name} invalid`);
  }
  if (config.wardCodes !== null && !(Array.isArray(config.wardCodes) && config.wardCodes.every((w) => /^\d{1,3}$/.test(w)))) issues.push('wardCodes must be null or an array of 1-3 digit strings');
  if (typeof config.offlineHelpText !== 'string' || !/^[\x20-\x7E]{1,80}$/.test(config.offlineHelpText)) issues.push('offlineHelpText must be 1-80 ASCII characters');
  return issues;
}

function defaultRandomInt(max) {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error('No secure random source; inject randomInt');
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do { c.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % max;
}

/**
 * @param {object} options
 * @param {string} options.secret pepper for pseudonymous keys and token hashes (min 16 chars)
 * @param {{submit:Function}} options.complaintSink async submit(payload, {idempotencyKey}) -> {ref}
 * @param {{getStatus:Function}} options.statusProvider async getStatus(ref) -> {status, updatedAt}|null
 * @param {Function} [options.now] clock, ms since epoch
 * @param {Function} [options.randomInt] randomInt(max) -> integer in [0, max)
 * @param {Function} [options.sleep] async sleep(ms) used between submit retries
 */
export function createUssdSmsGateway(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}), rateLimits: { ...DEFAULT_CONFIG.rateLimits, ...((options.config || {}).rateLimits || {}) }, secret: options.secret };
  const issues = validateConfig(config);
  if (!options.complaintSink || typeof options.complaintSink.submit !== 'function') issues.push('complaintSink.submit is required');
  if (!options.statusProvider || typeof options.statusProvider.getStatus !== 'function') issues.push('statusProvider.getStatus is required');
  if (issues.length) throw new GatewayConfigError(issues);

  const now = options.now || (() => Date.now());
  const randomInt = options.randomInt || defaultRandomInt;
  const sleep = options.sleep || (async () => {});
  const { complaintSink, statusProvider } = options;

  const subscribers = new Map();
  const sessions = new Map();
  const limiterLog = new Map();
  const lockouts = new Map();
  const failureLog = new Map();
  const idempotency = new Map();
  const reviews = new Map();
  const auditLog = [];
  const counters = new Map();
  let reviewSeq = 0;
  let draftSeq = 0;
  let auditSeq = 0;

  const keyFor = (msisdn) => hmacSha256Hex(config.secret, `subscriber|${msisdn}`);
  const short = (key) => key.slice(0, 12);
  const bump = (name, n = 1) => counters.set(name, (counters.get(name) || 0) + n);

  /* --- audit: append-only hash chain, pseudonymous, enumerated details only --- */
  function audit(type, subKey, channel, outcome, detail = {}) {
    const safe = {};
    for (const [k, v] of Object.entries(detail)) {
      if (typeof v === 'number' || typeof v === 'boolean') safe[k] = v;
      else if (typeof v === 'string' && v.length <= 40 && !containsPii(v)) safe[k] = v;
    }
    const prevHash = auditLog.length ? auditLog[auditLog.length - 1].hash : 'GENESIS';
    auditSeq += 1;
    const entry = { seq: auditSeq, at: now(), type, subject: subKey ? short(subKey) : null, channel: channel || null, outcome, detail: safe, prevHash };
    entry.hash = sha256Hex(JSON.stringify([entry.seq, entry.at, entry.type, entry.subject, entry.channel, entry.outcome, entry.detail, entry.prevHash]));
    auditLog.push(entry);
    bump(`audit.${type}`);
    return entry;
  }

  function verifyAuditChain() {
    let prev = 'GENESIS';
    for (let i = 0; i < auditLog.length; i += 1) {
      const e = auditLog[i];
      if (i === 0) prev = e.prevHash; // the first retained entry may follow purged entries
      const expect = sha256Hex(JSON.stringify([e.seq, e.at, e.type, e.subject, e.channel, e.outcome, e.detail, e.prevHash]));
      if (e.prevHash !== prev || e.hash !== expect) return { valid: false, brokenAt: e.seq };
      prev = e.hash;
    }
    return { valid: true, brokenAt: null, length: auditLog.length };
  }

  /* --- rate limiting: sliding-window log, bounded memory --- */
  function rateCheck(scope, id, rule) {
    const t = now();
    const k = `${scope}|${id}`;
    const arr = (limiterLog.get(k) || []).filter((x) => x > t - rule.windowMs);
    if (arr.length >= rule.limit) {
      limiterLog.set(k, arr);
      bump(`ratelimit.${scope}`);
      return { allowed: false, retryAfterMs: arr[0] + rule.windowMs - t };
    }
    arr.push(t);
    limiterLog.set(k, arr);
    if (limiterLog.size > config.maxTrackedKeys) {
      for (const [key, v] of limiterLog) {
        if (v.length === 0 || v[v.length - 1] <= t - 86400000) limiterLog.delete(key);
        if (limiterLog.size <= config.maxTrackedKeys) break;
      }
      while (limiterLog.size > config.maxTrackedKeys) limiterLog.delete(limiterLog.keys().next().value);
    }
    return { allowed: true, retryAfterMs: 0 };
  }

  const limited = (lang, r) => MESSAGES[lang].rateLimited({ minutes: Math.max(1, Math.ceil(r.retryAfterMs / 60000)) });

  /* --- subscriber record (created only after consent) --- */
  const getSub = (key) => subscribers.get(key) || null;

  function createSub(key, lang) {
    const t = now();
    const s = { key, lang, consent: { textVersion: CONSENT_TEXT_VERSION, at: t, purposes: ['COMPLAINT_INTAKE', 'STATUS_LOOKUP'] }, verifiedUntil: 0, token: null, draft: null, receipts: [], inbox: [], pendingStatusRef: null, createdAt: t };
    subscribers.set(key, s);
    audit('CONSENT_GRANTED', key, null, 'OK', { textVersion: CONSENT_TEXT_VERSION });
    return s;
  }

  function eraseSubscriber(key, reason) {
    subscribers.delete(key);
    for (const [id, sess] of sessions) if (sess.key === key) sessions.delete(id);
    for (const k of [...limiterLog.keys()]) if (k.endsWith(`|${key}`)) limiterLog.delete(k);
    lockouts.delete(key);
    failureLog.delete(key);
    for (const [ik, v] of idempotency) if (v.key === key) idempotency.delete(ik);
    for (const r of reviews.values()) if (r.subscriberKey === key) { r.subscriberKey = 'erased'; r.reason = '[erased]'; }
    audit('SUBSCRIBER_ERASED', key, null, 'OK', { reason });
  }

  /* --- verification tokens --- */
  function issueToken(sub, channel) {
    const r = rateCheck('tokenIssue', sub.key, config.rateLimits.tokenIssue);
    if (!r.allowed) return { ok: false, rate: r };
    if ((lockouts.get(sub.key) || 0) > now()) return { ok: false, locked: true };
    let code = '';
    for (let i = 0; i < 6; i += 1) code += String(randomInt(10));
    sub.token = { hash: hmacSha256Hex(config.secret, `token|${sub.key}|${code}`), expiresAt: now() + config.tokenTtlMs, attempts: 0 };
    audit('TOKEN_ISSUED', sub.key, channel, 'OK');
    return { ok: true, code };
  }

  function checkToken(sub, input, channel) {
    if ((lockouts.get(sub.key) || 0) > now()) return { ok: false, locked: true, left: 0 };
    const tok = sub.token;
    if (!tok || tok.expiresAt <= now()) { sub.token = null; audit('TOKEN_CHECK', sub.key, channel, 'EXPIRED'); return { ok: false, left: 0 }; }
    tok.attempts += 1;
    const supplied = hmacSha256Hex(config.secret, `token|${sub.key}|${String(input).trim()}`);
    if (/^\d{6}$/.test(String(input).trim()) && constantTimeEqual(supplied, tok.hash)) {
      sub.token = null;
      sub.verifiedUntil = now() + config.verifiedTtlMs;
      audit('TOKEN_CHECK', sub.key, channel, 'VERIFIED');
      return { ok: true };
    }
    const t = now();
    const recent = (failureLog.get(sub.key) || []).filter((x) => x > t - config.lockoutMs);
    recent.push(t);
    failureLog.set(sub.key, recent);
    const left = Math.max(0, config.tokenMaxAttempts - tok.attempts);
    if (left === 0) sub.token = null;
    audit('TOKEN_CHECK', sub.key, channel, 'WRONG', { attempts: tok.attempts });
    if (recent.length >= config.lockoutFailures) {
      lockouts.set(sub.key, t + config.lockoutMs);
      sub.token = null;
      audit('LOCKOUT', sub.key, channel, 'LOCKED');
      return { ok: false, locked: true, left: 0 };
    }
    return { ok: false, left };
  }

  const isVerified = (sub) => sub.verifiedUntil > now();

  /* --- complaint submission, status, reviews --- */
  const wardOk = (w) => /^\d{1,3}$/.test(w) && (config.wardCodes === null || config.wardCodes.includes(w));

  function newDraft(sub, { category, ward, note, channel, suggestion }) {
    draftSeq += 1;
    sub.draft = { id: `D${String(draftSeq).padStart(4, '0')}`, category, ward, note, channel, confirmed: false, suggestion: suggestion || null, createdAt: now() };
    return sub.draft;
  }

  function draftLive(sub) {
    if (sub.draft && now() - sub.draft.createdAt > config.draftTtlMs) sub.draft = null;
    return sub.draft;
  }

  /** A confirmation only counts for a short time, so an old YES cannot be replayed by a later VERIFY. */
  function draftReady(sub) {
    const d = draftLive(sub);
    return Boolean(d && d.confirmed && now() - d.confirmedAt <= config.tokenTtlMs);
  }

  async function submitDraft(sub, channel) {
    const draft = draftLive(sub);
    if (!draftReady(sub) || !isVerified(sub)) return { ok: false, reason: 'NOT_READY' };
    const r = rateCheck('submitPerDay', sub.key, config.rateLimits.submitPerDay);
    if (!r.allowed) return { ok: false, reason: 'RATE', rate: r };
    const idemKey = hmacSha256Hex(config.secret, `idem|${sub.key}|${draft.category}|${draft.ward}|${draft.note}`);
    const prior = idempotency.get(idemKey);
    if (prior && now() - prior.at < config.idempotencyWindowMs) {
      bump('submit.idempotentReplay');
      audit('SUBMIT', sub.key, channel, 'IDEMPOTENT_REPLAY');
      sub.draft = null;
      return { ok: true, ref: prior.ref, replay: true };
    }
    const payload = { schema: SCHEMA_VERSION, category: draft.category, wardCode: draft.ward, note: draft.note, language: sub.lang, channel, contactToken: short(sub.key), userConfirmed: true, verified: true, categorySuggestedByModel: Boolean(draft.suggestion) };
    for (let attempt = 1; attempt <= config.submitAttempts; attempt += 1) {
      try {
        const res = await complaintSink.submit({ ...payload }, { idempotencyKey: idemKey });
        if (res && isValidRef(res.ref)) {
          sub.receipts.push({ ref: res.ref, at: now(), category: draft.category });
          if (sub.receipts.length > 10) sub.receipts.shift();
          idempotency.set(idemKey, { ref: res.ref, at: now(), key: sub.key });
          sub.draft = null;
          bump('submit.ok');
          audit('SUBMIT', sub.key, channel, 'OK', { attempts: attempt });
          return { ok: true, ref: res.ref };
        }
        // a reply without a valid ref counts as a failed attempt
      } catch {
        // network or sink error: retry with backoff
      }
      if (attempt < config.submitAttempts) await sleep(Math.min(2000, 100 * 2 ** (attempt - 1)));
    }
    bump('submit.failed');
    audit('SUBMIT', sub.key, channel, 'FAILED', { attempts: config.submitAttempts });
    return { ok: false, reason: 'SINK' };
  }

  async function lookupStatus(sub, refInput, channel) {
    const ref = String(refInput || '').trim().toUpperCase();
    const r = rateCheck('statusPerHour', sub.key, config.rateLimits.statusPerHour);
    if (!r.allowed) return { kind: 'RATE', rate: r };
    if (!isValidRef(ref) || !sub.receipts.some((x) => x.ref === ref)) {
      audit('STATUS', sub.key, channel, 'NOT_LINKED');
      return { kind: 'NOT_LINKED' };
    }
    let rec;
    try { rec = await statusProvider.getStatus(ref); } catch { rec = null; }
    if (!rec || !OFFICIAL_STATUSES.includes(rec.status) || !Number.isFinite(Date.parse(rec.updatedAt))) {
      bump('status.unavailable');
      audit('STATUS', sub.key, channel, 'UNAVAILABLE');
      return { kind: 'UNAVAILABLE' };
    }
    const updated = Date.parse(rec.updatedAt);
    const appeal = [...reviews.values()].some((v) => v.ref === ref && v.subscriberKey === sub.key && v.status === 'OPEN');
    audit('STATUS', sub.key, channel, 'OK', { status: rec.status });
    return { kind: 'OK', ref, status: rec.status, asOf: new Date(updated).toISOString().slice(0, 10), stale: now() - updated > config.statusStaleAfterMs, appeal };
  }

  function openReview(sub, type, refInput, reasonInput, channel) {
    const ref = String(refInput || '').trim().toUpperCase();
    if (!isValidRef(ref) || !sub.receipts.some((x) => x.ref === ref)) return { ok: false, reason: 'NOT_LINKED' };
    const reason = sanitizeText(reasonInput, config.maxReasonChars);
    if (!reason || containsPii(reason)) return { ok: false, reason: 'BAD_REASON' };
    if ([...reviews.values()].some((v) => v.ref === ref && v.subscriberKey === sub.key && v.status === 'OPEN' && v.type === type)) return { ok: false, reason: 'DUPLICATE' };
    const r = rateCheck('reviewPerDay', sub.key, config.rateLimits.reviewPerDay);
    if (!r.allowed) return { ok: false, reason: 'RATE', rate: r };
    reviewSeq += 1;
    const id = `RV-${String(reviewSeq).padStart(6, '0')}`;
    const t = now();
    reviews.set(id, { id, type, ref, subscriberKey: sub.key, reason, status: 'OPEN', createdAt: t, dueAt: t + config.reviewSlaMs, history: [{ at: t, event: 'OPENED' }] });
    audit('REVIEW_OPENED', sub.key, channel, 'OK', { type, id });
    return { ok: true, id };
  }

  function drainInbox(sub, lang) {
    if (!sub.inbox.length) return '';
    const items = sub.inbox.splice(0, 2);
    return `${items.map((i) => MESSAGES[lang].inbox(i)).join(' ')} `;
  }

  /* ------------------------------------------------------------------ USSD */
  const pruneSessions = () => {
    const t = now();
    for (const [id, s] of sessions) if (t - s.lastAt > config.ussdSessionTtlMs) sessions.delete(id);
  };

  const screen = (text, end = false) => {
    const safe = text.length > USSD_MAX_CHARS ? `${text.slice(0, USSD_MAX_CHARS - 3)}...` : text;
    return { text: safe, endSession: end, schema: SCHEMA_VERSION };
  };

  async function handleUssd({ sessionId, msisdn: rawMsisdn, input = '' } = {}) {
    bump('ussd.requests');
    if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(sessionId)) { bump('ussd.rejected'); return screen(MESSAGES.en.invalid(), true); }
    const msisdn = normalizeMsisdn(rawMsisdn);
    if (!msisdn) { bump('ussd.rejected'); return screen(MESSAGES.en.invalid(), true); }
    const key = keyFor(msisdn);
    const g = rateCheck('global', 'all', config.rateLimits.globalPerMin);
    if (!g.allowed) return screen(limited('en', g), true);
    const rl = rateCheck('ussdPerMin', key, config.rateLimits.ussdPerMin);
    if (!rl.allowed) return screen(limited('en', rl), true);
    pruneSessions();
    const txt = sanitizeText(input, config.maxInputChars);
    let sess = sessions.get(sessionId);
    if (sess && sess.key !== key) { sessions.delete(sessionId); sess = null; }
    const sub = getSub(key);
    const lang = (sub && sub.lang) || (sess && sess.lang) || 'en';
    const M = MESSAGES[lang];
    if (!sess) {
      sess = { key, state: 'START', lang, lastAt: now(), data: {} };
      sessions.set(sessionId, sess);
    }
    sess.lastAt = now();
    const go = (state, text, end = false) => { sess.state = state; if (end) sessions.delete(sessionId); return screen(text, end); };
    const back = () => go('MAIN', M.main());

    if (sess.state === 'START') {
      if (!sub) return go('CONSENT', M.consent());
      return go('MAIN', drainInbox(sub, lang) + M.main());
    }
    if (sess.state === 'CONSENT') {
      if (txt === '1') {
        createSub(key, lang);
        audit('CONSENT_CHANNEL', key, 'ussd', 'OK');
        return go('MAIN', M.main());
      }
      if (txt === '2') { audit('CONSENT_DECLINED', key, 'ussd', 'OK'); return go('END', M.declined(), true); }
      return go('CONSENT', `${M.invalid()}\n${M.consent()}`);
    }
    if (!sub) return go('CONSENT', M.consent());

    switch (sess.state) {
      case 'MAIN':
        if (txt === '1') return go('CAT', M.category());
        if (txt === '2') {
          if (!sub.receipts.length) return go('MAIN', `${M.statusNone()}\n${M.main()}`);
          if (!isVerified(sub)) return startUssdVerify(sub, sess, M, 'STATUS', go);
          return go('STATUS_PICK', M.statusPick({ lines: sub.receipts.slice(-3).map((r, i) => `${i + 1} ${r.ref}`).join('\n') }));
        }
        if (txt === '3') return go('LANG', M.langPick());
        if (txt === '4') return go('MAIN', `${M.help({ help: config.offlineHelpText })}\n${M.main()}`);
        if (txt === '0') return go('END', M.bye(), true);
        return go('MAIN', `${M.invalid()}\n${M.main()}`);
      case 'LANG':
        if (txt === '0') return back();
        if (txt === '1' || txt === '2') {
          sub.lang = txt === '1' ? 'en' : 'hi-Latn';
          sess.lang = sub.lang;
          audit('LANG_SET', key, 'ussd', 'OK', { lang: sub.lang });
          return go('MAIN', `${MESSAGES[sub.lang].langSet()}\n${MESSAGES[sub.lang].main()}`);
        }
        return go('LANG', `${M.invalid()}\n${M.langPick()}`);
      case 'CAT': {
        if (txt === '0') return back();
        const idx = Number(txt);
        if (!/^[1-6]$/.test(txt)) return go('CAT', `${M.invalid()}\n${M.category()}`);
        sess.data.category = CATEGORIES[idx - 1];
        return go('WARD', M.ward());
      }
      case 'WARD':
        if (txt === '0') return back();
        if (!wardOk(txt)) return go('WARD', M.wardBad());
        sess.data.ward = txt;
        return go('NOTE', M.note());
      case 'NOTE': {
        let note = '';
        if (txt !== '0') {
          note = sanitizeText(txt, config.maxNoteChars);
          if (!note || containsPii(txt)) return go('NOTE', M.noteBad());
        }
        newDraft(sub, { category: sess.data.category, ward: sess.data.ward, note, channel: 'ussd' });
        return go('CONFIRM', M.confirm({ category: CAT_LABEL[lang][sess.data.category], ward: sess.data.ward }));
      }
      case 'CONFIRM': {
        if (txt === '2') { sub.draft = null; audit('DRAFT_CANCELLED', key, 'ussd', 'OK'); return go('END', M.cancelled(), true); }
        if (txt !== '1') return go('CONFIRM', `${M.invalid()}\n${M.confirm({ category: CAT_LABEL[lang][sub.draft?.category || 'OTHER'], ward: sub.draft?.ward || '' })}`);
        const d = draftLive(sub);
        if (!d) return go('END', M.cancelled(), true);
        d.confirmed = true;
        d.confirmedAt = now();
        audit('DRAFT_CONFIRMED', key, 'ussd', 'OK');
        if (!isVerified(sub)) return startUssdVerify(sub, sess, M, 'SUBMIT', go);
        return finishUssdSubmit(sub, M, go);
      }
      case 'VERIFY': {
        if (txt === '0') { if (sub.draft) sub.draft.confirmed = false; return go('END', M.cancelled(), true); }
        const res = checkToken(sub, txt, 'ussd');
        if (res.locked) return go('END', M.locked(), true);
        if (!res.ok) {
          if (res.left === 0) return go('END', M.verifyBad({ left: 0 }), true);
          return go('VERIFY', M.verifyBad({ left: res.left }));
        }
        if (sess.data.after === 'SUBMIT') return finishUssdSubmit(sub, M, go);
        return go('STATUS_PICK', M.statusPick({ lines: sub.receipts.slice(-3).map((r, i) => `${i + 1} ${r.ref}`).join('\n') }));
      }
      case 'STATUS_PICK': {
        if (txt === '0') return back();
        const recent = sub.receipts.slice(-3);
        const ref = /^[1-3]$/.test(txt) && recent[Number(txt) - 1] ? recent[Number(txt) - 1].ref : txt.toUpperCase();
        const res = await lookupStatus(sub, ref, 'ussd');
        return go('END', renderStatus(res, M, lang), true);
      }
      default:
        return back();
    }
  }

  function startUssdVerify(sub, sess, M, after, go) {
    const t = issueToken(sub, 'ussd');
    if (!t.ok) return go('END', t.locked ? M.locked() : limited(sub.lang, t.rate), true);
    sess.data.after = after;
    return { ...go('VERIFY', M.verifySent()), outbox: [{ purpose: 'VERIFICATION_CODE', body: `Civic Help Setu code ${t.code}. Valid ${Math.round(config.tokenTtlMs / 60000)} min. Do not share.` }] };
  }

  async function finishUssdSubmit(sub, M, go) {
    const res = await submitDraft(sub, 'ussd');
    if (res.ok) return go('END', M.submitted({ ref: res.ref }), true);
    if (res.reason === 'RATE') return go('END', limited(sub.lang, res.rate), true);
    return go('END', M.submitFailed({ help: config.offlineHelpText }), true);
  }

  function renderStatus(res, M, lang) {
    if (res.kind === 'RATE') return limited(lang, res.rate);
    if (res.kind === 'NOT_LINKED') return M.statusNotLinked();
    if (res.kind === 'UNAVAILABLE') return M.statusUnavailable();
    return M.status({ ref: res.ref, label: STATUS_LABEL[lang][res.status], asOf: res.asOf, stale: res.stale, appeal: res.appeal });
  }

  /* ------------------------------------------------------------------- SMS */
  const reply = (to, body, extra = {}) => {
    const text = body.length > SMS_MAX_CHARS ? `${body.slice(0, SMS_MAX_CHARS - 3)}...` : body;
    return { to, body: text, ...extra };
  };

  async function handleSms({ msisdn: rawMsisdn, text = '', messageId } = {}) {
    bump('sms.requests');
    const msisdn = normalizeMsisdn(rawMsisdn);
    if (!msisdn) { bump('sms.rejected'); return { replies: [], rejected: 'BAD_MSISDN' }; }
    const key = keyFor(msisdn);
    const g = rateCheck('global', 'all', config.rateLimits.globalPerMin);
    if (!g.allowed) return { replies: [], rejected: 'GLOBAL_RATE' };
    const rl = rateCheck('smsPerMin', key, config.rateLimits.smsPerMin);
    if (!rl.allowed) return { replies: [reply(msisdn, limited('en', rl))], rejected: 'RATE' };
    if (typeof messageId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(messageId)) {
      const dk = `msg|${messageId}`;
      if (idempotency.has(dk)) { bump('sms.duplicate'); return { replies: [], duplicate: true }; }
      idempotency.set(dk, { at: now(), key, ref: null });
      while (idempotency.size > config.maxTrackedKeys) idempotency.delete(idempotency.keys().next().value);
    }
    const clean = sanitizeText(text, config.maxInputChars);
    const [cmdRaw = '', ...rest] = clean.split(' ');
    const cmd = cmdRaw.toUpperCase();
    const arg = rest.join(' ');
    let sub = getSub(key);
    const lang = sub ? sub.lang : 'en';
    const M = MESSAGES[lang];
    const out = (body, extra) => ({ replies: [reply(msisdn, body, extra)] });

    if (cmd === 'STOP') {
      if (sub) eraseSubscriber(key, 'user_stop'); else audit('STOP_NO_RECORD', key, 'sms', 'OK');
      return out(MESSAGES.en.stopped());
    }
    if (cmd === 'HELP') return out(M.help({ help: config.offlineHelpText }));
    if (cmd === 'AGREE') {
      if (!sub) sub = createSub(key, 'en');
      return out(`${MESSAGES[sub.lang].smsUsage()}`);
    }
    if (!sub) return out(MESSAGES.en.consentSms());

    const prefix = drainInbox(sub, lang);
    const say = (body, extra) => out(prefix + body, extra);

    switch (cmd) {
      case 'LANG': {
        const v = arg.toUpperCase();
        if (v !== 'EN' && v !== 'HI') return say(M.smsUsage());
        sub.lang = v === 'EN' ? 'en' : 'hi-Latn';
        audit('LANG_SET', key, 'sms', 'OK', { lang: sub.lang });
        return say(MESSAGES[sub.lang].langSet());
      }
      case 'COMPLAINT': {
        const [ward = '', ...words] = arg.split(' ');
        if (!wardOk(ward)) return say(M.wardBad());
        const noteRaw = words.join(' ');
        if (containsPii(noteRaw)) return say(M.noteBad());
        const note = sanitizeText(noteRaw, config.maxNoteChars);
        const sug = suggestCategory(note);
        const d = newDraft(sub, { category: sug.category, ward, note, channel: 'sms', suggestion: sug });
        audit('DRAFT_CREATED', key, 'sms', 'OK', { suggested: sug.category, confidence: sug.confidence });
        return say(M.smsDraft({ id: d.id, category: CAT_LABEL[lang][d.category], ward: d.ward }));
      }
      case 'CATEGORY': {
        const d = draftLive(sub);
        if (!d) return say(M.smsNoDraft());
        if (!/^[1-6]$/.test(arg)) return say(M.invalid());
        d.category = CATEGORIES[Number(arg) - 1];
        d.suggestion = null;
        d.confirmed = false;
        return say(M.catChanged({ category: CAT_LABEL[lang][d.category] }));
      }
      case 'NO':
      case 'CANCEL':
        if (sub.draft) { sub.draft = null; audit('DRAFT_CANCELLED', key, 'sms', 'OK'); }
        return say(M.cancelledDraft());
      case 'YES': {
        const d = draftLive(sub);
        if (!d) return say(M.smsNoDraft());
        d.confirmed = true;
        d.confirmedAt = now();
        audit('DRAFT_CONFIRMED', key, 'sms', 'OK');
        if (isVerified(sub)) return smsFinishSubmit(sub, M, say);
        return smsStartVerify(sub, M, say);
      }
      case 'STATUS': {
        const ref = arg.split(' ')[0] || (sub.receipts.length ? sub.receipts[sub.receipts.length - 1].ref : '');
        if (!ref) return say(M.statusNone());
        if (!isVerified(sub)) { sub.pendingStatusRef = ref; return smsStartVerify(sub, M, say); }
        return say(renderStatus(await lookupStatus(sub, ref, 'sms'), M, lang));
      }
      case 'VERIFY': {
        const res = checkToken(sub, arg.split(' ')[0] || '', 'sms');
        if (res.locked) return say(M.locked());
        if (!res.ok) return say(M.verifyBadSms({ left: res.left }));
        if (draftReady(sub)) return smsFinishSubmit(sub, M, say);
        if (sub.pendingStatusRef) {
          const ref = sub.pendingStatusRef;
          sub.pendingStatusRef = null;
          return say(renderStatus(await lookupStatus(sub, ref, 'sms'), M, lang));
        }
        return say(M.verifyOk());
      }
      case 'APPEAL':
      case 'CORRECT': {
        if (!isVerified(sub)) return smsStartVerify(sub, M, say);
        const [ref = '', ...why] = arg.split(' ');
        const res = openReview(sub, cmd === 'APPEAL' ? 'APPEAL' : 'CORRECTION', ref, why.join(' '), 'sms');
        if (res.ok) return say(M.appealOpen({ id: res.id, ref: ref.toUpperCase() }));
        if (res.reason === 'DUPLICATE') return say(M.appealDup());
        if (res.reason === 'RATE') return say(limited(lang, res.rate));
        return say(res.reason === 'NOT_LINKED' ? M.statusNotLinked() : M.noteBad());
      }
      default:
        audit('SMS_UNKNOWN', key, 'sms', 'OK');
        return say(M.smsUsage());
    }
  }

  function smsStartVerify(sub, M, say) {
    const t = issueToken(sub, 'sms');
    if (!t.ok) return say(t.locked ? M.locked() : limited(sub.lang, t.rate));
    return say(`Civic Help Setu code ${t.code}. Reply VERIFY ${t.code} to continue. Valid ${Math.round(config.tokenTtlMs / 60000)} min. Do not share.`, { purpose: 'VERIFICATION_CODE' });
  }

  async function smsFinishSubmit(sub, M, say) {
    const res = await submitDraft(sub, 'sms');
    if (res.ok) return say(M.submitted({ ref: res.ref }));
    if (res.reason === 'RATE') return say(limited(sub.lang, res.rate));
    return say(M.submitFailed({ help: config.offlineHelpText }));
  }

  /* ------------------------------------------------- human review workflow */
  const canReview = (actor) => actor && (actor.role === 'operator' || actor.role === 'supervisor') && typeof actor.id === 'string' && actor.id.length > 0;

  function listReviews(actor, { status } = {}) {
    if (!canReview(actor) && !(actor && actor.role === 'auditor')) return { ok: false, error: 'FORBIDDEN' };
    const t = now();
    const items = [...reviews.values()].filter((r) => !status || r.status === status).map((r) => ({
      id: r.id, type: r.type, ref: r.ref, status: r.status, createdAt: r.createdAt, dueAt: r.dueAt, overdue: r.status === 'OPEN' && r.dueAt < t,
      reason: actor.role === 'auditor' ? '[hidden]' : r.reason, subject: r.subscriberKey === 'erased' ? 'erased' : short(r.subscriberKey),
    }));
    return { ok: true, items };
  }

  function resolveReview(actor, id, { decision, note } = {}) {
    if (!canReview(actor)) { audit('REVIEW_RESOLVE', null, null, 'FORBIDDEN'); return { ok: false, error: 'FORBIDDEN' }; }
    const r = reviews.get(id);
    if (!r) return { ok: false, error: 'NOT_FOUND' };
    if (r.status !== 'OPEN') return { ok: false, error: 'ALREADY_RESOLVED' };
    if (!REVIEW_DECISIONS.includes(decision)) return { ok: false, error: 'BAD_DECISION' };
    const text = sanitizeText(note, config.maxReasonChars);
    if (!text || containsPii(text)) return { ok: false, error: 'NOTE_REQUIRED' };
    // A decision to override an official outcome needs a supervisor; the gateway itself never edits official state.
    if (decision === 'CORRECTED' && actor.role !== 'supervisor') return { ok: false, error: 'SUPERVISOR_REQUIRED' };
    const t = now();
    r.status = 'RESOLVED';
    r.decision = decision;
    r.history.push({ at: t, event: 'RESOLVED', by: actor.id, decision });
    const sub = subscribers.get(r.subscriberKey);
    if (sub) sub.inbox.push({ id: r.id, decision, reason: text });
    audit('REVIEW_RESOLVED', r.subscriberKey === 'erased' ? null : r.subscriberKey, null, 'OK', { id, decision, role: actor.role });
    return { ok: true, id, decision };
  }

  /* ------------------------------------------------------- retention, ops */
  function purgeExpired() {
    const t = now();
    let removed = 0;
    for (const [id, s] of sessions) if (t - s.lastAt > config.ussdSessionTtlMs) { sessions.delete(id); removed += 1; }
    for (const sub of subscribers.values()) {
      if (sub.draft && t - sub.draft.createdAt > config.draftTtlMs) { sub.draft = null; removed += 1; }
      if (sub.token && sub.token.expiresAt <= t) { sub.token = null; removed += 1; }
      const before = sub.receipts.length;
      sub.receipts = sub.receipts.filter((r) => t - r.at <= config.receiptRetentionMs);
      removed += before - sub.receipts.length;
    }
    for (const [id, r] of reviews) if (r.status === 'RESOLVED' && t - r.createdAt > config.reviewRetentionMs) { reviews.delete(id); removed += 1; }
    for (const [k, v] of idempotency) if (t - v.at > config.idempotencyWindowMs * 6) { idempotency.delete(k); removed += 1; }
    for (const [k, v] of limiterLog) if (v.length === 0 || v[v.length - 1] <= t - 86400000) limiterLog.delete(k);
    for (const [k, v] of lockouts) if (v <= t) lockouts.delete(k);
    while (auditLog.length && t - auditLog[0].at > config.auditRetentionMs) { auditLog.shift(); removed += 1; }
    audit('PURGE', null, null, 'OK', { removed });
    return { removed };
  }

  function eraseByMsisdn(rawMsisdn) {
    const msisdn = normalizeMsisdn(rawMsisdn);
    if (!msisdn) return { ok: false, error: 'BAD_MSISDN' };
    const key = keyFor(msisdn);
    const existed = subscribers.has(key);
    eraseSubscriber(key, 'erase_request');
    return { ok: true, existed };
  }

  function exportAudit(actor) {
    if (!actor || (actor.role !== 'auditor' && actor.role !== 'supervisor')) return { ok: false, error: 'FORBIDDEN' };
    return { ok: true, entries: auditLog.map((e) => ({ ...e, detail: { ...e.detail } })), chain: verifyAuditChain() };
  }

  const getMetrics = () => ({ schema: SCHEMA_VERSION, counters: Object.fromEntries([...counters].sort()), gauges: { subscribers: subscribers.size, sessions: sessions.size, openReviews: [...reviews.values()].filter((r) => r.status === 'OPEN').length, auditEntries: auditLog.length, trackedRateKeys: limiterLog.size } });

  const hasSubscriber = (rawMsisdn) => { const m = normalizeMsisdn(rawMsisdn); return Boolean(m && subscribers.has(keyFor(m))); };

  return { handleUssd, handleSms, listReviews, resolveReview, purgeExpired, eraseByMsisdn, exportAudit, verifyAuditChain, getMetrics, hasSubscriber, config: Object.freeze({ ...config, secret: '[redacted]' }), version: SERVICE_VERSION, schema: SCHEMA_VERSION };
}
