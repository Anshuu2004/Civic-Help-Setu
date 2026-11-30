/**
 * src/test/fixtures/searchIndexFixtures.js
 *
 * Synthetic fixtures for Search Indexing Pipeline tests.
 * Provides deterministic test data for unit, integration, and load testing.
 */

export const SYNTHETIC_SERVICES = [
  {
    id: 'income-certificate',
    title: 'Income Certificate',
    description: 'Official income certificate issued by Tehsildar for various government schemes and admissions.',
    department: 'Revenue Department',
    eligibility: [
      'Resident of the state',
      'Family income below specified threshold',
      'Valid identity proof',
    ],
    documents: [
      'Aadhaar card',
      'Address proof',
      'Income affidavit',
      'Salary slips or IT returns',
    ],
    process: [
      'Visit Tehsil office',
      'Submit application with documents',
      'Pay fee',
      'Collect certificate after verification',
    ],
    fees: '₹10-50 depending on state',
    officialUrl: 'https://revenue.up.gov.in/income-certificate',
    isDraft: false,
    archived: false,
    status: 'approved',
    version: '1.2',
    tags: ['certificate', 'income', 'revenue', 'tehsil'],
    category: 'certificates',
  },
  {
    id: 'caste-certificate',
    title: 'Caste Certificate',
    description: 'Caste certificate for SC/ST/OBC categories issued by competent authority.',
    department: 'Revenue Department',
    eligibility: [
      'Belonging to notified SC/ST/OBC community',
      'Resident of the state',
      'Ancestral caste proof',
    ],
    documents: [
      'Aadhaar card',
      'Address proof',
      'Community certificate from ancestors',
      'Ration card',
    ],
    process: [
      'Apply at Tehsil office or online',
      'Submit documents',
      'Verification by revenue officer',
      'Certificate issuance',
    ],
    fees: '₹10-30',
    officialUrl: 'https://revenue.up.gov.in/caste-certificate',
    isDraft: false,
    archived: false,
    status: 'approved',
    version: '1.1',
    tags: ['certificate', 'caste', 'sc', 'st', 'obc'],
    category: 'certificates',
  },
  {
    id: 'ration-card',
    title: 'Ration Card',
    description: 'Ration card for subsidized food grains under NFSA and state PDS.',
    department: 'Food and Civil Supplies',
    eligibility: [
      'Family income below threshold',
      'No existing ration card',
      'Resident of the area',
    ],
    documents: [
      'Aadhaar cards of all family members',
      'Address proof',
      'Income certificate',
      'Family photograph',
    ],
    process: [
      'Apply online or at ration office',
      'Document verification',
      'Field inspection',
      'Card issuance',
    ],
    fees: '₹5-25',
    officialUrl: 'https://fcs.up.gov.in/ration-card',
    isDraft: false,
    archived: false,
    status: 'approved',
    version: '2.0',
    tags: ['ration', 'food', 'subsidy', 'nfsa', 'pds'],
    category: 'welfare',
  },
  {
    id: 'birth-certificate',
    title: 'Birth Certificate',
    description: 'Birth registration certificate issued by local registrar.',
    department: 'Health Department / Municipal Corporation',
    eligibility: [
      'Birth occurred in registration area',
      'Reported within 21 days (late registration possible with fee)',
    ],
    documents: [
      'Hospital birth record',
      'Parents identity proofs',
      'Marriage certificate (if applicable)',
      'Affidavit for delayed registration',
    ],
    process: [
      'Report birth to registrar',
      'Submit documents',
      'Pay fee',
      'Certificate issuance',
    ],
    fees: '₹10-50 (late fee additional)',
    officialUrl: 'https://crsorgi.gov.in/birth-certificate',
    isDraft: false,
    archived: false,
    status: 'approved',
    version: '1.0',
    tags: ['birth', 'certificate', 'registration', 'crs'],
    category: 'certificates',
  },
  {
    id: 'driving-license',
    title: 'Driving License',
    description: 'Permanent driving license for motor vehicles.',
    department: 'Transport Department (RTO)',
    eligibility: [
      'Age 18+ for non-transport, 20+ for transport',
      'Valid learner license for 30+ days',
      'Medically fit',
    ],
    documents: [
      'Learner license',
      'Age proof',
      'Address proof',
      'Medical certificate (Form 1A)',
      'Passport photos',
    ],
    process: [
      'Book driving test slot',
      'Appear for test with vehicle',
      'Pass driving test',
      'License issuance',
    ],
    fees: '₹200-500',
    officialUrl: 'https://parivahan.gov.in/driving-license',
    isDraft: false,
    archived: false,
    status: 'approved',
    version: '3.1',
    tags: ['driving', 'license', 'rto', 'vehicle', 'transport'],
    category: 'transport',
  },
];

