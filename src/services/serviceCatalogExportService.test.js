import { describe, it, expect } from 'vitest';
import {
  EXPORT_FRESHNESS_NOTICE,
  MAX_SELECTED_IDS,
  exportServiceCatalog,
  getCatalogExportAuditLog,
  hasForbiddenPII,
} from './serviceCatalogExportService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const SAMPLE_SERVICES = [
  {
    id: 'svc-1',
    name: '=cmd|calc',
    category: 'Certificates',
    jurisdiction: 'Delhi',
    fees: 'Rs. 50',
    officialUrl: 'https://edistrict.delhigovt.nic.in/',
    lastVerifiedAt: '2026-02-01',
    internalNotes: 'Admin internal note',
    archived: false,
  },
  {
    id: 'svc-2',
    name: 'Archived Service',
    category: 'Certificates',
    archived: true,
  },
];

describe('serviceCatalogExportService', () => {
  it('exports projected fields in JSON and formula-safe CSV', () => {
    const storage = makeMemoryStorage();
    const jsonRes = exportServiceCatalog({
      actorId: 'citizen-1',
      role: 'citizen',
      selectedFields: ['id', 'name', 'verificationStatus'],
      servicesOverride: SAMPLE_SERVICES,
      format: 'json',
      storage,
    });
    expect(jsonRes.ok).toBe(true);
    expect(jsonRes.recordCount).toBe(1);
    expect(Object.keys(jsonRes.records[0])).toEqual(['id', 'name', 'verificationStatus']);
    expect(jsonRes.records[0].verificationStatus).toBe('VERIFIED');

    const csvRes = exportServiceCatalog({
      actorId: 'citizen-1',
      role: 'citizen',
      selectedFields: ['id', 'name'],
      servicesOverride: SAMPLE_SERVICES,
      format: 'csv',
      storage,
    });
    expect(csvRes.ok).toBe(true);
    expect(csvRes.content).toContain(`"'=cmd|calc"`);
  });

  it('enforces role authorization for admin-only/archived fields and rejects invalid fields or PII', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const unknownField = exportServiceCatalog({
      selectedFields: ['id', 'secretPassword'],
      servicesOverride: SAMPLE_SERVICES,
      storage,
    });
    expect(unknownField.ok).toBe(false);
    expect(unknownField.code).toBe(400);

    const citizenRestricted = exportServiceCatalog({
      actorId: 'citizen-1',
      role: 'citizen',
      selectedFields: ['id', 'internalNotes'],
      servicesOverride: SAMPLE_SERVICES,
      storage,
    });
    expect(citizenRestricted.ok).toBe(false);
    expect(citizenRestricted.code).toBe(403);

    const adminAllowed = exportServiceCatalog({
      actorId: 'admin-1',
      role: 'admin',
      selectedFields: ['id', 'internalNotes', 'archived'],
      includeArchived: true,
      servicesOverride: SAMPLE_SERVICES,
      storage,
    });
    expect(adminAllowed.ok).toBe(true);
    expect(adminAllowed.recordCount).toBe(2);

    const audit = getCatalogExportAuditLog({ actorId: 'admin-1', role: 'admin', storage });
    expect(audit.ok).toBe(true);
    expect(audit.entries.length).toBeGreaterThanOrEqual(2);
  });
});

// A small RFC 4180 reader, so the tests check what a spreadsheet or script would read back.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const CATALOG = [
  { id: 'a', name: 'Alpha', category: 'Certificates', officialUrl: 'https://a.example/', lastVerifiedAt: '2026-01-01' },
  { id: 'b', name: 'Bravo', category: 'Identity', officialUrl: 'https://b.example/', lastVerifiedAt: '2026-02-02' },
  { id: 'c', name: 'Charlie', category: 'Identity', officialUrl: 'https://c.example/', lastVerifiedAt: '2026-03-03' },
  { id: 'old', name: 'Retired guide', category: 'Identity', archived: true },
];

const exportSelected = (overrides = {}) =>
  exportServiceCatalog({
    actorId: 'citizen-1',
    role: 'citizen',
    selectedFields: ['id', 'name'],
    servicesOverride: CATALOG,
    storage: makeMemoryStorage(),
    ...overrides,
  });

