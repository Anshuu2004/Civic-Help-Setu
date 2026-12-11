/**
 * Validation for values that arrive through the address bar (/services?q=...&sort=..., /track?id=...).
 * Anyone can type or share a URL, so nothing read from it is trusted: free text is cleaned and
 * bounded, and every filter or sort key must be one the page knows. Unknown values fall back to the
 * default instead of breaking the page. Everything returned is plain text; render it as a React
 * child, never as HTML.
 */

export const MAX_SEARCH_LENGTH = 100;
export const MAX_ASSISTANT_QUERY_LENGTH = 500;
export const MAX_ID_LENGTH = 64;
export const MAX_ELIGIBILITY_LENGTH = 60;

export const SORT_KEYS = [
  'relevance',
  'popularity',
  'speed-asc',
  'name-asc',
  'name-desc',
  'difficulty-asc',
  'verified-desc',
  'verified-asc'
];

export const FILTER_OPTIONS = {
  mode: ['Online', 'Offline', 'Hybrid'],
  diff: ['Easy', 'Medium', 'Hard'],
  fee: ['Free', 'Paid'],
  speed: ['Fast', 'Urgent', 'Standard'],
};

// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/**
 * Cleans free text: removes control and invisible direction characters, collapses whitespace and
 * cuts to `max` characters (counted in whole characters, so a pair is never split). `trim: false`
 * keeps one space at either end, which a search box needs while the person is still typing.
 */
export const normalizeText = (value, max = MAX_SEARCH_LENGTH, { trim = true } = {}) => {
  if (typeof value !== 'string') return '';
  const cleaned = value.normalize('NFKC').replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ');
  const bounded = [...(trim ? cleaned.trim() : cleaned)].slice(0, max).join('');
  return trim ? bounded.trim() : bounded.trim() === '' ? '' : bounded;
};

/** Search text for the services page. Edges are kept so typing "birth " does not lose the space. */
export const normalizeSearchQuery = (value) => normalizeText(value, MAX_SEARCH_LENGTH, { trim: false });

/** Returns the matching allowed value (ignoring case), or `fallback` when there is none. */
export const pickAllowed = (value, allowed, fallback) => {
  if (typeof value !== 'string') return fallback;
  const wanted = value.trim().toLowerCase();
  const hit = allowed.find((option) => option.toLowerCase() === wanted);
  return hit ?? fallback;
};

/**
 * Reads and validates the filters of the services page.
 * @param {URLSearchParams} params
 * @param {{ categories?: string[], departments?: string[] }} known values that exist in the catalogue
 */
export const parseServiceFilters = (params, { categories = [], departments = [] } = {}) => ({
  searchQuery: normalizeSearchQuery(params.get('q')),
  category: pickAllowed(params.get('cat'), categories, 'All'),
  department: pickAllowed(params.get('dept'), departments, 'All'),
  mode: pickAllowed(params.get('mode'), FILTER_OPTIONS.mode, 'All'),
  // Free text matched against each guide's published eligibility lines.
  eligibility: normalizeText(params.get('elig'), MAX_ELIGIBILITY_LENGTH, { trim: false }),
  difficulty: pickAllowed(params.get('diff'), FILTER_OPTIONS.diff, 'All'),
  fee: pickAllowed(params.get('fee'), FILTER_OPTIONS.fee, 'All'),
  speed: pickAllowed(params.get('speed'), FILTER_OPTIONS.speed, 'All'),
  sortBy: pickAllowed(params.get('sort'), SORT_KEYS, 'relevance'),
});

/**
 * A service slug from the address bar (for example "ration-card"): letters, digits, dot, dash and
 * underscore only. Anything else means "not a usable slug" and returns ''.
 */
export const parseSlugParam = (value) => {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!text || text.length > MAX_ID_LENGTH) return '';
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(text) ? text : '';
};

/**
 * An application reference typed by the person (tracking page). References entered by hand have no
 * fixed format, so this only cleans and bounds the text instead of restricting the characters.
 */
export const parseReferenceParam = (value) => normalizeText(value, MAX_ID_LENGTH);

/** The assistant's ?q= text: cleaned and cut to a sensible length, '' when nothing is left. */
export const parseAssistantQuery = (value) => normalizeText(value, MAX_ASSISTANT_QUERY_LENGTH);

export const SHAREABLE_FILTER_KEYS = Object.freeze([
  'q',
  'cat',
  'dept',
  'mode',
  'diff',
  'fee',
  'speed',
  'sort',
  'state',
  'district'
]);

