/**
 * Duplicate and Near-Duplicate Civic-Service Detection Service (#397, #1953)
 *
 * Compares civic service directory records using stable identifiers and
 * multi-field similarity (title, department, jurisdiction, description, official URLs).
 *
 * Safety & Governance:
 * - Surfaces duplicate candidates side-by-side with similarity reasons, identifier
 *   warnings, and key field comparisons.
 * - NEVER deletes or merges records automatically without explicit human confirmation.
 * - Preserves source attribution, official references, and archived alias records on merge.
 * - Persists review decisions (PENDING, CONFIRMED_DUPLICATE, MARKED_DISTINCT, MERGED).
 */

export const DUPLICATE_STORAGE_KEY = 'civicbridge_duplicate_review_states';
export const DEFAULT_SIMILARITY_THRESHOLD = 0.60;

export const REVIEW_STATUS = {
  PENDING: 'PENDING',
  CONFIRMED_DUPLICATE: 'CONFIRMED_DUPLICATE',
  MARKED_DISTINCT: 'MARKED_DISTINCT',
  MERGED: 'MERGED',
};

export const STABLE_IDENTIFIER_FIELDS = Object.freeze([
  'id',
  'serviceCode',
  'code',
  'externalId',
  'registryId',
  'canonicalId',
  'sourceRecordId',
]);

let inMemoryStore = {};

const getStorage = () => {
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
};

const STOP_WORDS = new Set([
  'and', 'or', 'the', 'of', 'in', 'for', 'to', 'a', 'an', 'at', 'by', 'is', 'on', 'with', 'from', 'as',
]);

const GENERIC_SERVICE_TOKENS = new Set([
  'certificate', 'certificates', 'card', 'cards', 'service', 'services', 'scheme', 'schemes',
  'yojana', 'application', 'apply', 'online', 'offline', 'portal', 'registration', 'issuance',
  'issue', 'renewal', 'renew', 'update', 'licence', 'license', 'permit', 'benefit', 'national',
  'state', 'government', 'govt', 'india', 'citizen', 'citizens', 'public', 'form',
]);

const hasNonEmptyString = (val) => typeof val === 'string' && val.trim().length > 0;

/**
 * Tokenize and normalize text into an array of lower-case distinct-ready words
 */
export const tokenize = (text) => {
  if (!text || typeof text !== 'string') return [];
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
};

/**
 * Calculate Jaccard similarity between two token arrays
 */
export const calculateTokenOverlap = (tokensA, tokensB) => {
  if (!tokensA.length && !tokensB.length) return 1.0;
  if (!tokensA.length || !tokensB.length) return 0.0;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let intersection = 0;

  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }

  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : Number((intersection / union).toFixed(3));
};

/**
 * Calculate Levenshtein distance-based string similarity
 */
export const calculateStringSimilarity = (strA, strB) => {
  if (!strA && !strB) return 1.0;
  if (!strA || !strB) return 0.0;

  const s1 = strA.trim().toLowerCase();
  const s2 = strB.trim().toLowerCase();
  if (s1 === s2) return 1.0;

  const len1 = s1.length;
  const len2 = s2.length;
  const maxLen = Math.max(len1, len2);
  if (maxLen === 0) return 1.0;

  const matrix = Array.from({ length: len1 + 1 }, () => new Array(len2 + 1).fill(0));

  for (let i = 0; i <= len1; i++) matrix[i][0] = i;
  for (let j = 0; j <= len2; j++) matrix[0][j] = j;

  for (let i = 1; i <= len1; i++) {
    for (let j = 1; j <= len2; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }

  const distance = matrix[len1][len2];
  return Number((1 - distance / maxLen).toFixed(3));
};

export const normalizeUrlForComparison = (rawUrl) => {
  if (!hasNonEmptyString(rawUrl)) return '';
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '') || '';
    const query = parsed.search || '';
    return `${host}${path}${query}`.toLowerCase();
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '');
  }
};

/**
 * Clean and compare official URLs
 */
