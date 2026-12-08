import { getAllServices } from './serviceCatalog.js';
import { getApplicabilityDetails, getApplicabilityLabel } from './jurisdictionService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

const STORAGE_KEY = 'civic_compared_services';
export const MAX_COMPARE_LIMIT = 3;
export const MIN_COMPARE_RECORDS = 2;
export const NOT_AVAILABLE = 'Not available';
export const SOURCE_UNAVAILABLE = 'Source unavailable';
export const DATE_UNAVAILABLE = 'Last-verified date unavailable';
export const NON_ELIGIBILITY_NOTICE =
  'Side-by-side comparison highlights recorded differences only and does not declare or determine eligibility in any jurisdiction. Unavailable fields are not assumed identical — verify directly with official sources.';

const readIds = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeIds = (ids) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // storage unavailable: selection simply will not persist
  }
};

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

const text = (value) => {
  const cleaned = cleanText(value);
  return cleaned ? [cleaned] : [];
};

const list = (value) => {
  if (Array.isArray(value)) {
    return value.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim());
  }
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .filter((k) => typeof k === 'string' && k.trim())
      .map((k) => k.trim());
  }
  return [];
};

const extractEligibility = (value) => {
  if (Array.isArray(value)) {
    return value.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim());
  }
  if (value && typeof value === 'object' && typeof value.description === 'string' && value.description.trim()) {
    return [value.description.trim()];
  }
  return [];
};

const normalizeJurisdictionRecord = (service) => {
  if (!service || typeof service !== 'object') return null;
  const raw = service.jurisdiction;
  if (!raw) return null;

  if (typeof raw === 'string') {
    const cleaned = raw.trim();
    if (!cleaned || cleaned.toLowerCase() === 'unknown') return null;
    if (cleaned.toLowerCase() === 'national' || cleaned.toLowerCase() === 'all india') {
      return { ...service, jurisdiction: { level: 'national', states: [], districts: [], localBody: '' } };
    }
    return { ...service, jurisdiction: { level: 'state', states: [cleaned], districts: [], localBody: '' } };
  }

  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const states = Array.isArray(raw.states)
      ? raw.states
      : typeof raw.state === 'string' && raw.state.trim()
        ? [raw.state.trim()]
        : [];
    const districts = Array.isArray(raw.districts)
      ? raw.districts
      : typeof raw.district === 'string' && raw.district.trim()
        ? [raw.district.trim()]
        : [];
    return {
      ...service,
      jurisdiction: {
        level: raw.level,
        states,
        districts,
        localBody: raw.localBody || '',
      },
    };
  }

  return null;
};

/** Returns human-readable jurisdiction text, or [] when unverified/missing. */
export const extractJurisdictionValues = (service) => {
  const normalized = normalizeJurisdictionRecord(service);
  if (!normalized) return [];
  const details = getApplicabilityDetails(normalized);
  if (details.level === 'unknown') return [];
  const label = getApplicabilityLabel(normalized);
  return label ? [label] : [];
};

const extractFees = (service) => {
  if (!service || typeof service !== 'object') return [];
  const strFee = text(service.fees);
  if (strFee.length > 0) return strFee;
  const numericFee = service.fee !== undefined && service.fee !== null ? service.fee : service.feeInr;
  if (typeof numericFee === 'number' && Number.isFinite(numericFee)) {
    return [`₹${numericFee}`];
  }
  if (typeof numericFee === 'string' && numericFee.trim()) {
    return [numericFee.trim()];
  }
  return [];
};

const extractProcessingTime = (service) => {
  if (!service || typeof service !== 'object') return [];
  const strTime = text(service.processingTime);
  if (strTime.length > 0) return strTime;
  const legacyTime = text(service.timeRequired);
  if (legacyTime.length > 0) return legacyTime;
  const days = service.processingDays ?? service.statutoryDays;
  if (typeof days === 'number' && Number.isFinite(days)) {
    return [`${days} working days`];
  }
  if (typeof days === 'string' && days.trim()) {
    return [days.trim()];
  }
  return [];
};

