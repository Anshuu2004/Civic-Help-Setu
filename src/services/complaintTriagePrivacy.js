/**
 * Privacy rules for the complaint triage workflow (#2752).
 *
 * The core service (multilingualComplaintTriageService.js, #2732) redacts e-mail
 * addresses, URLs, long numbers, handles and ID-like strings, and says itself that
 * names and addresses are not covered. This module runs the core redaction first and
 * then adds deterministic rules for:
 *   - names after an honorific (Mr, Mrs, Ms, Dr, Shri, Smt, Kumari and the Hindi
 *     forms), after "my name is" / "I am" (capitalised words only), and after
 *     relation markers (S/o, D/o, W/o, C/o, son of, ...);
 *   - house, flat, plot, door and shop numbers, "#12", six-digit PIN codes, numbered
 *     street addresses ("12 Station Road") and the Hindi "makaan number";
 *   - PAN, passport and vehicle registration numbers.
 *
 * Limits (also in docs/complaint-triage-workflow.md): the rules only know English and
 * Hindi markers. A name or address written without one of these markers is not found.
 * Nothing here is a language model; it is pattern matching and it over-redacts on
 * purpose when a marker is present. The page shows people the redacted text before
 * they send it, and the raw text is never stored.
 *
 * Non-Latin text is written as escapes, like the core service.
 */
import { DEFAULT_POLICY, redactText } from './multilingualComplaintTriageService.js';
import { validateRoutingZeroPii } from './grievanceDepartmentRoutingService.js';

/** "mr" -> "[Mm][Rr]": case-insensitive markers while name words stay case-sensitive. */
function ci(word) {
  return word.replace(/[a-z]/g, (c) => `[${c.toUpperCase()}${c}]`).replace(/ /g, '\\s+');
}