export const compareUrls = (urlA, urlB) => {
  if (!urlA || !urlB) return 0.0;
  try {
    const parsedA = new URL(urlA);
    const parsedB = new URL(urlB);
    const hostA = parsedA.hostname.toLowerCase().replace(/^www\./, '');
    const hostB = parsedB.hostname.toLowerCase().replace(/^www\./, '');
    const pathA = parsedA.pathname.replace(/\/+$/, '') || '/';
    const pathB = parsedB.pathname.replace(/\/+$/, '') || '/';

    if (hostA === hostB) {
      if (pathA === pathB && parsedA.search === parsedB.search) return 1.0;
      return 0.7; // Same domain/portal
    }
    return 0.0;
  } catch {
    return normalizeUrlForComparison(urlA) === normalizeUrlForComparison(urlB) ? 1.0 : 0.0;
  }
};

export const extractTitleText = (service) => {
  if (!service || typeof service !== 'object') return '';
  return hasNonEmptyString(service.title)
    ? service.title.trim()
    : hasNonEmptyString(service.name)
      ? service.name.trim()
      : '';
};

export const extractDescriptionText = (service) => {
  if (!service || typeof service !== 'object') return '';
  return (
    (hasNonEmptyString(service.description) && service.description.trim()) ||
    (hasNonEmptyString(service.shortDescription) && service.shortDescription.trim()) ||
    (hasNonEmptyString(service.summary) && service.summary.trim()) ||
    ''
  );
};

export const extractJurisdictionText = (service) => {
  if (!service || typeof service !== 'object') return 'National';
  const rawJur = service.jurisdiction;
  if (hasNonEmptyString(rawJur)) return rawJur.trim();
  if (rawJur && typeof rawJur === 'object') {
    if (String(rawJur.level || '').toLowerCase() === 'national') return 'National';
    const parts = [
      ...(Array.isArray(rawJur.states) ? rawJur.states : []),
      ...(Array.isArray(rawJur.districts) ? rawJur.districts : []),
      ...(hasNonEmptyString(rawJur.localBody) ? [rawJur.localBody.trim()] : []),
    ].filter(hasNonEmptyString);
    if (parts.length > 0) return parts.join(', ');
    if (hasNonEmptyString(rawJur.level)) return rawJur.level.trim();
  }
  if (hasNonEmptyString(service.state)) return service.state.trim();
  return 'National';
};

export const extractOfficialUrls = (service) => {
  if (!service || typeof service !== 'object') return [];
  const urls = [];
  const seen = new Set();
  const pushUrl = (u) => {
    if (!hasNonEmptyString(u)) return;
    const norm = normalizeUrlForComparison(u);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    urls.push(u.trim());
  };

  pushUrl(service.officialUrl);
  pushUrl(service.applyUrl);
  pushUrl(service.url);
  pushUrl(service.portalUrl);
  if (Array.isArray(service.officialSources)) {
    for (const src of service.officialSources) {
      if (src && typeof src === 'object') pushUrl(src.url);
    }
  }
  pushUrl(service.sourceUrl);
  return urls;
};

const compareUrlLists = (urlsA, urlsB) => {
  if (!urlsA.length || !urlsB.length) return 0.0;
  let best = 0.0;
  for (const a of urlsA) {
    for (const b of urlsB) {
      const score = compareUrls(a, b);
      if (score > best) best = score;
      if (best === 1.0) return 1.0;
    }
  }
  return best;
};

const normalizeSlug = (val) =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

/**
 * Extract normalized stable identifiers from a directory record
 */
export const extractStableIdentifiers = (service) => {
  if (!service || typeof service !== 'object') return {};
  const ids = {};
  for (const field of STABLE_IDENTIFIER_FIELDS) {
    if (hasNonEmptyString(service[field])) {
      ids[field] = service[field].trim().toLowerCase();
    }
  }
  if (hasNonEmptyString(service.slug)) {
    ids.slug = normalizeSlug(service.slug);
  } else if (ids.id) {
    ids.slug = normalizeSlug(ids.id);
  }
  return ids;
};

/**
 * Detect missing key identifiers on a record so reviewers are warned
 */