describe('exporting only the selected records', () => {
  it('exports exactly the records that were selected, in catalog order', () => {
    const res = exportSelected({ selectedIds: ['c', 'a'] });

    expect(res.ok).toBe(true);
    expect(res.recordCount).toBe(2);
    expect(res.records.map((r) => r.id)).toEqual(['a', 'c']);
    expect(res.missingIds).toEqual([]);
  });

  it('exports each record once when an id is repeated', () => {
    const res = exportSelected({ selectedIds: ['b', 'b', 'b'] });

    expect(res.recordCount).toBe(1);
    expect(res.records.map((r) => r.id)).toEqual(['b']);
  });

  it('refuses an empty or malformed selection instead of exporting everything', () => {
    for (const selectedIds of [[], 'a', {}, [''], [null]]) {
      const res = exportSelected({ selectedIds });
      expect(res.ok).toBe(false);
      expect(res.code).toBe(400);
    }
  });

  it('still exports the whole filtered catalog when no selection is given', () => {
    const res = exportSelected();

    expect(res.ok).toBe(true);
    expect(res.records.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(res.missingIds).toBeUndefined();
  });

  it('reports ids that were not found instead of dropping them silently', () => {
    const res = exportSelected({ selectedIds: ['a', 'nope'] });

    expect(res.ok).toBe(true);
    expect(res.records.map((r) => r.id)).toEqual(['a']);
    expect(res.missingIds).toEqual(['nope']);
  });

  it('returns 404 when none of the selected records exist', () => {
    const res = exportSelected({ selectedIds: ['nope', 'also-nope'] });

    expect(res.ok).toBe(false);
    expect(res.code).toBe(404);
    expect(res.missingIds).toEqual(['nope', 'also-nope']);
  });

  it('does not export an archived record to someone who may not see it', () => {
    const citizen = exportSelected({ selectedIds: ['a', 'old'] });
    expect(citizen.records.map((r) => r.id)).toEqual(['a']);
    expect(citizen.missingIds).toEqual(['old']);

    const admin = exportSelected({ actorId: 'admin-1', role: 'admin', includeArchived: true, selectedIds: ['a', 'old'] });
    expect(admin.records.map((r) => r.id)).toEqual(['a', 'old']);
  });

  it('applies the category filter on top of the selection', () => {
    const res = exportSelected({ selectedIds: ['a', 'b'], category: 'Identity' });

    expect(res.records.map((r) => r.id)).toEqual(['b']);
    expect(res.missingIds).toEqual(['a']);
  });

  it('refuses a selection longer than the limit', () => {
    const tooMany = Array.from({ length: MAX_SELECTED_IDS + 1 }, (_, i) => `id-${i}`);
    const res = exportSelected({ selectedIds: tooMany });

    expect(res.ok).toBe(false);
    expect(res.code).toBe(400);
    expect(res.error).toMatch(/at most/i);
  });

  it('rejects an id that looks like a personal identifier', () => {
    const res = exportSelected({ selectedIds: ['1234 5678 9012'] });

    expect(res.ok).toBe(false);
    expect(res.code).toBe(400);
  });

  it('keeps the audit log to a count, never the ids', () => {
    const storage = makeMemoryStorage();
    exportSelected({ selectedIds: ['a', 'b'], storage });

    const { entries } = getCatalogExportAuditLog({ actorId: 'admin-1', role: 'admin', storage });
    expect(entries.at(-1).selectedCount).toBe(2);
    expect(JSON.stringify(entries)).not.toContain('"a"');
  });

  it('handles a large selection', () => {
    const many = Array.from({ length: 600 }, (_, i) => ({
      id: `svc-${i}`,
      name: `Service ${i}`,
      category: 'Bulk',
      officialUrl: `https://example.org/${i}`,
      lastVerifiedAt: '2026-01-01',
    }));
    const picked = many.filter((_, i) => i % 2 === 0).map((svc) => svc.id).reverse();

    const res = exportSelected({ servicesOverride: many, selectedIds: picked, format: 'csv' });

    expect(res.ok).toBe(true);
    expect(res.recordCount).toBe(300);
    expect(parseCsv(res.content)).toHaveLength(301);
  });
});

describe('source and freshness metadata', () => {
  it('always includes the official link and the verification date for selected records', () => {
    const res = exportSelected({ selectedIds: ['a'], selectedFields: ['id', 'name'] });

    expect(res.selectedFields).toEqual(['id', 'name', 'officialUrl', 'lastVerifiedAt']);
    expect(res.records[0]).toEqual({
      id: 'a',
      name: 'Alpha',
      officialUrl: 'https://a.example/',
      lastVerifiedAt: '2026-01-01',
    });
  });

  it('does not repeat a column the caller already asked for', () => {
    const res = exportSelected({ selectedIds: ['a'], selectedFields: ['officialUrl', 'id', 'lastVerifiedAt'] });

    expect(res.selectedFields).toEqual(['officialUrl', 'id', 'lastVerifiedAt']);
  });

  it('reads the link and date from the built-in catalogue shape', () => {
    const builtIn = [
      {
        id: 'birth-certificate',
        name: 'Birth Certificate',
        category: 'Identity',
        lastVerified: '2026-11-05',
        officialSources: [
          { name: 'No link yet', verified: false },
          { name: 'Registrar', url: 'https://registrar.example/birth', lastVerified: '2026-11-05' },
        ],
      },
    ];

    const res = exportSelected({
      servicesOverride: builtIn,
      selectedIds: ['birth-certificate'],
      selectedFields: ['id', 'verificationStatus'],
    });

    expect(res.records[0]).toMatchObject({
      officialUrl: 'https://registrar.example/birth',
      lastVerifiedAt: '2026-11-05',
      verificationStatus: 'VERIFIED',
    });
  });

  it('leaves the fields empty and UNVERIFIED when a record has no source', () => {
    const res = exportSelected({
      servicesOverride: [{ id: 'bare', name: 'Bare', category: 'Misc' }],
      selectedIds: ['bare'],
      selectedFields: ['id', 'verificationStatus'],
    });

    expect(res.records[0]).toEqual({ id: 'bare', verificationStatus: 'UNVERIFIED', officialUrl: null, lastVerifiedAt: null });
  });

  it('says the data may be out of date and when it was exported, in JSON and CSV', () => {
    const json = exportSelected({ selectedIds: ['a'], format: 'json' });
    const csv = exportSelected({ selectedIds: ['a'], format: 'csv' });

    for (const res of [json, csv]) {
      expect(res.notice).toBe(EXPORT_FRESHNESS_NOTICE);
      expect(res.notice).toMatch(/out of date/i);
      expect(Number.isNaN(Date.parse(res.exportedAt))).toBe(false);
    }
    // The notice stays out of the CSV body, so the file still parses as a plain table.
    expect(csv.content).not.toContain('out of date');
  });
});

describe('CSV output for selected records', () => {
  const tricky = [
    {
      id: 'q1',
      name: 'Name with "quotes", a comma,\nand a new line',
      category: 'Unicode / रजिस्ट्रार / ₹ / 日本語 / émoji 🙂',
      officialUrl: 'https://example.org/a?b=1&c=2',
      lastVerifiedAt: '2026-04-04',
    },
    { id: 'q2', name: '=HYPERLINK("http://evil.example")', category: '+1+1', officialUrl: 'https://e.example', lastVerifiedAt: '2026-04-04' },
    { id: 'q3', name: '  @SUM(A1)', category: '-2+3', officialUrl: 'https://f.example', lastVerifiedAt: '2026-04-04' },
  ];

  const csvOf = (selectedIds, selectedFields = ['id', 'name', 'category']) =>
    parseCsv(exportSelected({ servicesOverride: tricky, selectedIds, selectedFields, format: 'csv' }).content);

  it('keeps quotes, commas, new lines and Unicode intact', () => {
    const [header, row] = csvOf(['q1']);

    expect(header).toEqual(['id', 'name', 'category', 'officialUrl', 'lastVerifiedAt']);
    expect(row[1]).toBe('Name with "quotes", a comma,\nand a new line');
    expect(row[2]).toBe('Unicode / रजिस्ट्रार / ₹ / 日本語 / émoji 🙂');
    expect(row[3]).toBe('https://example.org/a?b=1&c=2');
  });

  it('neutralises spreadsheet formulas in every cell', () => {
    const rows = csvOf(['q2', 'q3']).slice(1);

    for (const cell of rows.flat()) {
      expect(cell).not.toMatch(/^\s*[=+\-@]/);
    }
    expect(rows[0][1]).toBe(`'=HYPERLINK("http://evil.example")`);
  });

  it('writes lists and nested values as readable text', () => {
    const nested = [
      {
        id: 'n1',
        name: 'Nested',
        category: 'Misc',
        jurisdiction: { level: 'state', states: ['Tamil Nadu'], districts: ['Chennai'], localBody: '' },
        documents: ['Form 14', 'Address proof'],
        steps: [{ title: 'Find the Registrar', description: 'Long text' }, { title: 'Submit the form' }],
        officialUrl: 'https://n.example',
        lastVerifiedAt: '2026-05-05',
      },
    ];

    const res = exportSelected({
      servicesOverride: nested,
      selectedIds: ['n1'],
      selectedFields: ['jurisdiction', 'documents', 'steps'],
      format: 'csv',
    });
    const [, row] = parseCsv(res.content);

    expect(res.content).not.toContain('[object Object]');
    expect(row[0]).toBe('Chennai, Tamil Nadu (state)');
    expect(row[1]).toBe('Form 14; Address proof');
    expect(row[2]).toBe('Find the Registrar; Submit the form');
  });
});
