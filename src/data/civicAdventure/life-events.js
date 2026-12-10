// Civic Services Adventure Map (#2973, duplicate #2993). Chapters are invented stories about life events.
// Service facts are kept general and point to the official place to start; they do not claim any State's
// exact steps, fees or documents. Every card names its source by index into `sources`.
export default {
  slug: 'life-events',
  issue: 2973,
  title: 'Civic Services Adventure Map',
  summary:
    'Follow an invented family through five life events: a birth, school, moving home, a first job and retirement. Each chapter unlocks after the ones it depends on, ends with a real-world checklist, and points to the official place to start.',
  jurisdiction: 'India. Services and steps differ by State and local body, so each chapter says where to check yours.',
  fictional: 'The Rao family and their stories are invented. Finishing a chapter does not apply for anything.',
  sources: [
    { label: 'Civil Registration System (births and deaths), Registrar General of India', url: 'https://crsorgi.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Education', url: 'https://www.education.gov.in/', checkedOn: '2026-12-10' },
    { label: 'CPGRAMS: central public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Labour and Employment', url: 'https://labour.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Department of Rural Development (national social assistance schemes)', url: 'https://rural.gov.in/', checkedOn: '2026-12-10' },
    { label: 'National Food Security Portal (ration cards are State services)', url: 'https://nfsa.gov.in/', checkedOn: '2026-12-10' },
  ],
  chapters: [
    {
      id: 'birth',
      title: 'A new baby',
      lifeEvent: 'Birth',
      requires: [],
      story: 'Asha and Ravi Rao have a baby daughter, Meena. A relative says the hospital will "do everything". Asha wants to be sure.',
      cards: [
        { service: 'Birth registration', what: 'Births are recorded with the local registrar. The certificate is the base paper for many later services.', where: 'Ask the hospital where the birth was recorded, and the local registrar of births and deaths. The Civil Registration System site is the national starting point.', source: 0 },
        { service: 'Keeping the first papers safe', what: 'Keep the certificate and the hospital record together. Share copies, not originals.', where: 'At home. Nothing to submit.', source: 0 },
      ],
      takeaways: ['A hospital helping is not the same as the birth being registered: ask to see the registration.', 'Check the name and date on the certificate straight away: mistakes are easier to fix early.'],
      checklist: ['Ask who registers the birth and how you will receive the certificate.', 'Check every detail on the certificate.', 'Keep one copy at home and one with a trusted person.'],
    },
    {
      id: 'school',
      title: 'First day of school',
      lifeEvent: 'School admission',
      requires: ['birth'],
      story: 'Meena is nearly old enough for school. The Raos want to know which papers the school will ask for.',
      cards: [
        { service: 'School admission', what: 'Admission rules and papers are set by the State and the school board. A birth certificate is commonly one of the papers.', where: 'Ask the school and the block or district education office for the current admission rules.', source: 1 },
        { service: 'If admission is refused', what: 'Ask for the reason in writing. A complaint can go to the education office, and the public grievance portal accepts complaints about government services.', where: 'The education office first, then the grievance portal.', source: 2 },
      ],
      takeaways: ['Admission papers depend on the State and school: ask, do not assume.', 'Ask for refusals in writing.'],
      checklist: ['Ask the school for its admission paper list.', 'Check the date of the admission window.', 'Keep copies of every application.'],
    },
    {
      id: 'home',
      title: 'Moving to a new home',
      lifeEvent: 'Moving home',
      requires: ['birth'],
      story: 'The family moves to a rented flat in a new town. Several papers still show the old address.',
      cards: [
        { service: 'Address on your papers', what: 'Each document has its own way to change an address, and the proof it accepts differs. There is no single place that updates all of them.', where: 'Check each issuing office or portal, one document at a time.', source: 2 },
        { service: 'Ration card', what: 'Ration cards are issued by State governments, and moving States usually needs a different process from moving within a town.', where: 'The State food department. The national food security portal explains how the system fits together.', source: 5 },
      ],
      takeaways: ['Make a list of the papers that show your address and update them one by one.', 'A State service needs a State answer: ask the State office.'],
      checklist: ['List every paper with the old address.', 'Check which proof each office accepts.', 'Keep the rent agreement safe, since it is often asked for.'],
    },
    {
      id: 'work',
      title: 'A first job',
      lifeEvent: 'Starting work',
      requires: ['school', 'home'],
      story: 'Years later, Meena gets her first job and receives an offer letter with many terms she does not understand.',
      cards: [
        { service: 'Understanding your terms', what: 'The offer letter and any appointment letter set out pay, hours and deductions. Labour laws set minimum protections, and which apply depends on the kind of work.', where: 'The Ministry of Labour site explains labour laws and where to take a complaint. State labour offices handle many local matters.', source: 3 },
        { service: 'Complaints about an employer', what: 'You can raise a complaint with the labour office of your State, and the public grievance portal takes complaints about government services.', where: 'The State labour office or the grievance portal, depending on who the complaint is about.', source: 2 },
      ],
      takeaways: ['Keep your offer letter and payslips.', 'Ask what each deduction on the payslip is.'],
      checklist: ['Keep the offer letter, appointment letter and payslips.', 'Note who to ask about pay questions.', 'Find the State labour office for your area.'],
    },
    {
      id: 'retire',
      title: 'Planning for later life',
      lifeEvent: 'Retirement',
      requires: ['work'],
      story: 'Decades on, Asha, now retired, wants to know what support might exist for older people.',
      cards: [
        { service: 'Pension and social assistance', what: 'Central and State schemes for older people have their own rules on age, eligibility and papers, and they change. Some are State schemes.', where: 'The district social welfare office, and the national and State scheme pages. Check the current rules and dates.', source: 4 },
        { service: 'Complaints about a delay', what: 'If an application is stuck, ask for its status in writing, and use the grievance portal if the office does not respond.', where: 'The office first, then the grievance portal.', source: 2 },
      ],
      takeaways: ['Schemes differ by State and change: check the current rules.', 'Keep the application acknowledgement.'],
      checklist: ['Ask the district welfare office what schemes exist.', 'Check the age and papers each one asks for.', 'Keep the acknowledgement of every application.'],
    },
  ],
};
