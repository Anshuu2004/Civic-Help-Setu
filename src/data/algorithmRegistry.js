/** Published entries. Add a version to a tool; do not edit an earlier one. */
export const ALGORITHM_REGISTRY = [
  {
    id: 'senior-helper-note',
    versions: [
      {
        version: 1,
        date: '2026-12-01',
        note: 'First entry.',
        changed: ['name', 'owner', 'purpose', 'inputs', 'limitations', 'dataCategories', 'impact', 'reviewDate'],
        entry: {
          name: 'Senior pathway helper note',
          owner: 'Civic Help Setu maintainers',
          purpose: 'Writes a note listing the preparation steps linked to the help a resident asks for.',
          inputs: 'The help tasks the resident ticks on the senior pathway page.',
          limitations: 'Fixed rules over general advice. It knows nothing about a particular office or service.',
          dataCategories: ['No personal data'],
          impact: 'low',
          reviewDate: '2027-06-01',
        },
      },
    ],
  },
];
