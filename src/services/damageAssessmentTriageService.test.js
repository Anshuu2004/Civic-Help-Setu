import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  ROLE_PERMISSIONS,
  SEVERITY,
  TriageError,
  chainDigest,
  createDamageTriage,
} from './damageAssessmentTriageService';

// Everything here is SYNTHETIC: invented zones, scores and people. No real event or imagery.
const NOW = Date.parse('2026-12-08T12:00:00Z');
const EVENT = { eventId: 'evt-test-1', startedAt: '2026-12-01T00:00:00Z' };
const iso = (ms) => new Date(ms).toISOString();
const daysAgo = (d) => iso(NOW - d * 86400000);

const admin = { id: 'adm', role: 'admin' };
const gw = { id: 'gw', role: 'gateway' };
const col1 = { id: 'col-1', role: 'field_collector' };
const col2 = { id: 'col-2', role: 'field_collector' };
const insp = { id: 'insp-1', role: 'inspector' };
const sup = { id: 'sup-1', role: 'supervisor' };
const planner = { id: 'plan-1', role: 'planner' };
const resident = { id: 'res-1', role: 'resident' };
const auditor = { id: 'aud', role: 'auditor' };

function make(config) {
  const t = createDamageTriage({ now: () => iso(NOW), event: EVENT, config });
  t.registerZones(admin, [
    { zoneId: 'Z1', lat: 10.0123, lng: 20.0456, exposure: { criticalFacilities: 0, populationBand: 1 } },
    { zoneId: 'Z2', lat: 10.1, lng: 20.1, exposure: { criticalFacilities: 2, populationBand: 3, vulnerableGroupsPresent: true } },
    { zoneId: 'Z3', lat: 10.2, lng: 20.2 },
  ]);
  t.authorizeSource(admin, { sourceId: 'src-a', licenseRef: 'synthetic-license-001', kinds: ['optical_change', 'sar_change'] });
  return t;
}

const layer = (over = {}) => ({ layerId: 'L1', sourceId: 'src-a', kind: 'optical_change', zoneId: 'Z1', capturedAt: daysAgo(1), changeScore: 0.8, cloudCover: 0.1, resolutionM: 10, ...over });
const obs = (over = {}) => ({ evidenceId: 'E1', zoneId: 'Z1', severity: 'severe', capturedAt: daysAgo(1), geoAccuracyM: 10, photoDigests: ['abcdef0123456789'], ...over });

describe('setup validation', () => {
  it('needs a valid event', () => {
    expect(() => createDamageTriage({ event: { eventId: '../x', startedAt: EVENT.startedAt } })).toThrow(/event/);
    expect(() => createDamageTriage({ event: { eventId: 'e', startedAt: 'soon' } })).toThrow(/event/);
    expect(() => createDamageTriage({})).toThrow(TriageError);
  });

  it('registers zones with coarse cells and validates input', () => {
    const t = make();
    const text = JSON.stringify(t.zone(planner, 'Z1'));
    expect(text).toContain('10.01');
    expect(text).not.toContain('10.0123');
    expect(() => t.registerZones(admin, [{ zoneId: 'Z1', lat: 0, lng: 0 }])).toThrow(/already/);
    expect(() => t.registerZones(admin, [{ zoneId: 'bad id', lat: 0, lng: 0 }])).toThrow(/zoneId/);
    expect(() => t.registerZones(admin, [{ zoneId: 'Q', lat: 99, lng: 0 }])).toThrow(/location/);
    expect(() => t.registerZones(admin, [{ zoneId: 'Q', lat: 0, lng: 0, exposure: { populationBand: 9 } }])).toThrow(/populationBand/);
    expect(() => t.registerZones(admin, [])).toThrow(/1 to 5000/);
    expect(() => t.registerZones(planner, [{ zoneId: 'Q', lat: 0, lng: 0 }])).toThrow(/Not permitted/);
  });

  it('only authorized sources with known kinds', () => {
    const t = make();
    expect(() => t.authorizeSource(admin, { sourceId: 's', licenseRef: 'x', kinds: ['optical_change'] })).toThrow(/licenseRef/);
    expect(() => t.authorizeSource(admin, { sourceId: 's', licenseRef: 'synthetic-license', kinds: ['magic'] })).toThrow(/kinds/);
    expect(() => t.authorizeSource(gw, { sourceId: 's', licenseRef: 'synthetic-license', kinds: ['sar_change'] })).toThrow(/Not permitted/);
  });
});