const sources = (service) => {
  if (!service || typeof service !== 'object') return [];
  if (Array.isArray(service.officialSources)) {
    const names = service.officialSources.filter((s) => s && s.name).map((s) => s.name.trim()).filter(Boolean);
    if (names.length > 0) return names;
  }
  const fallbackTitle = cleanText(service.officialSourceTitle) || cleanText(service.sourceTitle);
  const fallbackUrl = safeHttpUrl(service.officialSourceUrl || service.officialUrl || service.sourceUrl);
  if (fallbackTitle) return [fallbackTitle];
  if (fallbackUrl) return [fallbackUrl];
  return [];
};

const extractLastVerified = (service) => {
  if (!service || typeof service !== 'object') return [];
  const date =
    cleanText(service.lastVerified) ||
    cleanText(service.lastVerifiedDate) ||
    cleanText(service.verificationDate);
  return date ? [date] : [];
};

const pickRecordSource = (service) => {
  if (!service || typeof service !== 'object') {
    return { sourceName: null, sourceUrl: '', verified: false, sourceLastVerified: null };
  }
  if (Array.isArray(service.officialSources) && service.officialSources.length > 0) {
    const valid = service.officialSources.filter((src) => src && (cleanText(src.name) || safeHttpUrl(src.url)));
    const preferred =
      valid.find((src) => src.verified !== false && cleanText(src.lastVerified || src.lastVerifiedDate)) ||
      valid.find((src) => src.verified !== false) ||
      valid[0];
    if (preferred) {
      return {
        sourceName: cleanText(preferred.name) || safeHttpUrl(preferred.url) || null,
        sourceUrl: safeHttpUrl(preferred.url),
        verified: preferred.verified !== false,
        sourceLastVerified: cleanText(preferred.lastVerified || preferred.lastVerifiedDate) || null,
      };
    }
  }
  const fallbackUrl = safeHttpUrl(service.officialSourceUrl || service.officialUrl || service.sourceUrl);
  const fallbackName = cleanText(service.officialSourceTitle || service.sourceTitle) || (fallbackUrl || null);
  return {
    sourceName: fallbackName,
    sourceUrl: fallbackUrl,
    verified: Boolean(fallbackName || fallbackUrl),
    sourceLastVerified: null,
  };
};

/**
 * Resolves source citation and last-verified date for a specific comparison field.
 * Checks `service.fieldSources[key]` / `service.provenance[key]` first, then falls
 * back to the record's verified official sources and record-level lastVerified date.
 * Missing provenance is explicitly flagged so callers never invent dates or sources.
 */
export const extractFieldProvenance = (service, fieldKey) => {
  if (!service || typeof service !== 'object') {
    return {
      sourceName: null,
      sourceUrl: '',
      verified: false,
      isSourceMissing: true,
      lastVerified: null,
      isDateMissing: true,
    };
  }

  const fieldMeta =
    (service.fieldSources && typeof service.fieldSources === 'object' && service.fieldSources[fieldKey]) ||
    (service.provenance && typeof service.provenance === 'object' && service.provenance[fieldKey]) ||
    null;

  const recordSource = pickRecordSource(service);
  const recordDate = extractLastVerified(service)[0] || null;

  let sourceName = recordSource.sourceName;
  let sourceUrl = recordSource.sourceUrl;
  let verified = recordSource.verified;
  let lastVerified = recordSource.sourceLastVerified || recordDate;

  if (fieldMeta && typeof fieldMeta === 'object') {
    const metaUrl = safeHttpUrl(fieldMeta.url || fieldMeta.sourceUrl);
    const metaName = cleanText(fieldMeta.name || fieldMeta.sourceName || fieldMeta.title);
    if (metaName || metaUrl) {
      sourceName = metaName || metaUrl;
      sourceUrl = metaUrl;
      verified = fieldMeta.verified !== false;
    }
    const metaDate = cleanText(fieldMeta.lastVerified || fieldMeta.lastVerifiedDate || fieldMeta.verifiedAt);
    if (metaDate) {
      lastVerified = metaDate;
    }
  }

  return {
    sourceName: sourceName || null,
    sourceUrl: sourceUrl || '',
    verified: Boolean(verified && (sourceName || sourceUrl)),
    isSourceMissing: !(sourceName || sourceUrl),
    lastVerified: lastVerified || null,
    isDateMissing: !lastVerified,
  };
};

