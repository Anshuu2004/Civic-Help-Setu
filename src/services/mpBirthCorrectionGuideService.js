export const MP_BIRTH_CORRECTION_PROVENANCE = Object.freeze({
  state: 'Madhya Pradesh',
  statute: 'Registration of Births and Deaths (RBD) Act, 1969 — Section 15 (Correction) vs Section 13 (Delayed Registration)',
  lastVerified: '2026-12-03',
  disclaimer:
    'Informational guidance only. Civic Help Setu does not submit applications, claim live government portal integration, or promise approval or completion times.'
});

export const MP_OFFICIAL_SOURCES = Object.freeze([
  {
    id: 'mp-enagarpalika',
    name: 'MP e-Nagar Palika Portal (Urban Local Bodies)',
    url: 'https://www.mpenagarpalika.gov.in',
    scope: 'Urban municipal corporations, Nagar Palikas, and Nagar Parishads in Madhya Pradesh',
    lastVerified: '2026-12-03',
    verified: true
  },
  {
    id: 'crsorgi',
    name: 'Civil Registration System (CRS) — Office of the Registrar General, India',
    url: 'https://crsorgi.gov.in',
    scope: 'National civil registration framework under the RBD Act, 1969',
    lastVerified: '2026-12-03',
    verified: true
  },
  {
    id: 'mp-gov',
    name: 'Government of Madhya Pradesh Official Portal',
    url: 'https://mp.gov.in',
    scope: 'State department directory and district administration links',
    lastVerified: '2026-12-03',
    verified: true
  }
]);

export const MP_REGISTRAR_ROUTES = Object.freeze({
  urban: {
    id: 'urban',
    label: 'Urban Area (Nagar Nigam / Nagar Palika / Nagar Parishad)',
    responsibleAuthority: 'Registrar of Births and Deaths, Municipal Corporation / Urban Local Body',
    department: 'Urban Administration & Development Department / Local Municipal Body, Madhya Pradesh',
    routeSteps: [
      'Confirm the birth was registered in the urban local body where the birth occurred (not a new registration).',
      'Check MP e-Nagar Palika (mpenagarpalika.gov.in) to see whether online Section 15 correction requests are enabled for your specific municipality.',
      'If online correction is unavailable for your municipality, submit a written Section 15 correction application with supporting documents at the local Registrar / Nagar Nigam counter.',
      'Collect the acknowledgement receipt and follow up with the local Registrar or District Registrar if no update is recorded.'
    ],
    officialSourceId: 'mp-enagarpalika',
    localitySpecificNote:
      'Locality-specific / unverified: Whether online Section 15 submission is active varies by individual Nagar Nigam or Nagar Palika.'
  },
  rural: {
    id: 'rural',
    label: 'Rural Area (Gram Panchayat)',
    responsibleAuthority: 'Registrar of Births and Deaths (Gram Panchayat Secretary / Local Registrar)',
    department: 'Panchayat & Rural Development / Directorate of Economics & Statistics, Madhya Pradesh',
    routeSteps: [
      'Confirm an existing birth entry exists in the Gram Panchayat register for the place of birth.',
      'Submit a written Section 15 correction request to the local Gram Panchayat Registrar where the birth was recorded.',
      'Attach non-medical documentary proof matching the requested correction and obtain a dated acknowledgement.',
      'Escalate to the Block / District Registrar (District Statistical Office) if local clarification is needed.'
    ],
    officialSourceId: 'crsorgi',
    localitySpecificNote:
      'Locality-specific / unverified: Rural correction submissions are typically handled offline at the Gram Panchayat Registrar office; confirm local counter hours before visiting.'
  },
  hospital: {
    id: 'hospital',
    label: 'Hospital / Institutional Birth Entry',
    responsibleAuthority: 'Hospital Medical Record / Registration Desk & Jurisdictional Local Registrar',
    department: 'Health Institution Reporting Unit & Local Registrar of Births and Deaths',
    routeSteps: [
      'Verify whether the clerical error originated in the hospital birth report or in the municipal/panchayat register.',
      'Request an institutional correction memo or hospital birth-register extract from the facility where the birth occurred (without sharing unnecessary medical history).',
      'Submit the Section 15 correction application with the hospital extract to the jurisdictional Registrar (Urban or Rural) holding the official register.'
    ],
    officialSourceId: 'crsorgi',
    localitySpecificNote:
      'Locality-specific / unverified: Hospitals report births to the local Registrar; statutory Section 15 register amendments are approved by the Registrar.'
  }
});