export const SYNTHETIC_CHANGE_EVENTS = [
  {
    id: 'evt-001',
    serviceId: 'income-certificate',
    changeType: 'ELIGIBILITY_UPDATE',
    changeReason: 'policy',
    changeTitle: 'Income threshold increased',
    effectiveDate: '2026-12-01',
    editorId: 'editor-1',
    changedAt: '2026-11-15',
    affectedJurisdictions: [{ level: 'state', code: 'UP' }],
    status: 'approved',
    idempotencyKey: 'idem-evt-001',
    delta: { field: 'eligibility', change: 'threshold_updated' },
  },
  {
    id: 'evt-002',
    serviceId: 'caste-certificate',
    changeType: 'FEE_SCHEDULE_UPDATE',
    changeReason: 'regulatory',
    changeTitle: 'Fee revision',
    effectiveDate: '2026-12-01',
    editorId: 'editor-1',
    changedAt: '2026-11-16',
    affectedJurisdictions: [{ level: 'national' }],
    status: 'approved',
    idempotencyKey: 'idem-evt-002',
    delta: { field: 'fees', oldValue: '₹10-30', newValue: '₹15-40' },
  },
  {
    id: 'evt-003',
    serviceId: 'ration-card',
    changeType: 'PROCEDURE_UPDATE',
    changeReason: 'system_migration',
    changeTitle: 'Online application enabled',
    effectiveDate: '2026-11-20',
    editorId: 'editor-2',
    changedAt: '2026-11-18',
    affectedJurisdictions: [{ level: 'state', code: 'UP' }],
    status: 'approved',
    idempotencyKey: 'idem-evt-003',
    delta: { field: 'process', change: 'online_application_added' },
  },
  {
    id: 'evt-004',
    serviceId: 'birth-certificate',
    changeType: 'OFFICIAL_SOURCE_UPDATE',
    changeReason: 'correction',
    changeTitle: 'CRS portal URL updated',
    effectiveDate: '2026-11-10',
    editorId: 'editor-1',
    changedAt: '2026-11-09',
    affectedJurisdictions: [{ level: 'national' }],
    status: 'approved',
    idempotencyKey: 'idem-evt-004',
    delta: { field: 'officialUrl', oldValue: 'old-url', newValue: 'https://crsorgi.gov.in' },
  },
  {
    id: 'evt-005',
    serviceId: 'driving-license',
    changeType: 'POLICY_CHANGE',
    changeReason: 'regulatory',
    changeTitle: 'Medical certificate mandatory for 40+',
    effectiveDate: '2026-12-01',
    editorId: 'editor-3',
    changedAt: '2026-11-20',
    affectedJurisdictions: [{ level: 'national' }],
    status: 'approved',
    idempotencyKey: 'idem-evt-005',
    delta: { field: 'eligibility', change: 'medical_cert_40_plus' },
  },
];

export const SYNTHETIC_SCHEMA_MIGRATIONS = [
  {
    fromVersion: 1,
    toVersion: 2,
    description: 'Add vector embeddings and content hashes',
    migrationFn: (doc) => ({
      ...doc,
      vector: doc.vector || new Float32Array(64),
      contentHash: doc.contentHash || `h_${Math.random().toString(36).slice(2, 10)}`,
      metadata: {
        ...doc.metadata,
        indexedAt: doc.metadata?.indexedAt || Date.now(),
      },
    }),
  },
  {
    fromVersion: 2,
    toVersion: 3,
    description: 'Add multilingual embeddings',
    migrationFn: (doc) => ({
      ...doc,
      multilingualVector: doc.multilingualVector || new Float32Array(64),
      metadata: {
        ...doc.metadata,
        language: doc.metadata?.language || 'en',
      },
    }),
  },
];

export const SEARCH_QUERY_FIXTURES = [
  {
    query: 'income certificate',
    expectedServices: ['income-certificate'],
    searchMode: 'hybrid',
    minResults: 1,
  },
  {
    query: 'caste certificate fee',
    expectedServices: ['caste-certificate'],
    searchMode: 'hybrid',
    minResults: 1,
  },
  {
    query: 'ration card online apply',
    expectedServices: ['ration-card'],
    searchMode: 'multilingual',
    minResults: 1,
  },
  {
    query: 'birth registration',
    expectedServices: ['birth-certificate'],
    searchMode: 'lexical',
    minResults: 1,
  },
  {
    query: 'driving license medical',
    expectedServices: ['driving-license'],
    searchMode: 'vector',
    minResults: 1,
  },
  {
    query: 'aay praman patra', // Hindi transliteration
    expectedServices: ['income-certificate'],
    searchMode: 'multilingual',
    minResults: 1,
  },
  {
    query: 'jaati praman patra', // Hindi transliteration
    expectedServices: ['caste-certificate'],
    searchMode: 'multilingual',
    minResults: 1,
  },
];