/**
 * Parses a fee value string to detect currency notation, numeric amount, and billing cadence.
 */
export const parseFeeUnit = (rawText) => {
  const value = cleanText(rawText);
  if (!value) return null;
  const lower = value.toLowerCase();

  let currency = null;
  if (value.includes('₹')) currency = 'INR (₹)';
  else if (/\binr\b/i.test(value)) currency = 'INR';
  else if (/\brs\.?/i.test(value) || /\brupees?\b/i.test(value)) currency = 'INR (Rs.)';
  else if (/\busd\b|\$/i.test(value)) currency = 'USD';

  let cadence = 'one-time';
  if (/(\/\s*(year|yr)|per\s+year|annually|annual)/i.test(lower)) cadence = 'per year';
  else if (/(\/\s*(month|mo)|per\s+month|monthly)/i.test(lower)) cadence = 'per month';
  else if (/per\s+(page|copy|certificate|form|km|extract)/i.test(lower)) cadence = 'per unit/item';
  else if (/\b(free|nil|no fee|zero fee)\b/i.test(lower)) cadence = 'free';

  const numbers = value.match(/\d+(?:,\d+)*(?:\.\d+)?/g);
  const amount =
    numbers && numbers.length === 1
      ? Number(numbers[0].replace(/,/g, ''))
      : cadence === 'free' && !numbers
        ? 0
        : null;

  const isRangeOrVariable = Boolean((numbers && numbers.length > 1) || /\b(varies|approx|depending)\b/i.test(lower));

  return {
    raw: value,
    currency: currency || (amount === 0 ? 'free' : 'unspecified'),
    currencyFamily: currency && currency.startsWith('INR') ? 'INR' : currency || 'unspecified',
    cadence,
    amount,
    isRangeOrVariable,
  };
};

/**
 * Parses a processing timeline string to detect time units and convertible calendar-day bounds.
 */