export const MP_CORRECTION_CATEGORIES = Object.freeze([
  {
    id: 'clerical_spelling',
    label: 'Spelling or typographical error in existing record',
    legalBasis: 'Section 15 of the RBD Act, 1969 (clerical or formal error in register)',
    distinctionNote: 'Applies only when a birth registration entry already exists. If no entry was ever made, use Delayed Registration (Section 13) instead.',
    conditionalDocuments: [
      { label: 'Copy/reference of existing Birth Certificate or Registration Number', status: 'required' },
      { label: 'Hospital birth slip or institutional record showing correct spelling', status: 'conditional' },
      { label: 'School admission / bonafide record (if applicable for older children)', status: 'conditional' },
      { label: 'Notarized affidavit if requested by the local Registrar', status: 'locality-specific' }
    ],
    feeGuidance: 'Locality-specific / unverified: Official correction or certified-copy fees are set by state rules and local bodies; confirm exact fee at the Registrar counter before paying.'
  },
  {
    id: 'parent_name_correction',
    label: 'Correction to parent name spelling in existing record',
    legalBasis: 'Section 15 of the RBD Act, 1969',
    distinctionNote: 'Correction of an erroneous entry differs from adoption or custody changes, which require separate legal orders.',
    conditionalDocuments: [
      { label: 'Copy/reference of existing Birth Certificate', status: 'required' },
      { label: 'Supporting public/school/marriage record showing consistent parent name (do not upload Aadhaar/OTP online)', status: 'conditional' },
      { label: 'Sworn affidavit / two-witness declaration if required by local Registrar', status: 'locality-specific' }
    ],
    feeGuidance: 'Locality-specific / unverified: Confirm applicable municipal/panchayat processing or extract fee directly with the local Registrar.'
  },
  {
    id: 'date_of_birth_correction',
    label: 'Date of birth entry error',
    legalBasis: 'Section 15 of the RBD Act, 1969 (strict evidentiary verification)',
    distinctionNote: 'Changing a recorded date of birth is distinct from delayed registration and typically requires primary institutional proof.',
    conditionalDocuments: [
      { label: 'Copy/reference of existing Birth Certificate', status: 'required' },
      { label: 'Original hospital/maternity birth register extract confirming date of occurrence', status: 'conditional' },
      { label: 'Magistrate/SDM order or formal inquiry if required by the local Registrar for major date changes', status: 'locality-specific' }
    ],
    feeGuidance: 'Locality-specific / unverified: Confirm any extract or affidavit stamp requirements locally.'
  },
  {
    id: 'child_name_addition',
    label: 'Adding child name to an unnamed birth registration',
    legalBasis: 'Section 14 of the RBD Act, 1969 (child name addition, distinct from Section 15 error correction)',
    distinctionNote: 'If the birth was registered without the child’s name, this is a Name Addition under Section 14 rather than an error correction.',
    conditionalDocuments: [
      { label: 'Copy/reference of existing unnamed Birth Certificate', status: 'required' },
      { label: 'Written request from parent/guardian to the jurisdictional Registrar', status: 'required' },
      { label: 'Late fee receipt if submitted after the free statutory window (confirm exact MP rule window locally)', status: 'locality-specific' }
    ],
    feeGuidance: 'Locality-specific / unverified: Free within the initial statutory period; confirm late-fee applicability with your local Registrar.'
  }
]);

export const PROHIBITED_SENSITIVE_PATTERNS = [
  /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, // Aadhaar-like 12 digits
  /\b[A-Z]{5}\d{4}[A-Z]\b/i, // PAN
  /\b(?:aadhaar|otp|password|bank\s*account|ifsc|diagnosis|medical\s*history|biometric)\b/i
];

export function hasProhibitedPersonalOrMedicalInput(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  return PROHIBITED_SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));
}

export function buildMpBirthCorrectionGuidance({
  localityType = 'urban',
  categoryId = 'clerical_spelling',
  hasExistingRegistration = true,
  optionalNote = ''
} = {}) {
  if (hasProhibitedPersonalOrMedicalInput(optionalNote)) {
    return {
      ok: false,
      errorCode: 'prohibited_sensitive_input',
      message:
        'Do not enter Aadhaar numbers, PAN, passwords, OTPs, bank details, or medical diagnoses.'
    };
  }

  const route = MP_REGISTRAR_ROUTES[localityType];
  if (!route) {
    return {
      ok: false,
      errorCode: 'invalid_locality_type',
      message: 'Select a valid locality type (urban, rural, or hospital).'
    };
  }

  const category = MP_CORRECTION_CATEGORIES.find((c) => c.id === categoryId);
  if (!category) {
    return {
      ok: false,
      errorCode: 'invalid_category',
      message: 'Select a valid birth-record correction category.'
    };
  }

  const source = MP_OFFICIAL_SOURCES.find((s) => s.id === route.officialSourceId) || MP_OFFICIAL_SOURCES[0];

  if (!hasExistingRegistration) {
    return {
      ok: true,
      mode: 'delayed_registration_redirect',
      provenance: MP_BIRTH_CORRECTION_PROVENANCE,
      route,
      officialSource: source,
      notice:
        'If no birth entry exists in the register yet, Section 15 Correction does NOT apply. You need Delayed Registration under Section 13 of the RBD Act, 1969 through your local Registrar / SDM.',
      followUpOptions: [
        'Ask the local Registrar to check the register or issue a Non-Availability Certificate (NAC / Form 10) before filing a Section 13 delayed registration.',
        'Verify local delayed-registration fee and Magistrate/SDM order requirements with your Nagar Nigam, Nagar Palika, or Gram Panchayat.'
      ]
    };
  }

  return {
    ok: true,
    mode: 'section_15_correction',
    provenance: MP_BIRTH_CORRECTION_PROVENANCE,
    route,
    category,
    officialSource: source,
    allSources: MP_OFFICIAL_SOURCES,
    followUpOptions: [
      'Keep your dated acknowledgement slip or MP e-Nagar Palika reference number.',
      'Follow up with the local Registrar office if no update appears, or contact the District Registrar (District Statistical Office) for escalation.'
    ]
  };
}