const CAP = "[A-Z][A-Za-z'-]*";
const ANY = "[A-Za-z][A-Za-z'-]*";
const HONORIFICS = ['mrs', 'mr', 'ms', 'miss', 'dr', 'shrimati', 'shri', 'shree', 'sri', 'smt', 'kumari'].map(ci).join('|');
const SELF = ['my name is', 'name is', 'named', 'i am', "i'm"].map(ci).join('|');
const RELATIONS = ['s/o', 'd/o', 'w/o', 'c/o', 'son of', 'daughter of', 'wife of', 'husband of'].map((w) => ci(w).replace(/\//g, '\\s?/\\s?')).join('|');
const ADDRESS_WORDS = ['house', 'h no', 'h.no', 'flat', 'plot', 'door', 'quarter', 'qtr', 'shop', 'bungalow', 'kothi'].map((w) => ci(w).replace(/\./g, '\\.?\\s?')).join('|');
const STREET_TYPES = ['Road', 'Rd', 'Street', 'St', 'Marg', 'Lane', 'Gali', 'Nagar', 'Colony', 'Avenue', 'Enclave', 'Vihar', 'Chowk', 'Bagh', 'Puram'].join('|');

const DEVA = '[\\u0900-\\u097F]';
const DEVA_WORD = `${DEVA}+`;
/** Hindi honorifics: shrimati, shri, sushri, dr (written as escapes). */
const HI_HONORIFICS = ['\\u0936\\u094d\\u0930\\u0940\\u092e\\u0924\\u0940', '\\u0936\\u094d\\u0930\\u0940', '\\u0938\\u0941\\u0936\\u094d\\u0930\\u0940', '\\u0921\\u0949\\.?'].join('|');
/** "mera naam" (my name). */
const HI_MY_NAME = '\\u092e\\u0947\\u0930\\u093e\\s+\\u0928\\u093e\\u092e';
/** "makaan" (house) followed by number / no. / sankhya. */
const HI_HOUSE = '\\u092e\\u0915\\u093e\\u0928\\s*(?:\\u0928\\u0902\\u092c\\u0930|\\u0928\\u0902\\.?|\\u0938\\u0902\\u0916\\u094d\\u092f\\u093e)?';
/** Short Hindi words that follow a name (postpositions, "is"); a name never swallows them. */
const HI_STOP = new Set(['के', 'की', 'का', 'ने', 'को', 'से', 'में', 'पर', 'है', 'हैं', 'और', 'जी']);

const NUMBER_PART = '[A-Za-z]?\\d+[A-Za-z]?(?:\\s*[/-]\\s*[A-Za-z]?\\d+[A-Za-z]?)*';

/** [kind, regex, replace]. `replace` gets the match and its groups. Order matters. */
export const EXTRA_REDACTIONS = Object.freeze([
  ['id_document', /\b[A-Z]{5}\d{4}[A-Z]\b/gi, () => '[id]'], // PAN
  ['id_document', /\b[A-PR-WY][1-9]\d\s?\d{4}[1-9]\b/gi, () => '[id]'], // passport
  // Vehicle registration (MH 12 AB 1234, DL 3C AB 1234): spaced form in capitals only
  // (so "on 12 Dec 2026" is kept), compact form in any case.
  ['id_document', /\b[A-Z]{2}[\s-]?\d{1,2}[A-Z]?[\s-]?[A-Z]{1,3}[\s-]?\d{4}\b/g, () => '[id]'],
  ['id_document', /\b[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{4}\b/gi, () => '[id]'],
  ['name', new RegExp(`\\b(?:${HONORIFICS})\\b\\.?\\s+${ANY}(?:\\s+${CAP}){0,2}`, 'g'), () => '[name]'],
  ['name', new RegExp(`\\b(${SELF})\\s+${CAP}(?:\\s+${CAP}){0,2}`, 'g'), (m, lead) => `${lead} [name]`],
  ['name', new RegExp(`\\b(${RELATIONS})\\s*[:.-]?\\s*${ANY}(?:\\s+${CAP}){0,2}`, 'g'), (m, lead) => `${lead} [name]`],
  ['name', new RegExp(`(?<!${DEVA})(?:${HI_HONORIFICS})\\s*(${DEVA_WORD})(?:\\s+(${DEVA_WORD}))?`, 'gu'), (m, first, second) => (second && HI_STOP.has(second) ? `[name] ${second}` : '[name]')],
  ['name', new RegExp(`(${HI_MY_NAME})\\s+(${DEVA_WORD})(?:\\s+(${DEVA_WORD}))?`, 'gu'), (m, lead, first, second) => `${lead} [name]${second ? (HI_STOP.has(second) ? ` ${second}` : '') : ''}`],
  ['address', new RegExp(`\\b(?:${ADDRESS_WORDS})\\b\\.?\\s*(?:${ci('no')}\\b\\.?|${ci('number')}\\b|#)?\\s*[:.-]?\\s*${NUMBER_PART}`, 'g'), () => '[address]'],
  ['address', new RegExp(`${HI_HOUSE}\\s*[:.-]?\\s*${NUMBER_PART}`, 'gu'), () => '[address]'],
  ['address', /#\s?\d+[A-Za-z]?(?:\s*[/-]\s*\d+[A-Za-z]?)*/g, () => '[address]'],
  ['address', new RegExp(`\\b\\d{1,4}[A-Za-z]?,?\\s+(?:${CAP}\\s+){1,3}(?:${STREET_TYPES})\\b`, 'g'), () => '[address]'],
  ['address', /(?<![\d[])[1-9]\d{2}\s?\d{3}(?!\d)/g, () => '[address]'], // six-digit PIN code
]);

const TOKEN_RE = /\[(?:email|url|number|handle|id|name|address)\]/g;

/**
 * Core redaction first, then the name, address and document rules above.
 * Returns `{ text, counts, redactedAny }` like the core's `redactText`.
 */
export function redactComplaintText(text, policy = DEFAULT_POLICY) {
  const core = redactText(String(text ?? ''), policy);
  let out = core.text;
  const counts = { ...core.counts };
  for (const [kind, re, replace] of EXTRA_REDACTIONS) {
    out = out.replace(re, (...args) => {
      counts[kind] = (counts[kind] || 0) + 1;
      return replace(...args);
    });
  }
  out = out.replace(/[ \t]{2,}/g, ' ').trim();
  return { text: out, counts, redactedAny: Object.keys(counts).length > 0 };
}

/**
 * The core's script detection only ignores its own tokens. Names and addresses are
 * handed to the core as `[id]`, so the letters of "[name]" never count as English
 * text and a model sees the same token it was trained with.
 */
export function toTriageText(redacted) {
  return String(redacted).replace(/\[(?:name|address)\]/g, '[id]');
}

/** Text with every redaction token removed, for length checks. */
export function withoutTokens(text) {
  return String(text).replace(TOKEN_RE, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Last check after redaction with the PII guard used by the grievance routing service
 * (Aadhaar, PAN, mobile, voter ID, passport, personal e-mail, secret-like tokens).
 * Anything it still finds is refused instead of stored.
 */
export function residualPersonalData(redacted) {
  const check = validateRoutingZeroPii({ text: redacted }, 'text');
  return check.valid ? [] : check.violations.map((v) => v.replace(/^text\.text: /, ''));
}

const PERSONAL_KEY_RE = /^(?:full_?name|first_?name|last_?name|name|citizen_?name|e-?mail|phone|mobile|contact|address|house|street|pin_?code|aadhaa?r|pan|voter_?id|passport|photo|image|picture|video|selfie|face|plate|vehicle|biometric|device_?id|gps|lat|lng|lon|latitude|longitude|location)$/i;

/** Keys in a request body that ask for personal data. The form never sends them. */
export function personalDataKeys(body) {
  const found = [];
  const walk = (node, path, depth) => {
    if (!node || typeof node !== 'object' || depth > 4) return;
    for (const [key, value] of Object.entries(node)) {
      const here = path ? `${path}.${key}` : key;
      if (PERSONAL_KEY_RE.test(key)) found.push(here);
      walk(value, here, depth + 1);
    }
  };
  walk(body, '', 0);
  return found;
}

/**
 * Redact a short note, reason or appeal ground written by a citizen or staff member.
 * Returns `{ text, counts, remaining }`; callers refuse the note when `remaining` is
 * not empty.
 */
export function redactNote(text, maxLength) {
  const red = redactComplaintText(String(text ?? '').slice(0, maxLength));
  return { text: red.text, counts: red.counts, remaining: residualPersonalData(red.text) };
}