describe('satellite ingest', () => {
  it('accepts a good layer and rejects each bad one with a reason', () => {
    const t = make();
    expect(t.ingestSatellite(gw, layer()).accepted).toBe(true);
    const why = (over) => t.ingestSatellite(gw, layer({ layerId: `L-${Math.random()}`, ...over })).reason;
    expect(why({ sourceId: 'unknown' })).toBe('source_not_authorized');
    expect(why({ kind: 'flood_extent' })).toBe('kind_not_authorized');
    expect(why({ zoneId: 'ZZ' })).toBe('unknown_zone');
    expect(why({ capturedAt: 'x' })).toBe('bad_date');
    expect(why({ capturedAt: '2026-11-01T00:00:00Z' })).toBe('predates_event');
    expect(why({ capturedAt: iso(NOW + 86400000) })).toBe('date_in_future');
    expect(why({ changeScore: 1.2 })).toBe('bad_change_score');
    expect(why({ cloudCover: -0.1 })).toBe('bad_cloud_cover');
    expect(why({ resolutionM: 0 })).toBe('bad_resolution');
    expect(why({ cloudCover: 0.95 })).toBe('too_cloudy');
    expect(why({ layerId: '../x' })).toBe('bad_layer_id');
    expect(t.ingestSatellite(gw, layer()).reason).toBe('duplicate');
    expect(t.ingestSatellite(gw, null).reason).toBe('source_not_authorized');
    expect(() => t.ingestSatellite(col1, layer())).toThrow(/Not permitted/);
  });

  it('SAR layers are not rejected for cloud cover', () => {
    const t = make();
    expect(t.ingestSatellite(gw, layer({ layerId: 'S1', kind: 'sar_change', cloudCover: 1 })).accepted).toBe(true);
  });
});

describe('field evidence', () => {
  it('accepts digests only and rejects raw media and bad data', () => {
    const t = make();
    expect(t.addFieldEvidence(col1, obs()).accepted).toBe(true);
    const why = (over) => t.addFieldEvidence(col1, obs({ evidenceId: `E-${Math.random()}`, ...over })).reason;
    expect(why({ photoDigests: ['data:image/png;base64,AAAA'] })).toBe('photos_must_be_hex_digests');
    expect(why({ photoDigests: Array(11).fill('abcdef0123456789') })).toBe('photos_must_be_hex_digests');
    expect(why({ photo: 'blob' })).toBe('raw_media_not_accepted');
    expect(why({ severity: 'catastrophic' })).toBe('bad_severity');
    expect(why({ zoneId: 'nope' })).toBe('unknown_zone');
    expect(why({ capturedAt: '2026-11-30T00:00:00Z' })).toBe('predates_event');
    expect(why({ capturedAt: iso(NOW + 86400000) })).toBe('date_in_future');
    expect(why({ geoAccuracyM: -3 })).toBe('bad_geo_accuracy');
    expect(t.addFieldEvidence(col1, obs()).reason).toBe('duplicate');
    expect(() => t.addFieldEvidence(insp, obs({ evidenceId: 'x' }))).toThrow(/Not permitted/);
    expect(t.metrics().fieldRejected).toBeGreaterThan(5);
  });

  it('personal details in a note are masked', () => {
    const t = make();
    t.addFieldEvidence(col1, obs({ note: 'Call Ravi on 9876543210 or ravi@example.org about the wall' }));
    const z = JSON.stringify(t.zone(planner, 'Z1'));
    expect(z).not.toContain('9876543210');
    expect(z).not.toContain('example.org');
  });

  it('caps evidence per zone', () => {
    const t = make({ maxEvidencePerZone: 3 });
    for (let i = 0; i < 3; i += 1) t.addFieldEvidence(col1, obs({ evidenceId: `E${i}` }));
    expect(t.addFieldEvidence(col1, obs({ evidenceId: 'E9' })).reason).toBe('zone_evidence_cap');
  });
});