export const detectMissingIdentifiers = (service) => {
  const missing = [];
  if (!service || typeof service !== 'object') return ['id', 'officialUrl'];
  if (!hasNonEmptyString(service.id)) missing.push('id');
  const hasAnyExternalOrCode = Boolean(
    hasNonEmptyString(service.serviceCode) ||
    hasNonEmptyString(service.code) ||
    hasNonEmptyString(service.externalId) ||
    hasNonEmptyString(service.registryId) ||
    hasNonEmptyString(service.canonicalId) ||
    hasNonEmptyString(service.sourceRecordId)
  );
  if (missing.includes('id') && !hasAnyExternalOrCode) {
    missing.push('stableCode');
  }
  if (extractOfficialUrls(service).length === 0) {
    missing.push('officialUrl');
  }
  return missing;
};

/**
 * Compare stable identifiers between two directory records
 */
export const compareStableIdentifiers = (serviceA, serviceB) => {
  const idsA = extractStableIdentifiers(serviceA);
  const idsB = extractStableIdentifiers(serviceB);
  const matchedIdentifiers = [];

  for (const field of STABLE_IDENTIFIER_FIELDS) {
    if (idsA[field] && idsB[field] && idsA[field] === idsB[field]) {
      matchedIdentifiers.push(field);
    }
  }

  // Cross-match serviceCode <-> code if used inconsistently across imports
  const codeA = idsA.serviceCode || idsA.code;
  const codeB = idsB.serviceCode || idsB.code;
  if (codeA && codeB && codeA === codeB && !matchedIdentifiers.includes('serviceCode') && !matchedIdentifiers.includes('code')) {
    matchedIdentifiers.push('serviceCode');
  }

  // Normalized slug match when raw IDs differ only by separator/casing
  if (idsA.slug && idsB.slug && idsA.slug === idsB.slug && !matchedIdentifiers.includes('id')) {
    matchedIdentifiers.push('slug');
  }

  const missingA = detectMissingIdentifiers(serviceA);
  const missingB = detectMissingIdentifiers(serviceB);

  return {
    matchedIdentifiers,
    hasIdentifierMatch: matchedIdentifiers.length > 0,
    missingA,
    missingB,
    hasMissingIdentifier: missingA.includes('id') || missingB.includes('id'),
  };
};

/**
 * Compute multi-field and stable-identifier similarity between two service records
 */
