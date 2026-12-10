// Practice form for #2976 (duplicate #2996). Every person, address and paper here is invented.
export default {
  slug: 'residence-certificate-practice',
  issue: 2976,
  title: 'Form-filling practice: a residence certificate request',
  summary:
    'Fill in a pretend residence certificate form for an invented person. You get feedback on each field, fix mistakes, and review the form before a pretend submit. Nothing is sent.',
  jurisdiction: 'India. Real forms differ by State, department and year, so this layout is invented for practice.',
  fictional:
    'Lakshmi Devi Rao, her address and all papers on this page are invented. The form belongs to a made-up "Greenfield Ward Office".',
  privacyCaution:
    'Real forms ask for private details. Share them only on the official portal or at the office, never with a stranger or a website you cannot confirm is official, and never type real details into a practice tool.',
  persona: [
    { id: 'name', label: 'Full name', value: 'Lakshmi Devi Rao' },
    { id: 'dob', label: 'Date of birth', value: '1985-07-14' },
    { id: 'house', label: 'House and street', value: '12 Kumbar Lane, Near the Old Well' },
    { id: 'town', label: 'Town or village', value: 'Greenfield' },
    { id: 'pin', label: 'PIN code', value: '999001' },
    { id: 'category', label: 'Category used in the application', value: 'General' },
    { id: 'moved', label: 'Date she started living at this address', value: '2021-04-01' },
  ],
  documents: [
    { id: 'rent', name: 'Rent agreement (invented), signed 2021-04-01' },
    { id: 'bill', name: 'Electricity bill (invented) in the landlord\'s name' },
    { id: 'photo', name: 'Photo of the applicant (invented)' },
  ],
  fields: [
    { id: 'name', type: 'text', label: 'Applicant\'s full name', hint: 'Write the name exactly as on the persona card, with no short forms.', expectFact: 'name', mistake: 'Names are matched against your papers, so use the full name and spelling every time.' },
    { id: 'dob', type: 'date', label: 'Date of birth', hint: 'Use the date picker or type the date as YYYY-MM-DD.', expectFact: 'dob', mistake: 'Check day and month: swapping them is the most common date mistake.' },
    { id: 'house', type: 'text', label: 'House and street', hint: 'Copy the address line from the persona card.', expectFact: 'house', mistake: 'Leaving out a landmark or house number can send letters to the wrong place.' },
    { id: 'town', type: 'text', label: 'Town or village', hint: 'One place name.', expectFact: 'town', mistake: 'Use the place name the office uses, not a nickname.' },
    { id: 'pin', type: 'text', label: 'PIN code', hint: 'Six digits.', expectFact: 'pin', mistake: 'A wrong digit in the PIN code can delay or lose a reply.' },
    { id: 'category', type: 'select', label: 'Category', hint: 'Pick the category given on the persona card. Do not guess.', options: ['General', 'Other category (not on the card)'], expect: 'General', mistake: 'Pick only the category that applies to the applicant and that she can prove. Wrongly claiming a category can get an application rejected.' },
    { id: 'moved', type: 'date', label: 'Living at this address since', hint: 'Use the date on the persona card.', expectFact: 'moved', mistake: 'The date should match your address proof, not the date you are filling the form.' },
    { id: 'proof', type: 'attachment', label: 'Address proof to attach', hint: 'Choose the paper that shows where she lives.', expect: 'rent', mistake: 'Attach the paper that proves this applicant lives at this address. A photo or someone else\'s bill does not do that job.' },
  ],
  sources: [
    { label: 'CPGRAMS: central public grievance portal, for when an office does not respond', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Department of Administrative Reforms and Public Grievances', url: 'https://darpg.gov.in/', checkedOn: '2026-12-10' },
  ],
};
