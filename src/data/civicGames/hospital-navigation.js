// Public Hospital Navigation: Where Should I Go? (#2986).
// The hospital, its desks and its signs are INVENTED. This game teaches which kind of desk or
// route fits a need. It gives no medical advice and no real timings: every public hospital
// has its own layout, hours and rules, so read the signs and ask the help desk.
export default {
  slug: 'hospital-navigation',
  issue: 2986,
  title: 'Public Hospital Navigation: where should I go?',
  summary:
    'IN AN EMERGENCY, do not play: call the national emergency number (112) or go straight to the nearest emergency room. Otherwise, seven invented cases show how to tell emergency care, the registration desk, a referral, the patient help desk and the grievance officer apart, so you go to the right place first.',
  jurisdiction:
    'India. Public hospitals are run by State governments and other bodies, so layout, timings, registration, referral rules and complaint contacts differ by State and by hospital. This game gives no medical advice and states no real timings. Read the signs and ask the help desk at your own hospital.',
  fictional:
    'Asha, Bhaskar, Chitra, Daud, Elsa, Farhan and Girish are invented people. The Riverside District Hospital, its desks and its signs are made up for practice. Nothing here is a real hospital or a real service.',
  sources: [
    {
      label: 'Ministry of Health and Family Welfare, Government of India (health services, schemes and State health department links)',
      url: 'https://mohfw.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'CPGRAMS, the Government of India public grievance portal',
      url: 'https://pgportal.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'National Human Rights Commission, India (complaints about human rights violations)',
      url: 'https://nhrc.nic.in/',
      checkedOn: '2026-12-10',
    },
  ],
  rounds: [
    {
      type: 'choose',
      prompt:
        'First, a safety check. Asha\'s father has collapsed at home and cannot be woken. She is standing near the front of a practice hospital and holding a registration slip. What comes first?',
      scenario: 'Practice case 1: emergency first. In a real emergency do not stop to play a game.',
      options: [
        { id: 'queue', text: 'Join the registration queue and finish the paperwork first.', explain: 'Paperwork should never hold up urgent care. Tell the nearest staff member it is an emergency.' },
        { id: 'forms', text: 'Go home and collect all the papers and cards the family might need.', explain: 'This delays care. Papers can be sorted out after help has started.' },
        { id: 'call', text: 'Call the national emergency number (112) or get him to the nearest emergency room straight away, and tell the staff it is an emergency. The papers can follow.', explain: 'Right. Emergency care comes first, and if you are not sure whether it is an emergency, treat it as one and ask for help.' },
        { id: 'search', text: 'Search the web to decide which hospital is best.', explain: 'Searching takes time. The nearest emergency room or the emergency number is the faster way to get help.' },
      ],
      answer: 'call',
      why: 'Emergency first, paperwork second. This game is for calm situations only and gives no medical advice. If you are unsure whether something is an emergency, call 112 or go to the nearest emergency room and ask.',
    },
    {
      type: 'match',
      prompt:
        'At the invented Riverside District Hospital, Bhaskar reads the signs. Match each need to the desk or route that fits it.',
      scenario: 'Practice case 2: signs and desks. The desks are invented examples. Your hospital will name its own.',
      bins: [
        { id: 'emergency', label: 'Emergency room, straight away' },
        { id: 'registration', label: 'Registration desk for an ordinary visit' },
        { id: 'help', label: 'Patient help desk or enquiry' },
        { id: 'grievance', label: 'Grievance officer or complaint route' },
      ],
      items: [
        { id: 'sudden', text: 'A person has suddenly become very unwell or is badly injured', bin: 'emergency', explain: 'Sudden, serious situations go to the emergency room first. Registration can follow.' },
        { id: 'checkup', text: 'Bhaskar wants to see a doctor for a problem that has been going on for weeks', bin: 'registration', explain: 'An ordinary visit usually starts with registration, then a turn at the right outpatient clinic.' },
        { id: 'lost', text: 'Chitra cannot find which floor the clinic is on and does not know whom to ask', bin: 'help', explain: 'A help or enquiry desk is meant for directions and general questions.' },
        { id: 'complaint', text: 'Daud was charged at a counter for something the notice board says is free, and the staff cannot explain it', bin: 'grievance', explain: 'A complaint about treatment or charges goes to the grievance officer or the complaint route named by the hospital.' },
      ],
      why: 'Knowing which kind of desk does what saves time. Hospitals differ, so look for the signs and ask the help desk if you are not sure.',
    },
    {
      type: 'order',
      prompt:
        'Elsa has a routine visit at the invented outpatient clinic. Put the steps of a typical visit in a sensible order.',
      scenario: 'Practice case 3: an ordinary outpatient visit.',
      steps: [
        { id: 'timing', text: 'Check the notice or ask the hospital for the clinic days and registration rules before travelling' },
        { id: 'register', text: 'Register at the desk with the papers it asks for and take the slip or token' },
        { id: 'wait', text: 'Go to the right clinic and wait for her turn' },
        { id: 'doctor', text: 'See the doctor, and ask what to do next and when to come back' },
        { id: 'next', text: 'Take the note to any tests, pharmacy or follow-up booking the doctor has named' },
      ],
      orderNote:
        'Some hospitals ask for registration online, by appointment or by a card system, and the order of desks differs. Follow the signs and the staff at your own hospital.',
      why: 'A routine visit goes smoothly when you know the desks in order. Check the rules before travelling, keep your slip and write down what the doctor said.',
    },
    {
      type: 'choose',
      prompt:
        'The doctor at a small invented clinic tells Farhan that his mother should be seen at the Riverside District Hospital. He is unsure what to do next. What is the most useful step?',
      scenario: 'Practice case 4: a referral. No medical advice is given here.',
      options: [
        { id: 'just-go', text: 'Go to the bigger hospital without any note and explain it all again from scratch.', explain: 'This can waste time and detail. A note from the first doctor helps the next one.' },
        { id: 'ignore', text: 'Ignore the referral. A big hospital means a long wait.', explain: 'The doctor referred her for a reason. Follow the advice and ask how to get there.' },
        { id: 'note', text: 'Ask the doctor for a written referral note and any reports, ask what the next hospital will need, and ask the referral or help desk there how to be seen.', explain: 'Right. A written note and the reports help the next doctor, and the desk can tell you which clinic or ward to go to.' },
        { id: 'agent', text: 'Pay a man outside to take them to the front of the line.', explain: 'There is no need to pay for a place in a queue. Use the hospital\'s own referral or help desk.' },
      ],
      answer: 'note',
      why: 'A referral works best with a written note, the reports and a question to the help desk about the next step. Ask the doctor about anything medical: this game does not.',
    },
    {
      type: 'choose',
      prompt:
        'At the invented hospital pharmacy, Girish is told a medicine is not in stock and he should buy it outside. He thinks it may be supposed to be available at the hospital. What is a calm and useful step?',
      scenario: 'Practice case 5: a problem at a counter.',
      options: [
        { id: 'argue', text: 'Argue with the pharmacy staff until they give in.', explain: 'This rarely helps. Calm questions help more.' },
        { id: 'help-desk', text: 'Ask politely whether it can be arranged from the hospital store, ask the doctor or the patient help desk what to do, and ask for the answer in writing if the hospital says it is not available.', explain: 'Right. The help desk or doctor can often advise, and a written note helps if you later raise a complaint.' },
        { id: 'stop', text: 'Skip the medicine without asking anyone.', explain: 'Do not skip a medicine the doctor prescribed. Ask the doctor or the help desk what to do.' },
        { id: 'borrow', text: 'Take someone else\'s medicine because it looks the same.', explain: 'This can be unsafe. Only use medicine prescribed for you, and ask the doctor.' },
      ],
      answer: 'help-desk',
      why: 'Ask the doctor or the help desk first, and keep any written answer. If the problem continues, the next step is the hospital\'s grievance officer.',
    },
    {
      type: 'order',
      prompt:
        'Daud was charged a fee that the hospital notice says should not apply, and the counter could not explain why. Put his steps for raising it in a sensible order.',
      scenario: 'Practice case 6: a complaint about a charge.',
      steps: [
        { id: 'facts', text: 'Write down the date, the counter, the amount and what the notice board says, and keep the receipt' },
        { id: 'desk', text: 'Ask the patient help desk or the counter in charge to check and explain the charge' },
        { id: 'officer', text: 'If it is not resolved, take the note to the hospital grievance officer or complaint box and ask for an acknowledgement' },
        { id: 'higher', text: 'If there is no reply in the time stated, write to the next level named by the hospital or the State health department' },
        { id: 'portal', text: 'If it still stands, use the government grievance portal and keep the complaint number' },
      ],
      orderNote:
        'The names of officers, time limits and complaint routes differ by State and hospital. Use the route your hospital displays, and keep every receipt and acknowledgement.',
      why: 'A calm, documented complaint that moves up one level at a time is easier to act on. Treatment decisions are not part of this: raise them with the doctor or the hospital.',
    },
    {
      type: 'choose',
      prompt:
        'Chitra plans to take her child to the invented Riverside hospital next week for a routine visit. She wants to be sure the clinic is open on that day. Which information source should she trust most?',
      scenario: 'Practice case 7: checking local facility information.',
      options: [
        { id: 'old-post', text: 'A post on a social network from two years ago.', explain: 'Old posts may be out of date. Timings change.' },
        { id: 'neighbour', text: 'What a neighbour remembers from their last visit.', explain: 'They may have gone to another clinic or at another time. Confirm.' },
        { id: 'official', text: 'The hospital\'s own notice, website or enquiry desk, with a date on it, and confirmation close to the visit.', explain: 'Right. The hospital knows its own clinic days, and a dated notice or a phone check close to the day is the most reliable.' },
        { id: 'guess', text: 'Assume it is the same as the nearest private clinic.', explain: 'Public and private places set their own timings.' },
      ],
      answer: 'official',
      why: 'Facility information changes, so use the hospital\'s own dated notice or enquiry desk and confirm close to the day. The timings in this game are invented and must not be used.',
    },
  ],
};