export const computeServiceSimilarity = (serviceA, serviceB) => {
  if (!serviceA || !serviceB) {
    return {
      score: 0,
      confidenceLevel: 'LOW',
      matchBasis: 'none',
      matchedIdentifiers: [],
      missingIdentifiers: { serviceA: [], serviceB: [] },
      hasMissingIdentifier: false,
      matchedFields: [],
      differingFields: [],
      breakdown: {},
      reasons: [],
    };
  }

  const identifierAnalysis = compareStableIdentifiers(serviceA, serviceB);

  // 1. Title Similarity (Weight 40%)
  const titleA = extractTitleText(serviceA);
  const titleB = extractTitleText(serviceB);
  const titleTokensA = tokenize(titleA);
  const titleTokensB = tokenize(titleB);
  const titleOverlap = calculateTokenOverlap(titleTokensA, titleTokensB);
  const titleLev = calculateStringSimilarity(titleA, titleB);

  const distinctiveA = titleTokensA.filter((t) => !GENERIC_SERVICE_TOKENS.has(t));
  const distinctiveB = titleTokensB.filter((t) => !GENERIC_SERVICE_TOKENS.has(t));
  const distinctiveOverlap =
    distinctiveA.length > 0 && distinctiveB.length > 0
      ? calculateTokenOverlap(distinctiveA, distinctiveB)
      : titleOverlap;

  // Substring bonus only when both sides are non-empty and share distinctive tokens
  const isSubstring =
    Boolean(titleA && titleB) &&
    (titleA.toLowerCase().includes(titleB.toLowerCase()) ||
      titleB.toLowerCase().includes(titleA.toLowerCase()));

  let titleScore = Math.max(titleOverlap, titleLev, isSubstring ? 0.75 : 0.0);
  // Prevent false positives such as "Birth Certificate" vs "Death Certificate"
  // where Levenshtein is inflated by shared generic suffix ("Certificate")
  if (
    !identifierAnalysis.hasIdentifierMatch &&
    distinctiveA.length > 0 &&
    distinctiveB.length > 0 &&
    distinctiveOverlap === 0 &&
    !isSubstring
  ) {
    titleScore = Math.min(titleOverlap, 0.35);
  }

  // 2. Department Similarity (Weight 20%)
  const deptA = (serviceA.department || serviceA.dept || '').trim().toLowerCase();
  const deptB = (serviceB.department || serviceB.dept || '').trim().toLowerCase();
  let deptScore = 0.0;
  if (deptA && deptB) {
    if (deptA === deptB) deptScore = 1.0;
    else deptScore = calculateTokenOverlap(tokenize(deptA), tokenize(deptB));
  }

  // 3. Jurisdiction Match (Weight 15%)
  const jurA = extractJurisdictionText(serviceA).toLowerCase();
  const jurB = extractJurisdictionText(serviceB).toLowerCase();
  const jurScore = jurA === jurB ? 1.0 : 0.0;

  // 4. Description Similarity (Weight 15%)
  const descTokensA = tokenize(extractDescriptionText(serviceA));
  const descTokensB = tokenize(extractDescriptionText(serviceB));
  const descScore =
    descTokensA.length === 0 && descTokensB.length === 0
      ? 0.0
      : calculateTokenOverlap(descTokensA, descTokensB);

  // 5. Official URL / Sources Similarity (Weight 10%)
  const urlsA = extractOfficialUrls(serviceA);
  const urlsB = extractOfficialUrls(serviceB);
  const urlScore = compareUrlLists(urlsA, urlsB);

  // Weighted aggregate score
  let totalScore = Number(
    (
      titleScore * 0.40 +
      deptScore * 0.20 +
      jurScore * 0.15 +
      descScore * 0.15 +
      urlScore * 0.10
    ).toFixed(3)
  );

  // Analyze matched and differing fields
  const matchedFields = [];
  const differingFields = [];
  const reasons = [];

  if (identifierAnalysis.hasIdentifierMatch) {
    matchedFields.push('stableIdentifier');
    reasons.push(`Matching stable identifier (${identifierAnalysis.matchedIdentifiers.join(', ')})`);
    totalScore = Math.max(totalScore, identifierAnalysis.matchedIdentifiers.includes('id') ? 0.98 : 0.92);
  }

  if (titleScore >= 0.50) {
    matchedFields.push('title');
    reasons.push(titleScore === 1.0 ? 'Identical service title' : `Substantial title word overlap (${Math.round(titleScore * 100)}%)`);
  } else {
    differingFields.push('title');
  }

  if (deptScore >= 0.60) {
    matchedFields.push('department');
    reasons.push('Offered by the same or closely related governing department');
  } else if (deptA || deptB) {
    differingFields.push('department');
  }

  if (jurScore === 1.0) {
    matchedFields.push('jurisdiction');
    reasons.push(`Covers the same jurisdiction (${jurA.toUpperCase()})`);
  } else {
    differingFields.push('jurisdiction');
    reasons.push(`Differing jurisdictions: "${jurA}" vs "${jurB}"`);
  }

  if (urlScore >= 0.60) {
    matchedFields.push('officialUrl');
    reasons.push(urlScore === 1.0 ? 'Points to identical official application URL' : 'Shares official department domain');
  } else if (urlsA.length > 0 || urlsB.length > 0) {
    differingFields.push('officialUrl');
  }

  if (descScore >= 0.40) {
    matchedFields.push('description');
    reasons.push('Shared operational guidelines and description text');
  } else if (descTokensA.length > 0 || descTokensB.length > 0) {
    differingFields.push('description');
  }

  // False-positive guardrails (only when no stable identifier matched)
  if (!identifierAnalysis.hasIdentifierMatch) {
    if (jurScore === 0.0 && urlScore < 0.7) {
      totalScore = Math.min(totalScore, 0.54);
      reasons.push('Distinct jurisdictions and official portals reduce duplicate likelihood');
    }
    if (
      distinctiveA.length > 0 &&
      distinctiveB.length > 0 &&
      distinctiveOverlap === 0 &&
      !isSubstring
    ) {
      totalScore = Math.min(totalScore, 0.44);
      reasons.push('Distinct subject terms despite shared department or category words');
    }
  }

  if (identifierAnalysis.hasMissingIdentifier) {
    reasons.push('One or both records are missing a primary stable ID');
  }

  totalScore = Number(totalScore.toFixed(3));

  let confidenceLevel = 'LOW';
  if (totalScore >= 0.70) confidenceLevel = 'HIGH';
  else if (totalScore >= 0.45) confidenceLevel = 'MEDIUM';

  const hasFieldMatch = matchedFields.some((f) => f !== 'stableIdentifier');
  let matchBasis = 'field_similarity';
  if (identifierAnalysis.hasIdentifierMatch && hasFieldMatch) matchBasis = 'both';
  else if (identifierAnalysis.hasIdentifierMatch) matchBasis = 'stable_identifier';

  return {
    score: totalScore,
    confidenceLevel,
    matchBasis,
    matchedIdentifiers: identifierAnalysis.matchedIdentifiers,
    missingIdentifiers: {
      serviceA: identifierAnalysis.missingA,
      serviceB: identifierAnalysis.missingB,
    },
    hasMissingIdentifier: identifierAnalysis.hasMissingIdentifier,
    matchedFields,
    differingFields,
    breakdown: {
      title: titleScore,
      department: deptScore,
      jurisdiction: jurScore,
      description: descScore,
      officialUrl: urlScore,
    },
    reasons,
  };
};