// Values that identify a person, a case or a session. Service names such as "Aadhaar update",
// "PAN card" or "password reset" are ordinary directory searches and must stay shareable, so a
// keyword only counts when a value follows it (#1964).
const SENSITIVE_SHARE_PATTERNS = [
  // Aadhaar-like 12-digit numbers, with or without spaces or dashes
  /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/,
  // PAN
  /\b[A-Z]{5}\d{4}[A-Z]\b/i,
  // Email address
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  // Indian mobile number, also written as 5 + 5 digits
  /\b(?:\+91[\s-]?)?[6-9]\d{9}\b/,
  /\b[6-9]\d{4}[\s-]\d{5}\b/,
  // Any other number of 8 or more digits, also with single spaces or dashes between them
  // (account, ration card or application numbers, or an Aadhaar number still being typed)
  /\d(?:[\s-]?\d){7,}/,
  // Bearer tokens and JWTs
  /\bbearer\s+[\w.~+/=-]{8,}/i,
  /\beyJ[\w-]{5,}\.[\w-]{5,}/,
  // A secret keyword followed by a value that contains a digit ("otp 4821", "token=ab12cd")
  /\b(?:token|session|auth|password|passwd|pwd|otp)\b\s*[:=#-]?\s*(?=[\w.~+/-]*\d)[\w.~+/-]{4,}/i,
  // A case or application reference followed by its number ("case #4455", "application no. 2024/17")
  /\b(?:case|application|applicant|reference|ref|acknowledgement|acknowledgment|ack|complaint|grievance|registration|reg)\s*(?:id|no\.?|num|number|#)\s*[:=#.-]?\s*[A-Z]*\d/i
];

export const isSensitiveShareText = (value) => {
  if (typeof value !== 'string' || !value.trim()) return false;
  return SENSITIVE_SHARE_PATTERNS.some((regex) => regex.test(value));
};

/**
 * Encodes only allowlisted, non-default, non-sensitive directory filter and sort
 * choices into URLSearchParams for sharing. Never serializes personal data,
 * free-text eligibility/case details (`elig`), or auth tokens.
 */
export const buildShareableFilterParams = (filters = {}, { categories = [], departments = [] } = {}) => {
  const params = new URLSearchParams();

  const rawQuery = normalizeText(filters.searchQuery ?? filters.q ?? '', MAX_SEARCH_LENGTH);
  if (rawQuery && !isSensitiveShareText(rawQuery)) {
    params.set('q', rawQuery);
  }

  const cat = categories.length > 0
    ? pickAllowed(filters.category ?? filters.cat, categories, 'All')
    : normalizeText(filters.category ?? filters.cat ?? '', 60);
  if (cat && cat !== 'All') params.set('cat', cat);

  const dept = departments.length > 0
    ? pickAllowed(filters.department ?? filters.dept, departments, 'All')
    : normalizeText(filters.department ?? filters.dept ?? '', 80);
  if (dept && dept !== 'All') params.set('dept', dept);

  const mode = pickAllowed(filters.mode, FILTER_OPTIONS.mode, 'All');
  if (mode !== 'All') params.set('mode', mode);

  const diff = pickAllowed(filters.difficulty ?? filters.diff, FILTER_OPTIONS.diff, 'All');
  if (diff !== 'All') params.set('diff', diff);

  const fee = pickAllowed(filters.fee, FILTER_OPTIONS.fee, 'All');
  if (fee !== 'All') params.set('fee', fee);

  const speed = pickAllowed(filters.speed, FILTER_OPTIONS.speed, 'All');
  if (speed !== 'All') params.set('speed', speed);

  const sort = pickAllowed(filters.sortBy ?? filters.sort, SORT_KEYS, 'relevance');
  if (sort !== 'relevance') params.set('sort', sort);

  const state = normalizeText(filters.state ?? '', 60);
  if (state && state !== 'All' && !isSensitiveShareText(state)) {
    params.set('state', state);
  }

  const district = normalizeText(filters.district ?? '', 60);
  if (district && district !== 'All' && !isSensitiveShareText(district)) {
    params.set('district', district);
  }

  return params;
};

/**
 * Which of the current choices a shared link leaves out, so the page can say so (#1964):
 * 'search' when the search text looks like personal details, 'eligibility' whenever there is
 * eligibility text (it can describe the person's own situation, so it is never shared).
 */
export const listOmittedShareFilters = (filters = {}) => {
  const omitted = [];
  const query = normalizeText(filters.searchQuery ?? filters.q ?? '', MAX_SEARCH_LENGTH);
  if (query && isSensitiveShareText(query)) omitted.push('search');
  const eligibility = normalizeText(filters.eligibility ?? filters.elig ?? '', MAX_ELIGIBILITY_LENGTH);
  if (eligibility) omitted.push('eligibility');
  return omitted;
};

export const buildShareableDirectoryUrl = (basePath = '/services', filters = {}, known = {}) => {
  const params = buildShareableFilterParams(filters, known);
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
};

export const decodeShareableDirectoryFilters = (input, known = {}) => {
  const params = input instanceof URLSearchParams ? input : new URLSearchParams(String(input || ''));
  const base = parseServiceFilters(params, known);
  const state = normalizeText(params.get('state') ?? '', 60) || 'All';
  const district = normalizeText(params.get('district') ?? '', 60) || 'All';
  return {
    ...base,
    state: isSensitiveShareText(state) ? 'All' : state,
    district: isSensitiveShareText(district) ? 'All' : district
  };
};