describe('fusion, confidence and uncertainty', () => {
  it('no evidence: unassessed, listed, no damage number', () => {
    const t = make();
    const z = t.zone(planner, 'Z3');
    expect(z.status).toBe('unassessed');
    expect(z.severityEstimate).toBeNull();
    expect(z.explanation).toMatch(/needs a survey/);
    expect(t.triage(planner).zones.map((x) => x.zoneId)).toContain('Z3');
  });

  it('agreeing fresh satellite and two field reports give high confidence and a tight range', () => {
    const t = make();
    t.ingestSatellite(gw, layer({ changeScore: 0.8 }));
    t.addFieldEvidence(col1, obs({ evidenceId: 'A', severity: 'severe' }));
    t.addFieldEvidence(col2, obs({ evidenceId: 'B', severity: 'severe' }));
    const z = t.zone(planner, 'Z1');
    expect(z.confidenceBand).toBe('high');
    expect(z.severityEstimate).toBeGreaterThan(0.7);
    expect(z.severityEstimate).toBeLessThan(0.8);
    expect(z.severityRange.high - z.severityRange.low).toBeLessThan(0.3);
    expect(z.flags).toEqual([]);
    expect(z.needsHumanValidation).toBe(true);
    expect(z.compensationDecision).toBe('never_automated');
  });

  it('conflicting sources are flagged and confidence drops', () => {
    const t = make();
    t.ingestSatellite(gw, layer({ changeScore: 0.9 }));
    t.addFieldEvidence(col1, obs({ evidenceId: 'A', severity: 'none' }));
    t.addFieldEvidence(col2, obs({ evidenceId: 'B', severity: 'none' }));
    const z = t.zone(planner, 'Z1');
    expect(z.flags).toContain('sources_conflict');
    expect(z.confidenceBand).not.toBe('high');
    expect(z.explanation).toMatch(/disagree/);
  });

  it('single-source cases are labelled and have lower confidence than fused ones', () => {
    const t = make();
    t.ingestSatellite(gw, layer({ zoneId: 'Z1' }));
    t.addFieldEvidence(col1, obs({ evidenceId: 'F', zoneId: 'Z2' }));
    const z1 = t.zone(planner, 'Z1');
    const z2 = t.zone(planner, 'Z2');
    expect(z1.flags).toContain('satellite_only');
    expect(z2.flags).toEqual(expect.arrayContaining(['field_only', 'single_collector']));
    const fused = make();
    fused.ingestSatellite(gw, layer());
    fused.addFieldEvidence(col1, obs({ evidenceId: 'A' }));
    fused.addFieldEvidence(col2, obs({ evidenceId: 'B' }));
    expect(fused.zone(planner, 'Z1').confidence).toBeGreaterThan(z1.confidence);
  });

  it('old evidence counts for less; cloudy and coarse layers count for less', () => {
    const t = make();
    t.ingestSatellite(gw, layer({ layerId: 'fresh', zoneId: 'Z1', capturedAt: daysAgo(0.5) }));
    t.ingestSatellite(gw, layer({ layerId: 'old', zoneId: 'Z2', capturedAt: daysAgo(6) }));
    t.ingestSatellite(gw, layer({ layerId: 'cloud', zoneId: 'Z3', cloudCover: 0.8, resolutionM: 100 }));
    const c = (id) => t.zone(planner, id).confidence;
    expect(c('Z1')).toBeGreaterThan(c('Z2'));
    expect(c('Z1')).toBeGreaterThan(c('Z3'));
  });

  it('one collector reporting many times does not outweigh two collectors', () => {
    const t = make();
    for (let i = 0; i < 6; i += 1) t.addFieldEvidence(col1, obs({ evidenceId: `S${i}`, severity: 'destroyed' }));
    const single = t.zone(planner, 'Z1');
    expect(single.sources.field.collectors).toBe(1);
    expect(single.components.fieldStrength).toBeLessThan(0.6);
    t.addFieldEvidence(col2, obs({ evidenceId: 'T1', severity: 'destroyed' }));
    expect(t.zone(planner, 'Z1').components.fieldStrength).toBeGreaterThan(single.components.fieldStrength);
  });

  it('shows the dates of every source', () => {
    const t = make();
    t.ingestSatellite(gw, layer({ capturedAt: '2026-12-07T08:00:00Z' }));
    t.addFieldEvidence(col1, obs({ capturedAt: '2026-12-07T09:30:00Z' }));
    const z = t.zone(planner, 'Z1');
    expect(z.sources.satellite[0].capturedAt).toBe('2026-12-07T08:00:00.000Z');
    expect(z.sources.satelliteNewest).toBe('2026-12-07T08:00:00.000Z');
    expect(z.sources.field.newest).toBe('2026-12-07T09:30:00.000Z');
  });

  it('is deterministic', () => {
    const t = make();
    t.ingestSatellite(gw, layer());
    t.addFieldEvidence(col1, obs());
    expect(JSON.stringify(t.triage(planner))).toBe(JSON.stringify(t.triage(planner)));
  });
});

