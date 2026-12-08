import { describe, it, expect, beforeEach } from 'vitest';
import { ReviewBeforeSubmitService } from './reviewBeforeSubmitService';

describe('ReviewBeforeSubmitService', () => {
  let service;

  beforeEach(() => {
    service = new ReviewBeforeSubmitService();
  });

  const mockSchema = {
    serviceCode: 'IN-PENSION-OLDAGE',
    serviceTitle: 'National Old Age Pension Scheme',
    sections: [
      {
        sectionId: 'applicant_details',
        title: 'Applicant Details',
        fields: [
          { key: 'applicantName', label: 'Full Legal Name', mandatory: true },
          { key: 'age', label: 'Age (Years)', mandatory: true }
        ]
      },
      {
        sectionId: 'bank_details',
        title: 'Disbursement Bank Details',
        fields: [
          { key: 'ifscCode', label: 'Bank IFSC Code', mandatory: true },
          { key: 'branchName', label: 'Branch Name', mandatory: false }
        ]
      }
    ]
  };

  it('compiles full review dossier when all mandatory fields are present', () => {
    const data = {
      applicantName: 'Savitri Bai',
      age: 68,
      ifscCode: 'SBIN0001234'
    };

    const dossier = service.compileReviewDossier(data, mockSchema);
    expect(dossier.success).toBe(true);
    expect(dossier.canSubmit).toBe(true);
    expect(dossier.missingCount).toBe(0);
    expect(dossier.completionPercentage).toBe(75); // 3 out of 4 total fields
    expect(dossier.statutoryDeclaration).toContain('I hereby declare');
  });

  it('blocks submission and flags missing mandatory fields with edit links', () => {
    const incompleteData = {
      applicantName: 'Savitri Bai'
      // missing mandatory age and ifscCode
    };

    const dossier = service.compileReviewDossier(incompleteData, mockSchema);
    expect(dossier.canSubmit).toBe(false);
    expect(dossier.missingCount).toBe(2);

    const applicantSection = dossier.compiledSections[0];
    const ageField = applicantSection.fields.find(f => f.key === 'age');
    expect(ageField.isMissing).toBe(true);
    expect(ageField.editAnchor).toBe('#edit-section-applicant_details');
  });

  it('enforces statutory declaration acceptance check', () => {
    const unconfirmed = service.validateSubmissionConsent(false);
    expect(unconfirmed.allowed).toBe(false);
    expect(unconfirmed.code).toBe('DECLARATION_NOT_ACCEPTED');

    const confirmed = service.validateSubmissionConsent(true);
    expect(confirmed.allowed).toBe(true);
  });
});