export const parseDurationUnit = (rawText) => {
  const value = cleanText(rawText);
  if (!value) return null;
  const lower = value.toLowerCase();

  if (/\b(instant|immediate|same day)\b/i.test(lower)) {
    return { raw: value, unit: 'instant', basis: 'instant', minDays: 0, maxDays: 0 };
  }

  let unit = null;
  let basis = null;
  let multiplier = null;

  if (/\b(working|business|work)\s+days?\b/i.test(lower)) {
    unit = 'working days';
    basis = 'working_days';
  } else if (/\bcalendar\s+days?\b|\bdays?\b/i.test(lower)) {
    unit = 'days';
    basis = 'calendar_days';
    multiplier = 1;
  } else if (/\bweeks?\b|\bwks?\b/i.test(lower)) {
    unit = 'weeks';
    basis = 'calendar_days';
    multiplier = 7;
  } else if (/\bhours?\b|\bhrs?\b/i.test(lower)) {
    unit = 'hours';
    basis = 'calendar_days';
    multiplier = 1 / 24;
  } else if (/\bmonths?\b|\bmos?\b/i.test(lower)) {
    unit = 'months';
    basis = 'months';
  } else if (/\byears?\b|\byrs?\b/i.test(lower)) {
    unit = 'years';
    basis = 'years';
  }

  if (!unit) return null;

  const numbers = (value.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(Number.isFinite);
  const minVal = numbers.length > 0 ? Math.min(...numbers) : null;
  const maxVal = numbers.length > 0 ? Math.max(...numbers) : null;

  return {
    raw: value,
    unit,
    basis,
    minDays: multiplier && minVal !== null ? Number((minVal * multiplier).toFixed(2)) : null,
    maxDays: multiplier && maxVal !== null ? Number((maxVal * multiplier).toFixed(2)) : null,
  };
};

/**
 * Detects unit inconsistencies across non-empty compared values for fee and timeline fields.
 */
export const analyzeUnitComparison = (fieldKey, values = []) => {
  const nonEmpty = values
    .map((v) => (Array.isArray(v) ? v.join(' ') : cleanText(v)))
    .filter(Boolean);

  if (nonEmpty.length < 2) {
    return { inconsistentUnits: false, incompatibleBases: false, equivalentNormalized: false, unitWarning: '' };
  }

  if (fieldKey === 'fees') {
    const parsed = nonEmpty.map(parseFeeUnit).filter(Boolean);
    if (parsed.length < 2) {
      return { inconsistentUnits: false, incompatibleBases: false, equivalentNormalized: false, unitWarning: '' };
    }

    const currencies = new Set(parsed.map((p) => p.currency).filter((c) => c !== 'free' && c !== 'unspecified'));
    const currencyFamilies = new Set(parsed.map((p) => p.currencyFamily).filter((c) => c !== 'unspecified'));
    const cadences = new Set(parsed.map((p) => p.cadence));

    const incompatibleCurrency = currencyFamilies.size > 1;
    const incompatibleCadence = cadences.size > 1 && !(cadences.size === 2 && cadences.has('free') && cadences.has('one-time'));
    const notationDiffers = currencies.size > 1 && currencyFamilies.size === 1;

    if (incompatibleCurrency || incompatibleCadence) {
      const reasons = [];
      if (incompatibleCurrency) reasons.push([...currencyFamilies].join(' vs '));
      if (incompatibleCadence) reasons.push([...cadences].join(' vs '));
      return {
        inconsistentUnits: true,
        incompatibleBases: true,
        equivalentNormalized: false,
        unitWarning: `Incompatible fee units (${reasons.join('; ')}) — do not assume equivalent charges.`,
      };
    }

    if (notationDiffers) {
      const sameAmount =
        parsed.every((p) => p.amount !== null && !p.isRangeOrVariable) &&
        new Set(parsed.map((p) => p.amount)).size === 1;
      return {
        inconsistentUnits: true,
        incompatibleBases: false,
        equivalentNormalized: sameAmount,
        unitWarning: sameAmount
          ? `Different currency notations (${[...currencies].join(' vs ')}) represent the same numeric amount; confirm exact schedule.`
          : `Different currency notations (${[...currencies].join(' vs ')}) used across records.`,
      };
    }
  }

  if (fieldKey === 'processingTime') {
    const parsed = nonEmpty.map(parseDurationUnit).filter(Boolean);
    if (parsed.length < 2) {
      return { inconsistentUnits: false, incompatibleBases: false, equivalentNormalized: false, unitWarning: '' };
    }

    const units = new Set(parsed.map((p) => p.unit));
    const bases = new Set(parsed.map((p) => p.basis));

    if (bases.size > 1) {
      return {
        inconsistentUnits: true,
        incompatibleBases: true,
        equivalentNormalized: false,
        unitWarning: `Incompatible timeline units (${[...units].join(' vs ')}) — working days, calendar days, and months are not equivalent.`,
      };
    }

    if (units.size > 1) {
      const allComparable = parsed.every((p) => p.minDays !== null && p.maxDays !== null);
      const equivalentNormalized =
        allComparable &&
        new Set(parsed.map((p) => `${p.minDays}-${p.maxDays}`)).size === 1;
      return {
        inconsistentUnits: true,
        incompatibleBases: false,
        equivalentNormalized,
        unitWarning: equivalentNormalized
          ? `Different time units (${[...units].join(' vs ')}) convert to the same calendar window.`
          : `Different time units (${[...units].join(' vs ')}) used across jurisdictions.`,
      };
    }
  }

  return { inconsistentUnits: false, incompatibleBases: false, equivalentNormalized: false, unitWarning: '' };
};

/** Each row value is an array of strings; an empty array means the record has no data for it. */
const MATRIX_ROWS = [
  { key: 'jurisdiction', attribute: 'Jurisdiction', pick: (s) => extractJurisdictionValues(s) },
  { key: 'department', attribute: 'Department', pick: (s) => text(s.department) },
  { key: 'category', attribute: 'Category', pick: (s) => text(s.category) },
  { key: 'type', attribute: 'Application channel', pick: (s) => text(s.type) },
  { key: 'difficulty', attribute: 'Difficulty', pick: (s) => text(s.difficulty) },
  { key: 'fees', attribute: 'Fees', pick: (s) => extractFees(s) },
  { key: 'processingTime', attribute: 'Processing time', pick: (s) => extractProcessingTime(s) },
  { key: 'eligibility', attribute: 'Eligibility', pick: (s) => extractEligibility(s.eligibility) },
  { key: 'documents', attribute: 'Required documents', pick: (s) => list(s.documents) },
  { key: 'officialSources', attribute: 'Official sources', pick: (s) => sources(s) },
  { key: 'lastVerified', attribute: 'Last verified', pick: (s) => extractLastVerified(s) },
];

/** Build a comparison matrix row with values and per-field provenance. */
const buildMatrixRow = (serviceList, rowDef) => {
  const cells = serviceList.map((s) => {
    const value = rowDef.pick(s);
    const provenance = extractFieldProvenance(s, rowDef.key);
    return {
      serviceId: s.id,
      value,
      isUnavailable: !value || value.length === 0,
      source: {
        name: provenance.sourceName,
        url: provenance.sourceUrl,
        verified: provenance.verified,
        isMissing: provenance.isSourceMissing,
      },
      lastVerified: provenance.lastVerified,
      isDateMissing: provenance.isDateMissing,
    };
  });

  const values = cells.map((c) => c.value);
  const allUnavailable = cells.every((c) => c.isUnavailable);
  const hasUnavailable = cells.some((c) => c.isUnavailable);
  const hasPartialUnavailable = hasUnavailable && !allUnavailable;
  const distinctValues = new Set(values.map((v) => v.join('\n'))).size;
  const unitAnalysis = analyzeUnitComparison(rowDef.key, values);
  const differs = allUnavailable ? false : distinctValues > 1 || unitAnalysis.inconsistentUnits;

  return {
    key: rowDef.key,
    attribute: rowDef.attribute,
    values,
    cells,
    differs,
    allUnavailable,
    hasUnavailable,
    hasPartialUnavailable,
    inconsistentUnits: unitAnalysis.inconsistentUnits,
    incompatibleBases: unitAnalysis.incompatibleBases,
    equivalentNormalized: unitAnalysis.equivalentNormalized,
    unitWarning: unitAnalysis.unitWarning,
  };
};

/**
 * Comparison result for a single attribute across services.
 * Holds the displayed values, per-field source provenance, difference flags,
 * and missing-data indicators without declaring eligibility.
 */
export const ComparisonAttribute = ({
  attribute,
  services,
}) => {
  const rows = MATRIX_ROWS.filter((row) => row.attribute === attribute || row.key === attribute);
  if (rows.length === 0) return null;

  const result = rows.map((rowDef) => {
    const built = buildMatrixRow(services || [], rowDef);
    return {
      key: built.key,
      attribute: built.attribute,
      values: built.values,
      cells: built.cells,
      sources: built.cells.map((c) => c.source),
      serviceIds: built.cells.map((c) => c.serviceId),
      differs: built.differs,
      allEmpty: built.allUnavailable,
      isMissing: built.allUnavailable,
      hasPartialUnavailable: built.hasPartialUnavailable,
      inconsistentUnits: built.inconsistentUnits,
      unitWarning: built.unitWarning,
    };
  });

  return {
    attribute,
    rows: result,
    totalRows: result.length,
    hasDiffs: result.some((r) => r.differs),
    hasMissing: result.some((r) => r.allEmpty || r.hasPartialUnavailable),
  };
};

/**
 * Generate a plain-language summary of recorded differences across compared services.
 * Uses only exact compared fields; never ranks options or declares eligibility;
 * cites source service records by ID.
 */
export const generateAIExplanation = (comparedServices) => {
  if (!comparedServices || comparedServices.length < 2) {
    return { explanation: '', sources: [] };
  }

  const serviceMap = new Map(
    comparedServices.map((s) => [s.id, { name: s.name, department: s.department }])
  );

  const matrix = comparisonService.buildComparisonMatrix(comparedServices);
  const lines = [];
  const citedSources = new Set();

  matrix.forEach((row) => {
    const nonEmptyCells = row.cells.filter((c) => c.value.length > 0);
    if (nonEmptyCells.length === 0) return;

    const formatted = nonEmptyCells.map(
      (c) => `${serviceMap.get(c.serviceId)?.name || c.serviceId}: ${c.value[0]}`
    );

    if (row.differs) {
      lines.push(`• ${row.attribute}: Differences recorded — ${formatted.join(' | ')}`);
    } else if (nonEmptyCells.length === 1) {
      lines.push(`• ${row.attribute}: ${formatted[0]} (unavailable in other selected records)`);
    }

    nonEmptyCells.forEach((c) => citedSources.add(c.serviceId));
  });

  return {
    explanation: lines.join('\n    '),
    sources: Array.from(citedSources),
  };
};

/** Service comparison store and comparison matrix engine. */
export const comparisonService = {
  getComparedIds() {
    return readIds();
  },

  getComparedServices() {
    const services = getAllServices();
    return readIds()
      .map((id) => services.find((s) => s.id === id))
      .filter(Boolean);
  },

  addService(serviceId) {
    const ids = readIds();
    if (ids.includes(serviceId)) {
      return { success: false, reason: 'already_added', ids };
    }
    if (ids.length >= MAX_COMPARE_LIMIT) {
      return { success: false, reason: 'limit_reached', max: MAX_COMPARE_LIMIT, ids };
    }
    if (!getAllServices().some((s) => s.id === serviceId)) {
      return { success: false, reason: 'unknown_service', ids };
    }
    const updated = [...ids, serviceId];
    writeIds(updated);
    return { success: true, ids: updated };
  },

  removeService(serviceId) {
    const updated = readIds().filter((id) => id !== serviceId);
    writeIds(updated);
    return updated;
  },

  clearAll() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    return [];
  },

  isCompared(serviceId) {
    return readIds().includes(serviceId);
  },

  buildComparisonMatrix(serviceList) {
    if (!serviceList || serviceList.length === 0) return [];
    const valid = serviceList.filter((s) => s && typeof s === 'object');
    if (valid.length === 0) return [];
    return MATRIX_ROWS.map((rowDef) => buildMatrixRow(valid, rowDef));
  },

  getDifferencesSummary(serviceList) {
    if (!serviceList || serviceList.length < 2) {
      return { totalRows: 0, differingRows: 0, identicalRows: 0, unavailableRows: 0, unitMismatchRows: 0 };
    }
    const matrix = this.buildComparisonMatrix(serviceList);
    let differingRows = 0;
    let unavailableRows = 0;
    let unitMismatchRows = 0;
    for (const row of matrix) {
      if (row.differs) differingRows++;
      if (row.hasUnavailable) unavailableRows++;
      if (row.inconsistentUnits) unitMismatchRows++;
    }
    return {
      totalRows: matrix.length,
      differingRows,
      identicalRows: matrix.length - differingRows,
      unavailableRows,
      unitMismatchRows,
    };
  },
};

/** Reset localStorage comparison state (useful for testing or stale-data recovery). */
comparisonService.resetStorage = () => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
};
