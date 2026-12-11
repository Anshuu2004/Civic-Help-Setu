// Household Benefit Matching Board (#3024). Invented household cards use only broad descriptors. The game
// points to the KIND of benefit worth looking into. It never decides eligibility: that is done by each
// scheme's own rules and the State. No ages, income limits or amounts are stated.
export default {
  slug: 'household-benefit-matching-board',
  issue: 3024,
  title: 'Know Your Entitlements: Household Benefit Matching Board',
  summary:
    'Match invented household cards to the kind of benefit worth looking into (pension, food, education, health or worker support), learn which papers are usually asked for and who usually checks them, and practise the steps for checking a scheme on its official page. The game does not decide who is eligible.',
  jurisdiction:
    'India. Each scheme sets its own rules, and many schemes are run or verified by State governments, so papers, forms and offices differ between States. Eligibility is decided by the scheme and the State, not by this game.',
  fictional:
    'The households on the cards, and the offices, are invented and described only in broad words. Nothing here tells you whether any real household qualifies. Read the scheme\'s own official page, and ask the listed office.',
  sources: [
    { label: 'National Food Security Portal (ration cards and food support are handled through State governments)', url: 'https://nfsa.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Education: education and scholarship pages', url: 'https://www.education.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Health and Family Welfare: health schemes and programmes', url: 'https://mohfw.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Rural Development: social assistance and pension schemes (pensions differ by scheme and State)', url: 'https://rural.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Labour and Employment: worker welfare and registration', url: 'https://labour.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Centralised Public Grievance Redress and Monitoring System', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'match',
      prompt: 'Read each invented household card. Which kind of benefit is worth looking into first?',
      scenario: 'Board 1: five household cards. The cards say who the household is in broad words only.',
      bins: [
        { id: 'pension', label: 'Pension or social assistance' },
        { id: 'food', label: 'Food support' },
        { id: 'education', label: 'Education support' },
        { id: 'health', label: 'Health care' },
        { id: 'worker', label: 'Worker support' },
      ],
      items: [
        { id: 'senior', text: 'Card A: a household with a senior member who no longer has regular earnings.', bin: 'pension', explain: 'Worth looking into: pension or social assistance. Eligibility is decided by the scheme\'s own rules and the State, and this game does not decide it. Check the social assistance pages of the rural development ministry and your State social welfare department.' },
        { id: 'grain', text: 'Card B: a household that wants to know whether it can get subsidised foodgrain from a fair price shop.', bin: 'food', explain: 'Worth looking into: food support under the food security law. Eligibility is decided by the scheme\'s rules and your State, not by this game. Check nfsa.gov.in and your State food and civil supplies department.' },
        { id: 'child', text: 'Card C: a household with a school-going child that is worried about school costs.', bin: 'education', explain: 'Worth looking into: education support or a scholarship. Each scheme has its own rules, and the State or the institution may verify them. This game does not decide eligibility. Check the education ministry pages and the scholarship page of the scheme.' },
        { id: 'pregnant', text: 'Card D: a household with a pregnant member who needs check-ups and a place for delivery.', bin: 'health', explain: 'Worth looking into: health programmes for mothers and newborns. Eligibility and services are decided by the scheme\'s own rules and the State health department, not by this game. Check the health ministry pages and ask the nearest public health facility.' },
        { id: 'casual', text: 'Card E: a casual worker without a regular employer, who wants to know about registration and welfare.', bin: 'worker', explain: 'Worth looking into: worker registration and welfare. Eligibility is decided by the scheme\'s rules and the State. This game does not decide it. Check the labour ministry pages and your State labour department or welfare board.' },
      ],
      why: 'A card only points to a kind of benefit to look into. The scheme\'s own rules and the State decide whether a household can actually get it.',
    },
    {
      type: 'match',
      prompt: 'Who usually checks the papers or records for each kind of claim? Match each paper to the office that usually looks at it.',
      scenario: 'Board 2: papers and checkers. Practice only: your own scheme will name its own office.',
      bins: [
        { id: 'food-office', label: 'The State food and civil supplies office' },
        { id: 'school', label: 'The school or the education office' },
        { id: 'health-facility', label: 'A public health facility' },
        { id: 'welfare', label: 'The social welfare office or local body' },
        { id: 'labour-office', label: 'The labour department or a worker welfare board' },
      ],
      items: [
        { id: 'ration-form', text: 'Household details for a ration card application', bin: 'food-office', explain: 'Ration cards are handled by State governments. Which papers are asked for and who verifies them depends on the State. This game does not decide eligibility. Check nfsa.gov.in and your State food department.' },
        { id: 'enrol', text: 'A record that a child is enrolled in school', bin: 'school', explain: 'The school keeps enrolment records and often helps with scholarship forms. The scheme and the State decide what else is needed. This game does not decide eligibility.' },
        { id: 'checkup', text: 'A pregnancy registration or check-up record', bin: 'health-facility', explain: 'Health facilities keep these records and register people for health programmes. Services and rules differ by scheme and State. This game does not decide eligibility. Check the health ministry pages.' },
        { id: 'age-proof', text: 'Proof of identity and residence for a pension application', bin: 'welfare', explain: 'Pension applications are often handled by the State social welfare department or a local body, and the papers asked for depend on the scheme and the State. This game does not decide eligibility.' },
        { id: 'work-proof', text: 'A record or declaration of casual work for worker registration', bin: 'labour-office', explain: 'Worker registration is usually handled by a labour department or a welfare board, and the proof it accepts differs by scheme and State. This game does not decide eligibility. Check the labour ministry pages and your State labour department.' },
      ],
      why: 'Knowing who checks a paper tells you where to ask. The scheme\'s own page names the papers and the office for your State.',
    },
    {
      type: 'choose',
      prompt: 'Card D: a household with a pregnant member. Which is the most useful next step?',
      scenario: 'Board 3: the household is not sure which health programme to look into.',
      options: [
        { id: 'check', text: 'Read the official health ministry and State health department pages, and ask the nearest public health facility which programme fits and what papers are asked for.', explain: 'Right. The scheme\'s own page and the facility give the real rules. Eligibility is decided by the scheme\'s rules and the State, and this game does not decide it.' },
        { id: 'assume', text: 'Assume the household qualifies because the card matches a benefit on the board.', explain: 'The board only points to a kind of benefit. The scheme\'s own rules and the State decide eligibility.' },
        { id: 'agent', text: 'Pay a person who promises to arrange the benefit.', explain: 'Official applications go through the listed office or portal. Be careful about anyone who asks for money to arrange a benefit.' },
        { id: 'wait', text: 'Wait until someone from the government contacts the household.', explain: 'Some schemes reach out, but many need the household to ask. Check the scheme\'s page and the facility.' },
      ],
      answer: 'check',
      why: 'Official pages and the listed office are the place to check. A game board is only a prompt to start looking.',
    },
    {
      type: 'choose',
      prompt: 'Card A: a household with a senior member. Where should the household look for who can apply for a pension scheme?',
      scenario: 'Board 4: the family heard about a pension from a neighbour.',
      options: [
        { id: 'official', text: 'The scheme\'s own official page, or the State social welfare department or the local body that runs it.', explain: 'Right. Who can apply, and what papers are asked for, are written on the scheme\'s own page and differ by scheme and State. This game does not state any age or amount.' },
        { id: 'forward', text: 'A forwarded message that lists the age and amount.', explain: 'Forwarded messages are often out of date or wrong. Use the official page.' },
        { id: 'game', text: 'This game, which will say whether the household qualifies.', explain: 'This game does not decide eligibility, and it states no ages or amounts.' },
        { id: 'neighbour', text: 'Only the neighbour\'s memory of what they were told.', explain: 'A neighbour can point you to the scheme, but the rules differ by scheme and State, so confirm on the official page.' },
      ],
      answer: 'official',
      why: 'Numbers such as ages and amounts change and differ by State, so read them from the scheme\'s official page, not from a game or a message.',
    },
    {
      type: 'choose',
      prompt: 'Card C: a household with a school-going child. What is a sensible way to look into education support?',
      scenario: 'Board 5: the parents want to know about help with school costs.',
      options: [
        { id: 'pages', text: 'Read the education ministry pages and the scheme\'s own portal for who can apply, and ask the school which scheme forms it helps with.', explain: 'Right. Education schemes differ, and the scheme\'s rules and the State decide eligibility. This game does not.' },
        { id: 'one', text: 'Assume one scholarship works for every child and every State.', explain: 'Schemes differ by level, State and institution, so read each one\'s own rules.' },
        { id: 'skip', text: 'Skip reading the page and send a form with guessed details.', explain: 'Guessed details can lead to a rejected form. Read who can apply and what is asked for first.' },
        { id: 'late', text: 'Wait until the school year ends before looking.', explain: 'Schemes have their own application periods, so check the scheme\'s page for dates.' },
      ],
      answer: 'pages',
      why: 'Education support is a family of schemes. The page of the one you are looking at says who can apply, the papers, the dates and who verifies.',
    },
    {
      type: 'order',
      prompt: 'Put the steps for checking a scheme in the usual order.',
      scenario: 'Board 6: how to check a scheme.',
      steps: [
        { id: 'find', text: 'Find the official page of the scheme' },
        { id: 'read', text: 'Read who can apply and what the scheme says about papers and dates' },
        { id: 'gather', text: 'Gather the papers the scheme asks for, using only your own papers' },
        { id: 'apply', text: 'Apply through the office or portal that the scheme lists' },
        { id: 'keep', text: 'Keep the acknowledgement or registration number' },
      ],
      orderNote: 'Forms, offices and portals differ between States and schemes, and some schemes ask you to visit an office first. Follow the order on the scheme\'s own page where it differs.',
      why: 'Reading the official page first saves a wasted trip. The acknowledgement is your record for any follow-up, including a complaint through the office\'s grievance route.',
    },
    {
      type: 'choose',
      prompt: 'Card B: a household asking about food support. What does a good answer say about who decides?',
      scenario: 'Board 7: a volunteer is explaining the board to the household.',
      options: [
        { id: 'state', text: 'The food security scheme\'s own rules and the State decide who is covered, and this game only points to nfsa.gov.in and the State food department.', explain: 'Right. Ration cards and coverage are handled through State governments, so the household should check with its State.' },
        { id: 'volunteer', text: 'The volunteer can confirm that the household is covered.', explain: 'A volunteer can point to the official page, but only the scheme and the State decide coverage.' },
        { id: 'board', text: 'If the board matches the card to food support, the household is covered.', explain: 'The board is a learning prompt. It does not decide eligibility.' },
        { id: 'income', text: 'The household should quote a figure it remembers as the limit.', explain: 'Figures differ by State and over time. Read them from the official page, not from memory.' },
      ],
      answer: 'state',
      why: 'The same words, "who decides", apply to every benefit on the board: the scheme\'s rules and the State.',
    },
  ],
};
