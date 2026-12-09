/**
 * Synthetic reference data for the flood-depth reporting workflow (#2748).
 *
 * Every area, marker, gauge and reading below is INVENTED for demos and tests. None of
 * it describes a real place, a real survey or a real gauge. A deployment replaces this
 * file with the local authority's registered reference sites and calibration records.
 */

/** Areas a report can be filed for. `jurisdiction` is what an officer's scope is matched against. */
export const DEMO_FLOOD_AREAS = Object.freeze([
  Object.freeze({
    areaId: 'demo-ward-01',
    jurisdiction: 'demo-city-north',
    label: Object.freeze({ en: 'Demo Ward 1, Riverside', hi: 'डेमो वार्ड 1, रिवरसाइड' }),
  }),
  Object.freeze({
    areaId: 'demo-ward-02',
    jurisdiction: 'demo-city-north',
    label: Object.freeze({ en: 'Demo Ward 2, Old Market', hi: 'डेमो वार्ड 2, पुराना बाज़ार' }),
  }),
  Object.freeze({
    areaId: 'demo-ward-07',
    jurisdiction: 'demo-city-south',
    label: Object.freeze({ en: 'Demo Ward 7, Station Road', hi: 'डेमो वार्ड 7, स्टेशन रोड' }),
  }),
  Object.freeze({
    areaId: 'demo-ward-09',
    jurisdiction: 'demo-city-south',
    label: Object.freeze({ en: 'Demo Ward 9, Canal Colony', hi: 'डेमो वार्ड 9, नहर कॉलोनी' }),
  }),
]);

/**
 * Registered reference sites. Each carries a calibration record in the format that
 * `validateCalibration` in floodDepthEstimationService.js expects; `cameraId` holds the
 * site id because the same record format is reused for manual readings.
 * RS-W09-CULVERT is deliberately expired so the "calibration expired" path is visible.
 */
export const DEMO_REFERENCE_SITES = Object.freeze([
  Object.freeze({
    siteId: 'RS-W01-UNDERPASS',
    areaId: 'demo-ward-01',
    label: Object.freeze({ en: 'Market underpass depth post', hi: 'बाज़ार अंडरपास गहराई खंभा' }),
    calibration: Object.freeze({
      cameraId: 'RS-W01-UNDERPASS',
      referenceObjects: Object.freeze([Object.freeze({ id: 'depth-post', heightCm: 120 })]),
      residualErrorFraction: 0.05,
      validForDays: 365,
      version: 2,
      calibratedBy: 'demo-survey-team',
      calibratedAt: '2026-10-01T00:00:00.000Z',
    }),
  }),
  Object.freeze({
    siteId: 'RS-W02-KERB',
    areaId: 'demo-ward-02',
    label: Object.freeze({ en: 'Painted kerb marker by the bus stop', hi: 'बस स्टॉप के पास रंगा हुआ किनारा निशान' }),
    calibration: Object.freeze({
      cameraId: 'RS-W02-KERB',
      referenceObjects: Object.freeze([Object.freeze({ id: 'kerb-marker', heightCm: 30 })]),
      residualErrorFraction: 0.1,
      validForDays: 365,
      version: 1,
      calibratedBy: 'demo-survey-team',
      calibratedAt: '2026-11-15T00:00:00.000Z',
    }),
  }),
  Object.freeze({
    siteId: 'RS-W07-BRIDGE',
    areaId: 'demo-ward-07',
    label: Object.freeze({ en: 'Gauge board under the station bridge', hi: 'स्टेशन पुल के नीचे गेज बोर्ड' }),
    calibration: Object.freeze({
      cameraId: 'RS-W07-BRIDGE',
      referenceObjects: Object.freeze([
        Object.freeze({ id: 'gauge-board', heightCm: 200 }),
        Object.freeze({ id: 'pillar-band', heightCm: 60 }),
      ]),
      residualErrorFraction: 0.03,
      validForDays: 365,
      version: 4,
      calibratedBy: 'demo-survey-team',
      calibratedAt: '2026-09-01T00:00:00.000Z',
    }),
  }),
  Object.freeze({
    siteId: 'RS-W09-CULVERT',
    areaId: 'demo-ward-09',
    label: Object.freeze({ en: 'Culvert marker post (calibration expired)', hi: 'पुलिया निशान खंभा (कैलिब्रेशन समाप्त)' }),
    calibration: Object.freeze({
      cameraId: 'RS-W09-CULVERT',
      referenceObjects: Object.freeze([Object.freeze({ id: 'culvert-post', heightCm: 100 })]),
      residualErrorFraction: 0.05,
      validForDays: 180,
      version: 1,
      calibratedBy: 'demo-survey-team',
      calibratedAt: '2025-06-01T00:00:00.000Z',
    }),
  }),
]);

/**
 * Synthetic evidence fixtures for the fixture provider. Times are relative (`minutesAgo`)
 * so the demo works on any day. Elevation is the representative low point of the area
 * against the local mean, used only to say whether a site is low lying.
 */
export const DEMO_EVIDENCE_FIXTURES = Object.freeze({
  'demo-ward-01': Object.freeze({
    rain: Object.freeze({ mmPerHour: 42, minutesAgo: 15 }),
    gauges: Object.freeze([]),
    elevation: Object.freeze({ siteM: 101.2, localMeanM: 102.0 }),
  }),
  'demo-ward-02': Object.freeze({
    rain: Object.freeze({ mmPerHour: 8, minutesAgo: 20 }),
    gauges: Object.freeze([]),
    elevation: Object.freeze({ siteM: 104.5, localMeanM: 104.6 }),
  }),
  'demo-ward-07': Object.freeze({
    rain: Object.freeze({ mmPerHour: 12, minutesAgo: 10 }),
    gauges: Object.freeze([Object.freeze({ gaugeId: 'G-W07-DRAIN', depthCm: 18, minutesAgo: 8 })]),
    elevation: Object.freeze({ siteM: 99.8, localMeanM: 100.1 }),
  }),
  'demo-ward-09': Object.freeze({
    rain: null,
    gauges: Object.freeze([]),
    elevation: null,
  }),
});

/**
 * What a reporter without a reference marker can say about the water. These bands are
 * shown to reviewers as context only: the estimation service never turns them into a
 * depth, and on their own they can raise at most a `watch`.
 */
export const VISUAL_DEPTH_BANDS = Object.freeze(['wet_road', 'ankle', 'knee', 'waist', 'above_waist']);

export const READING_TOLERANCE_OPTIONS_CM = Object.freeze([2, 5, 10]);