describe('triage ranking', () => {
  it('ranks by precautionary severity and exposure; ties break by zone id', () => {
    const t = make();
    t.ingestSatellite(gw, layer({ layerId: 'a', zoneId: 'Z1', changeScore: 0.9 }));
    t.ingestSatellite(gw, layer({ layerId: 'b', zoneId: 'Z2', changeScore: 0.9 }));
    const list = t.triage(planner).zones;
    expect(list[0].zoneId).toBe('Z2');
    expect(list[0].priority).toBeGreaterThan(list[1].priority);
    expect(list[list.length - 1].zoneId).toBe('Z3');
    const flat = make();
    expect(flat.triage(planner).zones.map((z) => z.zoneId)).toEqual(['Z2', 'Z1', 'Z3']);
  });

  it('an uncertain high-damage zone is not ranked below a certain mild one (precautionary)', () => {
    const t = make();
    t.ingestSatellite(gw, layer({ layerId: 'hi', zoneId: 'Z1', changeScore: 0.9, cloudCover: 0.8, resolutionM: 100 }));
    t.ingestSatellite(gw, layer({ layerId: 'lo', zoneId: 'Z3', changeScore: 0.3 }));
    t.addFieldEvidence(col1, obs({ evidenceId: 'm1', zoneId: 'Z3', severity: 'minor' }));
    t.addFieldEvidence(col2, obs({ evidenceId: 'm2', zoneId: 'Z3', severity: 'minor' }));
    const byId = Object.fromEntries(t.triage(planner).zones.map((z) => [z.zoneId, z.priority]));
    expect(byId.Z1).toBeGreaterThan(byId.Z3);
  });

  it('limit and minPriority work and are validated', () => {
    const t = make();
    expect(t.triage(planner, { limit: 1 }).zones).toHaveLength(1);
    expect(t.triage(planner, { minPriority: 99 }).zones).toHaveLength(0);
    expect(() => t.triage(planner, { limit: 0 })).toThrow(/limit/);
    expect(() => t.triage(resident)).toThrow(/Not permitted/);
  });

  it('every triage result carries the no-compensation notice', () => {
    const r = make().triage(planner);
    expect(r.compensationDecision).toBe('never_automated');
    expect(r.notice).toMatch(/never decides compensation/);
    expect(r.zones.every((z) => z.compensationDecision === 'never_automated' && z.advisory)).toBe(true);
  });
});

describe('human validation and reassessment', () => {
  function withEvidence() {
    const t = make();
    t.ingestSatellite(gw, layer());
    t.addFieldEvidence(col1, obs());
    return t;
  }

  it('an inspector validates; the result is marked validated with no uncertainty', () => {
    const t = withEvidence();
    const z = t.validateZone(insp, 'Z1', 'moderate', 'Walked the zone and checked 12 buildings.');
    expect(z.status).toBe('validated');
    expect(z.severityEstimate).toBe(SEVERITY.moderate);
    expect(z.severityRange).toEqual({ low: 0.5, high: 0.5 });
    expect(z.validation.by).toBe('insp-1');
    expect(z.needsHumanValidation).toBe(false);
    expect(z.explanation).toMatch(/inspector has confirmed/);
  });

  it('role, own-evidence and input checks on validation', () => {
    const t = withEvidence();
    expect(() => t.validateZone(planner, 'Z1', 'severe', 'planner cannot validate this')).toThrow(/Not permitted/);
    expect(() => t.validateZone({ id: 'col-1', role: 'inspector' }, 'Z1', 'severe', 'validating my own report')).toThrow(/Not permitted/);
    expect(() => t.validateZone(insp, 'Z1', 'huge', 'unknown severity value here')).toThrow(/severity/);
    expect(() => t.validateZone(insp, 'Z1', 'severe', 'short')).toThrow(/at least/);
    expect(() => t.validateZone(insp, 'nope', 'severe', 'a long enough rationale')).toThrow(/not found/);
  });

  it('residents can ask for a re-check; a supervisor decides; re-inspection clears validation', () => {
    const t = withEvidence();
    t.validateZone(insp, 'Z1', 'minor', 'Checked from the road only.');
    const r = t.requestReassessment(resident, 'Z1', 'Several houses on our lane have cracks in the walls.');
    expect(t.zone(planner, 'Z1').flags).toContain('reassessment_requested');
    expect(() => t.resolveReassessment(insp, r.id, true, 'inspectors cannot resolve requests')).toThrow(/Not permitted/);
    const res = t.resolveReassessment(sup, r.id, true, 'Scheduled a second walk of the lane.');
    expect(res.status).toBe('reinspection_scheduled');
    expect(t.zone(planner, 'Z1').status).toBe('estimated');
    expect(() => t.resolveReassessment(sup, r.id, false, 'resolving a second time')).toThrow(/already/);
    expect(() => t.requestReassessment(resident, 'Z1', 'x')).toThrow(/at least/);
    expect(() => t.requestReassessment(planner, 'Z1', 'planner cannot request')).toThrow(/Not permitted/);
  });

  it('a validation closes pending requests for that zone', () => {
    const t = withEvidence();
    const r = t.requestReassessment(resident, 'Z1', 'Please look at the north side again.');
    t.validateZone(insp, 'Z1', 'severe', 'Checked the north side as asked.');
    expect(() => t.resolveReassessment(sup, r.id, false, 'already covered by validation')).toThrow(/already/);
  });
});