/**
 * Generate a deterministic pair identifier for two services
 */
export const getPairId = (idA, idB) => {
  const safeA = hasNonEmptyString(idA) ? idA.trim() : 'missing-a';
  const safeB = hasNonEmptyString(idB) ? idB.trim() : 'missing-b';
  const [first, second] = [safeA, safeB].sort();
  return `${first}___${second}`;
};

export const getStableRecordKey = (service, index = 0) => {
  if (service && hasNonEmptyString(service.id)) return service.id.trim();
  if (service && hasNonEmptyString(service.serviceCode)) return `code:${service.serviceCode.trim()}`;
  if (service && hasNonEmptyString(service.externalId)) return `ext:${service.externalId.trim()}`;
  const slug = normalizeSlug(extractTitleText(service)) || 'untitled';
  return `missing-id:${index}:${slug}`;
};

const getCandidatePairId = (sA, idxA, sB, idxB) => {
  const keyA = getStableRecordKey(sA, idxA);
  const keyB = getStableRecordKey(sB, idxB);
  if (keyA === keyB) {
    return `${keyA}___${keyB}__dup_${idxA}_${idxB}`;
  }
  return getPairId(keyA, keyB);
};

/**
 * Build structured side-by-side field comparison for maintainer review
 */
export const buildFieldComparison = (serviceA, serviceB) => {
  const urlsA = extractOfficialUrls(serviceA);
  const urlsB = extractOfficialUrls(serviceB);
  const idsA = extractStableIdentifiers(serviceA);
  const idsB = extractStableIdentifiers(serviceB);
  const formatIds = (ids) =>
    Object.entries(ids)
      .filter(([k]) => k !== 'slug')
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ') || 'Missing identifier';

  const formatSources = (svc, urls) => {
    if (Array.isArray(svc?.officialSources) && svc.officialSources.length > 0) {
      return svc.officialSources
        .map((s) => `${s.name || 'Source'} (${s.url || 'no URL'})`)
        .join('; ');
    }
    return urls.join(', ') || 'None';
  };

  const rows = [
    { field: 'id', label: 'Record ID', valueA: serviceA?.id || 'Missing', valueB: serviceB?.id || 'Missing' },
    { field: 'stableIdentifiers', label: 'Stable Identifiers', valueA: formatIds(idsA), valueB: formatIds(idsB) },
    { field: 'title', label: 'Title / Name', valueA: extractTitleText(serviceA) || 'Untitled', valueB: extractTitleText(serviceB) || 'Untitled' },
    { field: 'category', label: 'Category', valueA: serviceA?.category || 'Unspecified', valueB: serviceB?.category || 'Unspecified' },
    { field: 'department', label: 'Department', valueA: serviceA?.department || serviceA?.dept || 'Not listed', valueB: serviceB?.department || serviceB?.dept || 'Not listed' },
    { field: 'jurisdiction', label: 'Jurisdiction', valueA: extractJurisdictionText(serviceA), valueB: extractJurisdictionText(serviceB) },
    { field: 'fees', label: 'Fees', valueA: serviceA?.fees || serviceA?.feeType || 'Not specified', valueB: serviceB?.fees || serviceB?.feeType || 'Not specified' },
    { field: 'processingTime', label: 'Processing Time', valueA: serviceA?.processingTime || 'Not specified', valueB: serviceB?.processingTime || 'Not specified' },
    { field: 'officialSources', label: 'Official Sources', valueA: formatSources(serviceA, urlsA), valueB: formatSources(serviceB, urlsB) },
    { field: 'attribution', label: 'Source Attribution', valueA: serviceA?.attribution || serviceA?.source || serviceA?.sourceUrl || 'Not recorded', valueB: serviceB?.attribution || serviceB?.source || serviceB?.sourceUrl || 'Not recorded' },
    { field: 'lastVerified', label: 'Last Verified', valueA: serviceA?.lastVerified || serviceA?.verifiedAt || 'Unverified', valueB: serviceB?.lastVerified || serviceB?.verifiedAt || 'Unverified' },
  ];

  return rows.map((row) => ({
    ...row,
    matches: String(row.valueA).trim().toLowerCase() === String(row.valueB).trim().toLowerCase(),
  }));
};

