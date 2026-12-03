export const MAX_SELECTED_CSV_EXPORT = 25;

const FORMULA_START = /^[\s]*[=+\-@]|^[\t\r]/;

export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '""';
  let text = String(value);
  if (FORMULA_START.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

function formatJurisdiction(jurisdiction) {
  if (!jurisdiction || typeof jurisdiction !== 'object') return '';
  const parts = [];
  if (Array.isArray(jurisdiction.states) && jurisdiction.states.length > 0) {
    parts.push(jurisdiction.states.join('; '));
  }
  if (Array.isArray(jurisdiction.districts) && jurisdiction.districts.length > 0) {
    parts.push(jurisdiction.districts.join('; '));
  }
  if (jurisdiction.localBody) parts.push(jurisdiction.localBody);
  if (parts.length > 0) return parts.join(' - ');
  return jurisdiction.level ? String(jurisdiction.level) : '';
}

function extractSourceUrls(service) {
  const urls = [];
  if (typeof service.officialLink === 'string' && service.officialLink.trim()) {
    urls.push(service.officialLink.trim());
  }
  if (Array.isArray(service.officialSources)) {
    for (const src of service.officialSources) {
      if (src && typeof src.url === 'string' && src.url.trim() && !urls.includes(src.url.trim())) {
        urls.push(src.url.trim());
      }
    }
  }
  return urls.join(' | ');
}

function extractReviewDate(service) {
  const dates = [];
  for (const key of ['lastReviewedAt', 'reviewDate', 'lastVerified']) {
    if (typeof service[key] === 'string' && service[key].trim()) {
      dates.push(service[key].trim());
    }
  }
  if (Array.isArray(service.officialSources)) {
    for (const src of service.officialSources) {
      if (src && typeof src.lastVerified === 'string' && src.lastVerified.trim()) {
        dates.push(src.lastVerified.trim());
      }
    }
  }
  if (dates.length === 0) return '';
  dates.sort();
  return dates[dates.length - 1];
}

const CSV_HEADERS = [
  'id',
  'name',
  'category',
  'department',
  'jurisdiction',
  'fees',
  'processingTime',
  'sourceUrls',
  'reviewDate'
];

/**
 * Exports a small set of selected public civic service records to RFC-safe CSV.
 * Allowlists only public directory fields and excludes profiles, private notes,
 * hidden fields, and archived/inactive records.
 */
export function buildSelectedPublicServicesCsv(services, selectedIds = null) {
  if (!Array.isArray(services)) {
    return {
      ok: false,
      errorCode: 'invalid_input',
      message: 'Service records must be provided as an array.',
      rowCount: 0,
      csv: ''
    };
  }

  const filterSet =
    selectedIds instanceof Set
      ? selectedIds
      : Array.isArray(selectedIds)
        ? new Set(selectedIds.map((id) => String(id)))
        : null;

  const eligible = services.filter((svc) => {
    if (!svc || typeof svc !== 'object' || !svc.id || !svc.name) return false;
    if (svc.archived === true || svc.retired === true || svc.isActive === false) return false;
    if (filterSet && !filterSet.has(String(svc.id))) return false;
    return true;
  });

  if (eligible.length === 0) {
    return {
      ok: false,
      errorCode: 'no_records',
      message: 'No eligible public service records selected for CSV export.',
      rowCount: 0,
      csv: ''
    };
  }

  const capped = eligible.slice(0, MAX_SELECTED_CSV_EXPORT);
  const rows = [CSV_HEADERS];

  for (const svc of capped) {
    rows.push([
      String(svc.id),
      String(svc.name),
      typeof svc.category === 'string' ? svc.category : '',
      typeof svc.department === 'string' ? svc.department : '',
      formatJurisdiction(svc.jurisdiction),
      typeof svc.fees === 'string' ? svc.fees : '',
      typeof svc.processingTime === 'string' ? svc.processingTime : '',
      extractSourceUrls(svc),
      extractReviewDate(svc)
    ]);
  }

  const csv = `${rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}\r\n`;
  const dateStamp = new Date().toISOString().slice(0, 10);

  return {
    ok: true,
    rowCount: capped.length,
    truncated: eligible.length > MAX_SELECTED_CSV_EXPORT,
    filename: `civic-services-public-${dateStamp}.csv`,
    csv
  };
}

export function triggerCsvDownload(
  csv,
  filename = 'civic-services-public.csv',
  doc = globalThis?.document,
  urlApi = globalThis?.URL
) {
  if (!csv || typeof csv !== 'string') {
    return { ok: false, fallbackRequired: true, message: 'No CSV content to download.' };
  }
  if (!doc || typeof doc.createElement !== 'function' || !urlApi || typeof urlApi.createObjectURL !== 'function' || typeof Blob === 'undefined') {
    return {
      ok: false,
      fallbackRequired: true,
      csv,
      message: 'Browser download is unavailable. Copy the generated CSV text manually.'
    };
  }

  try {
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const href = urlApi.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = href;
    link.setAttribute('download', filename);
    doc.body?.appendChild?.(link);
    link.click();
    link.remove?.();
    urlApi.revokeObjectURL?.(href);
    return { ok: true, fallbackRequired: false, message: `Downloaded ${filename}.` };
  } catch {
    return {
      ok: false,
      fallbackRequired: true,
      csv,
      message: 'Download was blocked by the browser. Copy the generated CSV text manually.'
    };
  }
}