describe('configuration, retention, audit', () => {
  it('config changes are versioned, validated and reversible', () => {
    const t = make();
    t.ingestSatellite(gw, layer());
    const before = t.zone(planner, 'Z1').severityEstimate;
    expect(t.setConfig(admin, { satWeight: 0.1, fieldWeight: 0.9 }, 'Tune after the drill.')).toBe(2);
    expect(() => t.setConfig(admin, { bogus: 1 }, 'Not a real setting here.')).toThrow(/Invalid setting/);
    expect(() => t.setConfig(admin, { damageShare: 0.5 }, 'Shares must add to one.')).toThrow(/add up/);
    expect(() => t.setConfig(admin, { satWeight: 0, fieldWeight: 0 }, 'Both zero is invalid.')).toThrow(/zero/);
    expect(() => t.setConfig(planner, { satWeight: 0.5 }, 'planner cannot change it')).toThrow(/Not permitted/);
    expect(() => t.setConfig(admin, { satWeight: 0.5 }, 'x')).toThrow(/at least/);
    expect(t.zone(planner, 'Z1').configVersion).toBe(2);
    expect(t.rollbackConfig(admin, 1, 'Back to the original weights.')).toBe(3);
    expect(t.zone(planner, 'Z1').severityEstimate).toBe(before);
    expect(() => t.rollbackConfig(admin, 99, 'No such version exists.')).toThrow(/not found/);
    expect(DEFAULT_CONFIG.version).toBe(1);
  });

  it('purges field evidence older than retention, including digests', () => {
    const t = make({ retentionDays: 2 });
    t.addFieldEvidence(col1, obs({ evidenceId: 'old', capturedAt: daysAgo(5) }));
    t.addFieldEvidence(col2, obs({ evidenceId: 'new', capturedAt: daysAgo(1) }));
    expect(() => t.purgeOldEvidence(planner)).toThrow(/Not permitted/);
    expect(t.purgeOldEvidence(admin)).toEqual({ removed: 1 });
    expect(t.zone(planner, 'Z1').sources.field.observations).toBe(1);
  });

  it('audit export is role limited, chained, and holds no free text', () => {
    const t = make();
    t.addFieldEvidence(col1, obs());
    t.validateZone(insp, 'Z1', 'severe', 'Very specific rationale text here.');
    expect(() => t.exportAudit(planner)).toThrow(/Not permitted/);
    const ev = t.exportAudit(auditor);
    expect(ev.map((e) => e.type)).toEqual(expect.arrayContaining(['zones_registered', 'source_authorized', 'zone_validated', 'access_denied']));
    expect(JSON.stringify(ev)).not.toContain('Very specific rationale');
    expect(t.verifyChain().ok).toBe(true);
    const { prev, digest, ...body } = ev[0];
    expect(chainDigest(prev + JSON.stringify({ ...body, actorId: 'x' }))).not.toBe(digest);
  });

  it('no role can both submit evidence and validate or rewrite the audit', () => {
    for (const perms of Object.values(ROLE_PERMISSIONS)) {
      expect(perms.includes('add_field') && perms.includes('validate')).toBe(false);
      expect(perms.includes('ingest_satellite') && perms.includes('configure')).toBe(false);
    }
  });
});

describe('scale', () => {
  it('triages 2000 zones with evidence quickly', () => {
    const t = createDamageTriage({ now: () => iso(NOW), event: EVENT });
    t.registerZones(admin, Array.from({ length: 2000 }, (_, i) => ({ zoneId: `Z${i}`, lat: 10 + i * 0.001, lng: 20, exposure: { populationBand: i % 4 } })));
    t.authorizeSource(admin, { sourceId: 'src-a', licenseRef: 'synthetic-license-001', kinds: ['optical_change'] });
    for (let i = 0; i < 2000; i += 1) t.ingestSatellite(gw, layer({ layerId: `L${i}`, zoneId: `Z${i}`, changeScore: (i % 10) / 10 }));
    const start = Date.now();
    const r = t.triage(planner, { limit: 10 });
    expect(Date.now() - start).toBeLessThan(2000);
    expect(r.total).toBe(2000);
    expect(r.zones[0].priority).toBeGreaterThanOrEqual(r.zones[9].priority);
  });
});