/**
 * Merge and deduplicate source attributions and references across two records
 */
export const mergeSourceAttributions = (primary = {}, secondary = {}) => {
  const sourceMap = new Map();

  const addSource = (entry, originId) => {
    if (!entry || !hasNonEmptyString(entry.url)) return;
    const norm = normalizeUrlForComparison(entry.url);
    if (!norm) return;
    const existing = sourceMap.get(norm);
    if (existing) {
      sourceMap.set(norm, {
        ...existing,
        name: existing.name || entry.name || 'Official Source',
        verified: Boolean(existing.verified || entry.verified),
        lastVerified: [existing.lastVerified, entry.lastVerified].filter(Boolean).sort().pop() || undefined,
        retainedFromIds: Array.from(new Set([...(existing.retainedFromIds || []), originId].filter(Boolean))),
      });
    } else {
      sourceMap.set(norm, {
        name: entry.name || 'Official Government Source',
        url: entry.url.trim(),
        verified: Boolean(entry.verified),
        ...(entry.lastVerified ? { lastVerified: entry.lastVerified } : {}),
        ...(originId ? { retainedFromIds: [originId] } : {}),
      });
    }
  };

  for (const [svc, origin] of [
    [primary, primary?.id],
    [secondary, secondary?.id],
  ]) {
    if (Array.isArray(svc?.officialSources)) {
      svc.officialSources.forEach((s) => addSource(s, origin));
    }
    if (hasNonEmptyString(svc?.officialUrl)) {
      addSource({ name: `${extractTitleText(svc) || 'Service'} Official Portal`, url: svc.officialUrl, verified: Boolean(svc.lastVerified) }, origin);
    }
    if (hasNonEmptyString(svc?.applyUrl)) {
      addSource({ name: 'Official Application URL', url: svc.applyUrl, verified: Boolean(svc.lastVerified) }, origin);
    }
    if (hasNonEmptyString(svc?.sourceUrl)) {
      addSource({ name: svc.attribution || svc.source || 'Official Source Reference', url: svc.sourceUrl, verified: Boolean(svc.lastVerified) }, origin);
    }
  }

  const officialSources = Array.from(sourceMap.values());

  const attributionEntries = [];
  const seenAttr = new Set();
  const pushAttribution = (svc) => {
    if (!svc || typeof svc !== 'object') return;
    const hasMeta =
      hasNonEmptyString(svc.attribution) ||
      hasNonEmptyString(svc.source) ||
      hasNonEmptyString(svc.sourceUrl) ||
      hasNonEmptyString(svc.license) ||
      hasNonEmptyString(svc.sourceTerms);
    if (!hasMeta) return;
    const item = {
      serviceId: svc.id || null,
      attribution: svc.attribution || svc.source || null,
      sourceUrl: svc.sourceUrl || svc.officialUrl || null,
      sourceTerms: svc.sourceTerms || null,
      license: svc.license || null,
      retrievalTimestamp: svc.retrievalTimestamp || svc.lastVerified || null,
    };
    const key = JSON.stringify([item.attribution, item.sourceUrl, item.license, item.sourceTerms]);
    if (!seenAttr.has(key)) {
      seenAttr.add(key);
      attributionEntries.push(item);
    }
  };

  pushAttribution(primary);
  if (Array.isArray(primary?.sourceAttributions)) {
    primary.sourceAttributions.forEach((entry) => {
      const key = JSON.stringify([entry.attribution, entry.sourceUrl, entry.license, entry.sourceTerms]);
      if (!seenAttr.has(key)) {
        seenAttr.add(key);
        attributionEntries.push(entry);
      }
    });
  }
  pushAttribution(secondary);
  if (Array.isArray(secondary?.sourceAttributions)) {
    secondary.sourceAttributions.forEach((entry) => {
      const key = JSON.stringify([entry.attribution, entry.sourceUrl, entry.license, entry.sourceTerms]);
      if (!seenAttr.has(key)) {
        seenAttr.add(key);
        attributionEntries.push(entry);
      }
    });
  }

  const mergedFromIds = Array.from(
    new Set([
      ...(Array.isArray(primary?.mergedFromIds) ? primary.mergedFromIds : []),
      ...(Array.isArray(secondary?.mergedFromIds) ? secondary.mergedFromIds : []),
      secondary?.id,
    ].filter(hasNonEmptyString))
  );

  const aliases = Array.from(
    new Set([
      ...(Array.isArray(primary?.aliases) ? primary.aliases : []),
      ...(Array.isArray(secondary?.aliases) ? secondary.aliases : []),
      secondary?.id,
      extractTitleText(secondary),
      secondary?.serviceCode,
      secondary?.externalId,
      secondary?.registryId,
    ].filter(hasNonEmptyString))
  );

  return {
    officialSources,
    sourceAttributions: attributionEntries,
    mergedFromIds,
    aliases,
  };
};

