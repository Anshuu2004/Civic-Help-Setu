/**
 * SYNTHETIC areas, wards and departments for the complaint triage workflow (#2752).
 *
 * These are made-up demo boundaries. They are not real municipal wards, and the
 * department ids are the placeholders from multilingualComplaintTriageService.js. A
 * deployment passes its own table to createComplaintTriageHandler({ areas }) and must
 * have it checked by the responsible municipal body.
 *
 * `routingJurisdiction` names the jurisdiction whose official department rules (in
 * grievanceDepartmentRoutingService.js) apply to the area. The synthetic areas have
 * none, so the dashboard marks every rule as "not verified for this area".
 */
import { DEFAULT_DEPARTMENTS } from '../services/multilingualComplaintTriageService.js';
import { GRIEVANCE_CATEGORIES } from '../services/grievanceClassificationService.js';

const ALL_DEPARTMENTS = Object.freeze({ ...DEFAULT_DEPARTMENTS });

/** Ward N-03 has no drainage department, to show the "no department for category" rule. */
const NO_DRAINAGE = Object.freeze(Object.fromEntries(Object.entries(DEFAULT_DEPARTMENTS).filter(([category]) => category !== 'drainage_flooding')));

export const DEMO_COMPLAINT_AREAS = Object.freeze([
  Object.freeze({
    id: 'demo-north',
    synthetic: true,
    routingJurisdiction: null,
    wards: Object.freeze([
      Object.freeze({ id: 'N-01', departments: ALL_DEPARTMENTS }),
      Object.freeze({ id: 'N-02', departments: ALL_DEPARTMENTS }),
      Object.freeze({ id: 'N-03', departments: NO_DRAINAGE }),
    ]),
  }),
  Object.freeze({
    id: 'demo-south',
    synthetic: true,
    routingJurisdiction: null,
    wards: Object.freeze([
      Object.freeze({ id: 'S-01', departments: ALL_DEPARTMENTS }),
      Object.freeze({ id: 'S-02', departments: ALL_DEPARTMENTS }),
    ]),
  }),
]);

/**
 * The grievance routing category each placeholder department belongs to, so the
 * dashboard can show the matching rule (source and verification date) from
 * grievanceDepartmentRoutingService.js. `null` means no rule exists.
 */
export const DEPARTMENT_ROUTING_CATEGORY = Object.freeze({
  'dept.roads': GRIEVANCE_CATEGORIES.ROADS_AND_INFRASTRUCTURE,
  'dept.water': GRIEVANCE_CATEGORIES.WATER_AND_SEWERAGE,
  'dept.sanitation': GRIEVANCE_CATEGORIES.MUNICIPAL_SANITATION,
  'dept.electrical': GRIEVANCE_CATEGORIES.ELECTRICITY_AND_POWER,
  'dept.drainage': GRIEVANCE_CATEGORIES.WATER_AND_SEWERAGE,
  'dept.general': null,
});
