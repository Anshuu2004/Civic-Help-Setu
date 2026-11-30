/**
 * Where to check a document. `checkedOn` is the day someone opened the link and confirmed it loads
 * on the named government domain. It does not vouch for any particular feature of that site.
 */
export const DOCUMENT_CHANNELS = [
  { id: 'aadhaar', document: 'Aadhaar', authority: 'Unique Identification Authority of India', url: 'https://myaadhaar.uidai.gov.in/', checkedOn: '2026-12-01' },
  { id: 'pan', document: 'PAN', authority: 'Income Tax Department', url: 'https://eportal.incometax.gov.in/iec/foservices/', checkedOn: '2026-12-01' },
  { id: 'voter', document: 'Voter ID', authority: 'Election Commission of India', url: 'https://voters.eci.gov.in/', checkedOn: '2026-12-01' },
  { id: 'passport', document: 'Passport', authority: 'Passport Seva, Ministry of External Affairs', url: 'https://www.passportindia.gov.in/', checkedOn: '2026-12-01' },
  { id: 'digilocker', document: 'DigiLocker issued document', authority: 'DigiLocker, Ministry of Electronics and IT', url: 'https://www.digilocker.gov.in/', checkedOn: '2026-12-01' },
];