/**
 * Build a non-destructive merge preview showing the updated canonical record
 * and the archived (not deleted) secondary record with full attribution retained.
 */
export const buildMergePreview = (primary, secondary, options = {}) => {
  if (!primary || !secondary) {
    throw new Error('Both primary and secondary records are required to preview a merge.');
  }
  const mergedAt = options.mergedAt || new Date().toISOString();
  const preserved = mergeSourceAttributions(primary, secondary);

  const primaryTitle = extractTitleText(primary);
  const primaryDesc = extractDescriptionText(primary);
  const secondaryDesc = extractDescriptionText(secondary);
  const primaryUrls = extractOfficialUrls(primary);
  const secondaryUrls = extractOfficialUrls(secondary);

  const mergedAttributionText = [primary.attribution, secondary.attribution]
    .filter(hasNonEmptyString)
    .filter((v, idx, arr) => arr.indexOf(v) === idx)
    .join(' | ');

  const mergedRecord = {
    ...primary,
    ...(primary.name ? { name: primary.name } : primaryTitle ? { name: primaryTitle } : {}),
    ...(primary.title ? { title: primary.title } : {}),
    department: primary.department || secondary.department || '',
    category: primary.category || secondary.category || '',
    shortDescription: primary.shortDescription || primaryDesc || secondaryDesc || '',
    ...(primary.description || secondary.description
      ? { description: primary.description || secondary.description }
      : {}),
    fees: primary.fees || secondary.fees || '',
    processingTime: primary.processingTime || secondary.processingTime || '',
    officialUrl: primary.officialUrl || primaryUrls[0] || secondary.officialUrl || secondaryUrls[0] || '',
    sourceUrl: primary.sourceUrl || secondary.sourceUrl || '',
    ...(mergedAttributionText ? { attribution: mergedAttributionText } : {}),
    sourceTerms: primary.sourceTerms || secondary.sourceTerms || undefined,
    license: primary.license || secondary.license || undefined,
    lastVerified: [primary.lastVerified, secondary.lastVerified].filter(Boolean).sort().pop() || primary.lastVerified,
    officialSources: preserved.officialSources,
    sourceAttributions: preserved.sourceAttributions,
    mergedFromIds: preserved.mergedFromIds,
    aliases: preserved.aliases,
    mergedAt,
  };

  const secondaryArchivedRecord = {
    ...secondary,
    archived: true,
    archivedAt: mergedAt,
    mergedIntoId: primary.id || getStableRecordKey(primary, 0),
    mergeStatus: 'merged',
  };

  return {
    primaryId: primary.id || getStableRecordKey(primary, 0),
    secondaryId: secondary.id || getStableRecordKey(secondary, 1),
    mergedRecord,
    secondaryArchivedRecord,
    preservedSources: preserved.officialSources,
    preservedAttributions: preserved.sourceAttributions,
    mergedFromIds: preserved.mergedFromIds,
    aliases: preserved.aliases,
    deletedCount: 0,
  };
};

