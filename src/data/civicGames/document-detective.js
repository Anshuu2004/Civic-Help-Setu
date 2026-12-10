// Document Detective (#2975, duplicate #2995).
// Every checklist below belongs to an invented office in an invented case. The lesson is
// the habit (read the checklist for YOUR service and State), not a claim about any real list.
export default {
  slug: 'document-detective',
  issue: 2975,
  title: 'Document Detective: match the papers to the application',
  summary:
    'Five invented cases show why a birth certificate correction, a residence proof, a pension, a ration card and a scholarship each ask for different papers, which ones are optional, and what to do when one is missing.',
  jurisdiction: 'India. Requirements are set by each service and each State, so the checklists here are invented examples.',
  fictional:
    'Meera, Imran, Kavita, Joseph and Sunita are invented people, and the offices and checklists are made up for practice. Your own application has its own list: always read it first.',
  sources: [
    {
      label: 'National Scholarship Portal: scholarship schemes and what each one asks for',
      url: 'https://scholarships.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'Civil Registration System (births and deaths), Registrar General of India',
      url: 'https://crsorgi.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'National Food Security Portal (ration cards are issued by State governments)',
      url: 'https://nfsa.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'National Social Assistance, Department of Rural Development (pensions differ by scheme and State)',
      url: 'https://rural.gov.in/',
      checkedOn: '2026-12-10',
    },
  ],
  rounds: [
    {
      type: 'match',
      prompt: 'Meera needs a mistake in her daughter\'s name corrected on a birth record. Her invented office checklist lists the papers below. Put each one under the job it does.',
      scenario: 'Practice case 1: birth certificate correction at the invented "Riverside Registrar Office".',
      bins: [
        { id: 'identity', label: 'Shows who is applying' },
        { id: 'proof', label: 'Shows what the correct name is' },
        { id: 'link', label: 'Links the applicant to the child' },
      ],
      items: [
        { id: 'id-card', text: 'A photo identity card of the parent', bin: 'identity', explain: 'The office needs to know the person asking is who they say they are.' },
        { id: 'school', text: 'An early school record with the correct name', bin: 'proof', explain: 'An older record made by someone else supports the corrected spelling.' },
        { id: 'hospital', text: 'The hospital discharge slip from the birth', bin: 'link', explain: 'It ties this child, this parent and this date together.' },
        { id: 'vaccine', text: 'The child\'s vaccination card showing the correct name', bin: 'proof', explain: 'Another independent record that carries the correct name.' },
      ],
      why: 'Each paper has a job. When you know the job, you can tell which other paper could do it if one is missing.',
    },
    {
      type: 'choose',
      prompt: 'Imran has moved to a rented room and needs a residence proof. His invented checklist says "any one paper from List A, or a landlord letter with a rent receipt". He has no electricity bill in his name. What should he do first?',
      scenario: 'Practice case 2: a residence certificate at the invented "Greenfield Ward Office".',
      options: [
        { id: 'ask', text: 'Check List A for other papers that could work, and ask the office or its helpline whether the landlord letter is accepted in his case.', explain: 'Right. The list names alternatives, and the office is the one who decides what it accepts.' },
        { id: 'borrow', text: 'Use a neighbour\'s electricity bill, since the address is nearly the same.', explain: 'A paper that is not yours does not prove where you live, and presenting it can be a serious problem.' },
        { id: 'skip', text: 'Give up, because a bill is the only proof there is.', explain: 'No single paper works for every service, and this checklist names a different route.' },
        { id: 'edit', text: 'Ask a shop to change the name on an old bill.', explain: 'Altered papers are a fraud. Ask for the genuine alternative instead.' },
      ],
      answer: 'ask',
      why: 'When a paper is missing, look for the alternatives the office itself lists, and ask the office. Never borrow or alter papers.',
    },
    {
      type: 'match',
      prompt: 'Kavita, 67, is applying for an old-age pension at the invented "Hillview Block Office". Sort each item on its checklist as must-have or optional.',
      scenario: 'Practice case 3: pension application. The checklist is invented; real pension schemes differ by State.',
      bins: [
        { id: 'must', label: 'Must have (the office will not process without it)' },
        { id: 'optional', label: 'Optional (helps, or only if it applies)' },
      ],
      items: [
        { id: 'age', text: 'A paper that shows her date of birth', bin: 'must', explain: 'The pension depends on age, so the office has to see it.' },
        { id: 'bank', text: 'Her own bank account details for the payment', bin: 'must', explain: 'The money has to go to an account in her name.' },
        { id: 'disability', text: 'A disability certificate', bin: 'optional', explain: 'Only needed if she is also claiming under a disability category.' },
        { id: 'photo', text: 'One recent passport photograph', bin: 'must', explain: 'The invented form asks for a photograph on the application.' },
        { id: 'letter', text: 'A letter from a ward member supporting her', bin: 'optional', explain: 'The checklist says it is helpful but not needed to apply.' },
      ],
      why: 'A checklist usually says which papers are mandatory and which depend on your case. Do not hold back an application because you lack an optional paper.',
    },
    {
      type: 'choose',
      prompt: 'Joseph\'s family is applying for a ration card at the invented "Lakeside Food Office". The checklist wants a proof of address. The office staff say a rent agreement is fine. A friend says a rent agreement is never enough. Whose word do you follow?',
      scenario: 'Practice case 4: ration card, where the State food department sets the rules.',
      options: [
        { id: 'official', text: 'The office checklist or the State food department site, because ration card rules are set by the State.', explain: 'Right. The State that issues the card decides what it accepts.' },
        { id: 'friend', text: 'The friend, since they went through it last year.', explain: 'Their State, year or scheme may have been different, and rules change.' },
        { id: 'agent', text: 'A paid agent who says they know a shortcut.', explain: 'Official checklists are free. Be careful with anyone who charges for a "shortcut".' },
        { id: 'guess', text: 'Take every paper you own and hope some work.', explain: 'Carrying everything risks losing originals. Take what the list asks for, with photocopies.' },
      ],
      answer: 'official',
      why: 'Requirements are service- and State-specific. The authority that issues the document is the one to ask.',
    },
    {
      type: 'order',
      prompt: 'Sunita\'s daughter is applying for a scholarship at the invented "Northfield Scholarship Cell". Put the preparation steps in a sensible order.',
      scenario: 'Practice case 5: scholarship application.',
      steps: [
        { id: 'read', text: 'Read the scholarship\'s official notice and note which papers it asks for' },
        { id: 'list', text: 'Tick off which papers you already have and which are missing' },
        { id: 'alt', text: 'For each missing paper, find out what the notice allows instead, or how to get it' },
        { id: 'copy', text: 'Make clear copies and keep the originals safe at home' },
        { id: 'submit', text: 'Submit before the last date and keep the acknowledgement' },
      ],
      orderNote: 'Offices and schemes differ, but reading the official notice first and keeping the acknowledgement last is a safe habit everywhere.',
      why: 'Starting from the official notice saves trips. Missing papers are easiest to fix early, not on the last day.',
    },
    {
      type: 'choose',
      prompt: 'A website offers "document services" and asks you to upload your Aadhaar, bank statement and photograph to "check your eligibility" for a scheme. What is the safest response?',
      scenario: 'Practice case 6: a request for papers online.',
      options: [
        { id: 'official', text: 'Do not upload. Use the scheme\'s own government portal or office, and check the web address ends in gov.in or nic.in.', explain: 'Right. Share papers only on the official channel for that scheme.' },
        { id: 'upload', text: 'Upload everything. A professional-looking site must be genuine.', explain: 'Looks prove nothing. Copies of papers can be misused.' },
        { id: 'half', text: 'Upload only the bank statement.', explain: 'A bank statement is private financial information. Do not share it with an unknown site.' },
        { id: 'share', text: 'Send the papers by a messaging app to the "helper".', explain: 'You cannot take them back once they are sent.' },
      ],
      answer: 'official',
      why: 'This game itself asks for no papers and no personal details. Real applications should only go through the official channel.',
    },
    {
      type: 'order',
      prompt: 'Imran\'s office will not accept his landlord letter because it has no date. Put the steps for fixing it in order.',
      scenario: 'Practice case 7: fixing a paper that was turned down.',
      steps: [
        { id: 'ask', text: 'Ask the office to tell you exactly why the paper was not accepted' },
        { id: 'fix', text: 'Ask the landlord to issue a corrected letter with the date' },
        { id: 'check', text: 'Check the new letter against the checklist before leaving home' },
        { id: 'back', text: 'Return to the office and ask for the acknowledgement again' },
      ],
      orderNote: 'The wording of the steps will change from office to office, but asking for the reason first is useful in all of them.',
      why: 'A rejection usually has a specific reason. Asking for it, in writing if you can, turns a "no" into a to-do list.',
    },
  ],
};
