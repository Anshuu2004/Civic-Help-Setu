export class ServiceDocumentNamingHelperService {
  constructor() {
    this.allowedExtensions = ['pdf', 'jpg', 'jpeg', 'png'];
    this.maxSizeMb = 2; // Standard government 2MB upload limit
  }

  generateCompliantFilename(serviceSlug, documentType, applicantSurname) {
    if (!serviceSlug || !documentType) {
      throw new Error('serviceSlug and documentType are required.');
    }

    const cleanService = serviceSlug.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const cleanDoc = documentType.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const cleanSurname = (applicantSurname || 'applicant').toLowerCase().replace(/[^a-z0-9]/g, '');

    return `${cleanService}_${cleanDoc}_${cleanSurname}.pdf`;
  }

  validateFileForUpload(fileMeta = {}) {
    const { filename, sizeBytes } = fileMeta;
    const errors = [];

    if (!filename) {
      errors.push('File name is missing.');
      return { isValid: false, errors };
    }

    const parts = filename.split('.');
    const ext = parts[parts.length - 1].toLowerCase();

    if (!this.allowedExtensions.includes(ext)) {
      errors.push(`Invalid file format '.${ext}'. Only PDF, JPG, and PNG are permitted on government portals.`);
    }

    const sizeMb = sizeBytes / (1024 * 1024);
    if (sizeMb > this.maxSizeMb) {
      errors.push(`File size (${sizeMb.toFixed(2)} MB) exceeds statutory portal upload limit of ${this.maxSizeMb} MB. Please compress your file.`);
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }
}
