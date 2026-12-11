/**
 * Handwritten application layouts for the counter intake workspace (#2756).
 *
 * SYNTHETIC and ILLUSTRATIVE. These are not official forms of any department: they are
 * small field lists that let counter staff type a paper application into the record of
 * src/services/handwrittenCounterIntakeService.js. A deployment replaces them with the
 * fields of the forms its offices really accept, after checking them with the office.
 *
 * Each layout belongs to one counter of the counter journey simulator (#843,
 * src/data/civicCounterJourneyData.js): the journey, the counter where the paper form is
 * handed in, and through the journey the office. The intake page shows that counter and
 * office, and the API only accepts a record for the office of the signed-in staff member.
 *
 * Field types are the service's own ('text' | 'digits' | 'date' | 'phone').
 * `followsFormScript` marks free-text fields that are written in the language of the
 * paper form, so staff can tell the service which script to expect there.
 * No field asks for an identity number (Aadhaar, PAN), a photo or biometrics.
 */
export const INTAKE_FORMS_VERSION = '2026-12-09-synthetic';

const nameFields = [
  { key: 'applicantName', label: 'Applicant name', type: 'text', followsFormScript: true },
  { key: 'guardianName', label: "Parent's or guardian's name", type: 'text', followsFormScript: true },
  { key: 'dateOfBirth', label: 'Date of birth', type: 'date' },
  { key: 'mobileNumber', label: 'Mobile number', type: 'phone' },
  { key: 'address', label: 'Address', type: 'text', followsFormScript: true },
  { key: 'pinCode', label: 'PIN code', type: 'digits' },
];

export const HANDWRITTEN_INTAKE_FORMS = Object.freeze([
  Object.freeze({
    id: 'income-certificate-application',
    version: 1,
    journeyId: 'income-certificate-delhi-south',
    counterId: 'verification',
    title: 'Income certificate application (illustrative layout)',
    fields: Object.freeze([...nameFields, { key: 'purpose', label: 'Purpose of the certificate', type: 'text', followsFormScript: true }]),
  }),
  Object.freeze({
    id: 'driving-licence-application',
    version: 1,
    journeyId: 'driving-licence-delhi-rto',
    counterId: 'learner-check',
    title: 'Driving licence application (illustrative layout)',
    fields: Object.freeze([...nameFields, { key: 'vehicleClass', label: 'Vehicle class applied for', type: 'text' }]),
  }),
]);

export const getIntakeForm = (formId) => HANDWRITTEN_INTAKE_FORMS.find((form) => form.id === formId) || null;