/**
 * Retrieve persisted admin review decisions from localStorage or memory store
 */
export const getReviewStates = () => {
  const storage = getStorage();
  if (storage) {
    try {
      const raw = storage.getItem(DUPLICATE_STORAGE_KEY);
      return raw ? JSON.parse(raw) : inMemoryStore;
    } catch {
      return inMemoryStore;
    }
  }
  return inMemoryStore;
};

/**
 * Update the review decision for a service pair
 */
export const setPairReviewStatus = (pairId, status, notes = '', reviewer = 'Administrator', extra = {}) => {
  const payload = {
    status,
    notes,
    reviewer,
    updatedAt: new Date().toISOString(),
    ...(extra && typeof extra === 'object' ? extra : {}),
  };

  inMemoryStore[pairId] = payload;
  const storage = getStorage();
  if (storage) {
    try {
      const existing = getReviewStates();
      const next = { ...(existing && typeof existing === 'object' ? existing : {}), [pairId]: payload };
      storage.setItem(DUPLICATE_STORAGE_KEY, JSON.stringify(next));
      inMemoryStore = next;
    } catch {
      // fallback to inMemoryStore
    }
  }
  return true;
};

/**
 * Clear all review states (testing or reset purposes)
 */
export const clearReviewStates = () => {
  inMemoryStore = {};
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(DUPLICATE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
};

/**
 * Detect duplicate candidate pairs across a list of services
 */
export const findDuplicateCandidates = (services = [], options = {}) => {
  const {
    threshold = DEFAULT_SIMILARITY_THRESHOLD,
    statusFilter = 'ALL',
    includeArchived = false,
  } = options;

  if (!Array.isArray(services) || services.length < 2) return [];

  const reviewStates = getReviewStates();
  const candidates = [];

  for (let i = 0; i < services.length; i++) {
    const sA = services[i];
    if (!sA || (!includeArchived && sA.archived === true)) continue;

    for (let j = i + 1; j < services.length; j++) {
      const sB = services[j];
      if (!sB || sA === sB || (!includeArchived && sB.archived === true)) continue;

      const similarity = computeServiceSimilarity(sA, sB);

      if (similarity.score >= threshold) {
        const pairId = getCandidatePairId(sA, i, sB, j);
        const review = reviewStates[pairId] || { status: REVIEW_STATUS.PENDING };

        if (statusFilter === 'ALL' || review.status === statusFilter) {
          candidates.push({
            pairId,
            serviceA: sA,
            serviceB: sB,
            similarity,
            fieldComparison: buildFieldComparison(sA, sB),
            reviewStatus: review.status,
            reviewNotes: review.notes || '',
            reviewedBy: review.reviewer || null,
            reviewedAt: review.updatedAt || null,
            mergedIntoId: review.mergedIntoId || null,
          });
        }
      }
    }
  }

  return candidates.sort((a, b) => b.similarity.score - a.similarity.score);
};