export const LOAD_TEST_FIXTURES = {
  small: {
    serviceCount: 10,
    eventsPerService: 5,
    queryCount: 100,
    concurrentUsers: 10,
  },
  medium: {
    serviceCount: 100,
    eventsPerService: 20,
    queryCount: 1000,
    concurrentUsers: 50,
  },
  large: {
    serviceCount: 1000,
    eventsPerService: 50,
    queryCount: 10000,
    concurrentUsers: 200,
  },
};

export function generateSyntheticServices(count = 100) {
  const categories = ['certificates', 'welfare', 'transport', 'health', 'education', 'housing'];
  const departments = ['Revenue', 'Health', 'Transport', 'Education', 'Housing', 'Food & Civil Supplies'];
  const services = [];

  for (let i = 0; i < count; i++) {
    const category = categories[i % categories.length];
    const department = departments[i % departments.length];

    services.push({
      id: `service-${String(i + 1).padStart(4, '0')}`,
      title: `Service ${i + 1}`,
      description: `Description for service ${i + 1} in ${category} category.`,
      department: `${department} Department`,
      eligibility: [`Requirement 1 for service ${i + 1}`, `Requirement 2 for service ${i + 1}`],
      documents: [`Document A`, `Document B`],
      process: [`Step 1`, `Step 2`, `Step 3`],
      fees: `₹${(i % 50 + 1) * 10}`,
      officialUrl: `https://example.gov.in/service-${i + 1}`,
      isDraft: false,
      archived: false,
      status: 'approved',
      version: `1.${i % 5}`,
      tags: [category, `tag-${i % 10}`],
      category,
    });
  }

  return services;
}

export function generateSyntheticChangeEvents(services, eventsPerService = 10) {
  const changeTypes = [
    'ELIGIBILITY_UPDATE',
    'FEE_SCHEDULE_UPDATE',
    'PROCEDURE_UPDATE',
    'OFFICIAL_SOURCE_UPDATE',
    'POLICY_CHANGE',
    'GUIDANCE_UPDATE',
    'CATEGORY_UPDATE',
  ];
  const reasons = ['policy', 'regulatory', 'editorial', 'system_migration', 'correction'];

  const events = [];

  for (const service of services) {
    for (let j = 0; j < eventsPerService; j++) {
      const changeType = changeTypes[j % changeTypes.length];
      const reason = reasons[j % reasons.length];

      events.push({
        id: `evt-${service.id}-${String(j + 1).padStart(3, '0')}`,
        serviceId: service.id,
        changeType,
        changeReason: reason,
        changeTitle: `${changeType.replace(/_/g, ' ')} for ${service.title}`,
        effectiveDate: `2026-${String((j % 12) + 1).padStart(2, '0')}-01`,
        editorId: `editor-${(j % 5) + 1}`,
        changedAt: `2026-${String((j % 12) + 1).padStart(2, '0')}-15`,
        affectedJurisdictions: [{ level: 'state', code: 'UP' }],
        status: 'approved',
        idempotencyKey: `idem-${service.id}-${j + 1}`,
        delta: { field: changeType.toLowerCase(), change: `update_${j + 1}` },
      });
    }
  }

  return events;
}

export const PERFORMANCE_BASELINES = {
  indexBuild: {
    small: { maxMs: 5000, targetMs: 2000 },
    medium: { maxMs: 30000, targetMs: 15000 },
    large: { maxMs: 120000, targetMs: 60000 },
  },
  search: {
    p50Ms: 50,
    p95Ms: 200,
    p99Ms: 500,
  },
  cdcProcessing: {
    batchSize: 50,
    maxLatencyMs: 1000,
    targetLagMs: 5000,
  },
  rebuild: {
    maxDurationMs: 300000, // 5 minutes
    downtimeMs: 0, // Blue-green should have zero downtime
  },
};

export default {
  SYNTHETIC_SERVICES,
  SYNTHETIC_CHANGE_EVENTS,
  SYNTHETIC_SCHEMA_MIGRATIONS,
  SEARCH_QUERY_FIXTURES,
  LOAD_TEST_FIXTURES,
  generateSyntheticServices,
  generateSyntheticChangeEvents,
  PERFORMANCE_BASELINES,
};