// Disability Equality and Reasonable Accommodation Rights Request Builder (#2970).
// Disability is never treated as incapacity here, and no diagnosis or medical detail is asked for or needed to
// explore the options. A request for a reasonable accommodation (a change for a person) is kept separate from a
// complaint about general infrastructure (a barrier for everyone). Section numbers of the Rights of Persons with
// Disabilities Act, 2016 are given from memory of the published Act and must be checked on India Code.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'Ministry of Social Justice and Empowerment', url: 'https://socialjustice.gov.in/', checkedOn: '2026-12-10' },
  { label: 'National Legal Services Authority: free legal aid and DLSA details', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
];

const A14 = {
  ref: 'Article 14',
  kind: 'fundamental',
  why: 'Equality before the law and equal protection of the laws, which applies to State action, including public offices, government schools and public transport run by the State.',
  limits: 'Reasonable classification is allowed, and Article 14 mainly applies to State action rather than to private bodies.',
};
const A21 = {
  ref: 'Article 21',
  kind: 'fundamental',
  why: 'The right to life and personal liberty. Courts have read dignity and a life of meaning into it, which may be relevant to access and independence.',
  limits: 'What it covers in a particular case is decided by courts on the facts.',
};
const A41 = {
  ref: 'Article 41',
  kind: 'directive',
  why: 'The State is to make effective provision, within its economic capacity, for securing the right to work, to education and to public assistance in cases including disablement.',
  limits: 'A Directive Principle guides the State and is not directly enforceable in court. The Act below gives enforceable duties.',
};
const RPWD = (why, limits) => ({
  ref: 'Rights of Persons with Disabilities Act, 2016',
  kind: 'statutory',
  why,
  limits: limits || 'The Act and the rules made under it set out the duties and how they are to be enforced. Section numbers and recent amendments should be checked on India Code, and State rules may add details.',
});
const RA = RPWD(
  'It defines reasonable accommodation as necessary and appropriate modification and adjustment, without imposing a disproportionate or undue burden, to enable a person with a disability to enjoy rights on an equal basis with others (commonly cited as Section 2(y)), and it treats denial of reasonable accommodation as a form of discrimination.',
  'What is reasonable, and when a burden is disproportionate or undue, depends on the facts and the size and resources of the organisation. The Act names categories of disability, and what proof an organisation may ask for in a specific scheme (for example a benefit or reservation) is different from what is needed to ask for an adjustment.',
);
const GRO = {
  ref: 'Grievance redressal officer (government establishments)',
  kind: 'statutory',
  why: 'The Act requires government establishments to appoint a grievance redressal officer, and the complaint can be taken there first (commonly cited as Section 23).',
  limits: 'How private establishments handle complaints differs. Check the establishment\'s notice or website for the name and contact of the officer.',
};
const COMMISSIONER = {
  ref: 'Chief Commissioner and State Commissioner for Persons with Disabilities',
  kind: 'statutory',
  why: 'These offices can look into complaints about the deprivation of rights of persons with disabilities and about non-implementation of the Act. Central establishments generally fall under the Chief Commissioner and State establishments under the State Commissioner.',
  limits: 'Which office is right depends on who runs the establishment, and each State has its own arrangements. Check the official sites for the current office and how to approach it.',
};

const COMMON_UNKNOWNS = [
  'Who runs the place or service (government, a private body, or a mix), and whether it has a named grievance officer.',
  'What exactly makes it hard to take part, in your words, and what adjustment would help.',
  'Whether anyone has been asked before, and what was said.',
];

const SAFE_EVIDENCE = [
  'Describe the barrier and the adjustment you need. You do not have to name a diagnosis or share medical records to start. If an office asks for papers, ask in writing why they are needed and what is the minimum.',
  'Keep a dated copy of your request in a format that works for you, such as print, large print, audio or a saved message, and ask for the reply in an accessible format.',
  'Ask a trusted person to keep a copy, and to attend meetings with you if you wish.',
  'Photos or notes of a barrier in a public place are fine if taken safely. Do not enter restricted areas, and do not confront staff or post accusations about named people online.',
  'Do not alter or delete any document. If you cannot write the request yourself, a helper may write it down for you with your agreement.',
];

const ESC_COMMON = [
  'Ask for a written reply and an acknowledgement, and note the date.',
  'Write to the establishment\'s grievance redressal officer, if it has one, or to the head of the office.',
  'Approach the State Commissioner (for State establishments) or the Chief Commissioner (for central establishments) for Persons with Disabilities, as the official sites explain.',
  'Take advice from a lawyer or the District Legal Services Authority. They can say whether the Act, a Special Court, a High Court under Article 226 or another route fits.',
];

const letter = (title, a, b) => ({
  title,
  paragraphs: [
    'To: [HEAD OF OFFICE / HEAD OF INSTITUTION / GRIEVANCE REDRESSAL OFFICER]. Date: [DATE]. From: [YOUR NAME]. Contact: [A PHONE NUMBER, EMAIL OR ADDRESS YOU PREFER, and the format in which you would like the reply, for example large print, audio, email or a call].',
    'Subject: Request for reasonable accommodation: [ONE-LINE SUBJECT].',
    a,
    b,
    'This request does not need me to share a diagnosis or medical details. If the organisation needs any information to arrange the adjustment, please tell me in writing what is needed and why, and I will consider it. I am also happy to discuss other ways of meeting the need.',
    'Please acknowledge this request and reply in writing by [A REASONABLE DATE YOU CHOOSE]. If you cannot make the adjustment, please tell me the reason in writing and what alternative you can offer, and the name of the grievance officer I can approach. I understand this letter is a request and not a legal petition.',
    'Yours sincerely, [YOUR NAME].',
  ],
});

export default {
  slug: 'disability-accommodation-request-builder',
  issue: 2970,
  title: 'Disability Equality and Reasonable Accommodation Rights Request Builder',
  summary:
    'For a person with a disability, or someone helping, who faces a barrier at a public office, in education, on transport or at work. Choose where the barrier is. The guide explains how Articles 14 and 21 and the Rights of Persons with Disabilities Act, 2016 may be relevant, and gives a request letter template with blanks you fill in yourself. It never asks for a diagnosis, and a person with a disability is not treated as lacking capacity.',
  jurisdiction:
    'India (Constitution of India and the Rights of Persons with Disabilities Act, 2016 and its rules). State rules, the type of establishment and the sector decide the exact grievance office, so those need checking.',
  urgentNote:
    'If anyone is in immediate danger or needs urgent medical help, call 112 (the national emergency number) first. This guide can wait.',
  reviewNote:
    'A qualified legal reviewer has NOT yet checked this guide, and it needs that review before anyone relies on it. It has also not been tested with disabled users or accessibility specialists, which the project still needs. Not covered by this data-driven guide: Indian Sign Language resources (they should be linked here once verified; none are linked yet), a response tracker, State-by-State and sector-by-sector verification of the correct authority, live lookup of a grievance officer, and translation. The guide stores nothing and never asks you to type anything.',
  sources: SOURCES,
  start: 'where',
  nodes: {
    where: {
      type: 'question',
      prompt: 'Where is the barrier?',
      help: 'Pick the nearest one. You can go back and try another. You do not need to say anything about a diagnosis.',
      options: [
        { id: 'public', label: 'A government office or public service, such as an office, counter, form or website', next: 'public-need' },
        { id: 'education', label: 'A school, college, university or exam', next: 'education-need' },
        { id: 'transport', label: 'Public transport, a station, a stop or a ticketing system', next: 'transport-need' },
        { id: 'work', label: 'A job: applying, working, or taking part in a workplace', next: 'work-need' },
        { id: 'general', label: 'A building, road, public place or website that is hard to use for many people', next: 'infrastructure' },
        { id: 'unsure', label: 'I am not sure', next: 'explore' },
      ],
    },
    'public-need': {
      type: 'question',
      prompt: 'What do you need to do?',
      options: [
        { id: 'adjust', label: 'Ask for a change so that I can use the service, such as a different format, help at the counter, or a different way to submit a form', next: 'request-public' },
        { id: 'barrier', label: 'Report a barrier that affects many people, for example a missing ramp or lift or an unreadable website', next: 'infrastructure' },
        { id: 'refused', label: 'I already asked, and was refused or ignored', next: 'refused' },
        { id: 'unsure', label: 'I am not sure', next: 'request-public' },
      ],
    },
    'education-need': {
      type: 'question',
      prompt: 'What do you need to do?',
      options: [
        { id: 'adjust', label: 'Ask for a change so that I or the learner can take part, such as materials in another format, exam arrangements, or a changed class arrangement', next: 'request-education' },
        { id: 'barrier', label: 'Report a barrier that affects many learners, for example no ramp, lift or accessible toilet', next: 'infrastructure' },
        { id: 'refused', label: 'I already asked, and was refused or ignored', next: 'refused' },
        { id: 'unsure', label: 'I am not sure', next: 'request-education' },
      ],
    },
    'transport-need': {
      type: 'question',
      prompt: 'What do you need to do?',
      options: [
        { id: 'adjust', label: 'Ask for help or an arrangement so that I can travel, such as boarding help, seating or information in an accessible format', next: 'request-transport' },
        { id: 'barrier', label: 'Report a barrier that affects many travellers, for example a station without step-free access', next: 'infrastructure' },
        { id: 'refused', label: 'I already asked, and was refused or ignored', next: 'refused' },
        { id: 'unsure', label: 'I am not sure', next: 'request-transport' },
      ],
    },
    'work-need': {
      type: 'question',
      prompt: 'What do you need to do?',
      options: [
        { id: 'adjust', label: 'Ask for a change so that I can apply, work or take part, such as software, a working arrangement or an adjusted process', next: 'request-employment' },
        { id: 'barrier', label: 'Report a barrier in the workplace building or systems that affects many staff', next: 'infrastructure' },
        { id: 'refused', label: 'I already asked, and was refused or ignored', next: 'refused' },
        { id: 'unsure', label: 'I am not sure', next: 'request-employment' },
      ],
    },
    'request-public': {
      type: 'result',
      title: 'Request for a reasonable accommodation at a public office or public service',
      summary:
        'A reasonable accommodation is a change for a person: for example, a form in another format, help at the counter, a different way to submit documents or a changed appointment arrangement. It is different from a general complaint about a building that is hard for everyone. The request can be short, factual and does not need a diagnosis.',
      provisions: [A14, A21, RA, GRO, COMMISSIONER],
      unknowns: [...COMMON_UNKNOWNS, 'Which department or office runs the service, and which grievance officer it names.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Write in a sentence what is hard to do and what change would help. Use the letter template and fill the blanks yourself.', documents: ['A reference number or form name, if the service has one'] },
        { who: 'The head of the office', what: 'Give the request in person or by post or email, and ask for a dated acknowledgement. If written communication is hard, ask whether the request can be taken in another way.' },
        { who: 'The grievance redressal officer', what: 'If there is no reply or the answer is no, write to the officer named for that establishment, with your earlier request attached.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC_COMMON,
      uncertainty:
        'This guide cannot say what an office is bound to provide or whether the burden would be undue. It does not say that any right was violated, and it gives no assurance of any outcome.',
      letter: letter(
        'Letter template: reasonable accommodation request to a public office',
        'I am writing about [THE SERVICE, OFFICE OR FORM, with any reference number]. I have difficulty with [THE BARRIER, in plain words: for example the form is only available in small print, the counter has steps, or the process needs me to [STEP]].',
        'I request the following adjustment: [THE CHANGE YOU ARE ASKING FOR: for example help to complete the form, the form in [FORMAT], a different submission route, or a service from [A GROUND-FLOOR COUNTER]]. I ask that this be provided from [DATE OR NEXT USE] so that I can use the service on an equal basis with others. I have also referred to Article 14 and the Rights of Persons with Disabilities Act, 2016 only so that you know the basis on which I ask.',
      ),
    },
    'request-education': {
      type: 'result',
      title: 'Request for a reasonable accommodation in education',
      summary:
        'Schools, colleges and universities have duties under the Rights of Persons with Disabilities Act, 2016 about inclusive education, and a request can cover study materials, communication, exam arrangements, or physical access for a class. Some benefits (for example fee schemes or reserved seats) have their own paperwork. That is different from asking for an adjustment, which can be requested without a diagnosis in the first instance.',
      provisions: [
        A14,
        A21,
        RPWD('It places duties on educational institutions to be inclusive, including providing reasonable accommodation and making facilities accessible.', 'The details differ for government, aided and private institutions, for boards and exam bodies, and for different stages of schooling. Check the Act and the institution\'s own rules.'),
        RA,
        { ref: 'Article 21A and the Right of Children to Free and Compulsory Education Act, 2009', kind: 'fundamental', why: 'For a child aged six to fourteen, the right to free and compulsory education applies to every child, including a child with a disability.', limits: 'It covers that age group. Specific supports are set by the Act and State rules.' },
        GRO,
        COMMISSIONER,
      ],
      unknowns: [...COMMON_UNKNOWNS, 'The stage of education and which board or university rules apply.', 'Whether the request relates to day-to-day classes, an exam, or a scheme or benefit.', 'Who is making the request: the learner, a parent or guardian, or another helper, and whether the learner has been asked about their wishes.'],
      steps: [
        { who: 'The learner, or a parent or guardian with the learner\'s agreement', what: 'Write what is hard and what adjustment helps. Use the letter template and fill the blanks yourself.', documents: ['The class or course name, or the exam name, in general terms'] },
        { who: 'The head of the institution, or the exam body for an exam arrangement', what: 'Give the request early, in writing, and ask for a dated acknowledgement. Ask what the institution needs, if anything, for an exam arrangement.' },
        { who: 'The grievance redressal officer, and the education office or the university', what: 'If there is no reply or the answer is no, write with your earlier request attached.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC_COMMON,
      uncertainty:
        'Exam bodies and institutions have their own rules for arrangements, and some ask for certificates. This guide cannot say what yours requires. It does not say that any right was violated.',
      letter: letter(
        'Letter template: reasonable accommodation request to an educational institution',
        'I am a [STUDENT / PARENT OR GUARDIAN OF A STUDENT, with the student\'s agreement] at [INSTITUTION], in [CLASS OR COURSE]. I find it hard to [THE BARRIER, in plain words: for example read the printed material, reach the classroom on the upper floor, or follow spoken lectures without a written summary].',
        'I request the following adjustment: [THE CHANGE YOU ARE ASKING FOR: for example materials in [FORMAT], a classroom on the ground floor, [EXTRA TIME / A SCRIBE / ANOTHER EXAM ARRANGEMENT] for [EXAM OR ACTIVITY], or captions or a written summary]. I ask that this be provided from [DATE OR NEXT TERM OR EXAM] so that I can take part on an equal basis with others.',
      ),
    },
    'request-transport': {
      type: 'result',
      title: 'Request for a reasonable accommodation in transport',
      summary:
        'Public transport operators and station managers can be asked for arrangements such as boarding help, a seating arrangement or information in an accessible format. A request is about a change for the traveller. A missing ramp or lift is a general accessibility complaint about infrastructure and has its own route. Rules and standards for accessible transport are set by the Act and by rules and guidelines that change.',
      provisions: [
        A14,
        A21,
        RPWD('It has provisions on accessibility of transport and of the environment generally, and it treats denial of reasonable accommodation as discrimination.', 'The standards and timelines for accessibility are set in rules and guidelines, which differ by mode of transport and can change. Check the current versions.'),
        RA,
        GRO,
        COMMISSIONER,
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Which operator or department runs the service (a bus corporation, a railway, a metro, or a private operator).', 'Whether the barrier is about staff help and information, or about the vehicle or station itself.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Write in a sentence what is hard on the journey and what would help. Use the letter template and fill the blanks yourself.', documents: ['Route, station or service name and the date of travel, in general terms'] },
        { who: 'The station manager or depot manager, or the operator\'s customer care or grievance officer', what: 'Send the request in writing and ask for a reference number and a reply.' },
        { who: 'The department or the regulator for that mode of transport', what: 'If it is not resolved, ask the operator which department oversees it and write there. Check the official site of the operator for the current route.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC_COMMON,
      uncertainty:
        'This guide has not verified the current rules, rights or concessions for each mode of transport. It cannot say what an operator must provide on a given route.',
      letter: letter(
        'Letter template: reasonable accommodation request to a transport operator',
        'I travel, or intend to travel, on [ROUTE, STATION OR SERVICE] on [DATES OR HOW OFTEN]. I find it hard to [THE BARRIER, in plain words: for example board without help, find the platform because information is only visual, or buy a ticket with the available system].',
        'I request the following adjustment: [THE CHANGE YOU ARE ASKING FOR: for example boarding help at [STATION], a reserved seat or space, information in [FORMAT], or a ticketing option that I can use]. I ask that you confirm in writing what can be arranged and how I should ask for it each time.',
      ),
    },
    'request-employment': {
      type: 'result',
      title: 'Request for a reasonable accommodation at work or in a recruitment process',
      summary:
        'An employer, or a recruiting body, can be asked for an adjustment so that a person can apply, take a test or interview, or do the work: for example software, a different test format, a changed workstation or schedule. Disability does not mean that a person cannot work. The Act has provisions on non-discrimination in employment and on equal opportunity policies in establishments, and a request does not have to disclose a diagnosis.',
      provisions: [
        A14,
        { ref: 'Article 16', kind: 'fundamental', why: 'Equality of opportunity in matters of public employment or appointment, for government jobs.', limits: 'It applies to the State as employer. Reservation and other provisions have their own rules, and private jobs are covered by statutes and not by Article 16.' },
        A21,
        RPWD('It has provisions on non-discrimination in employment, on equal opportunity policies and on reasonable accommodation, and it provides for reservation in certain government posts.', 'The duties differ for government establishments, for private establishments of different sizes, and for particular posts. Some posts may be exempted by the government on stated grounds. Check the Act and the notifications.'),
        RA,
        GRO,
        COMMISSIONER,
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Whether you are applying, newly appointed or already working, and whether the employer is government or private.', 'Whether the employer has an equal opportunity policy or a grievance route you can read.', 'Whether you want to disclose a disability to the employer, which is your choice.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Write what part of the process or job is hard and what change would help. Use the letter template and fill the blanks yourself.', documents: ['The job title or advertisement number, in general terms'] },
        { who: 'The human resources office or the person named in the advertisement', what: 'Send the request in writing and ask for a dated acknowledgement and a reply.' },
        { who: 'The grievance redressal officer or the head of the establishment', what: 'If there is no reply or the answer is no, write with your earlier request attached.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC_COMMON,
      uncertainty:
        'What is reasonable depends on the post, the establishment and the cost. This guide cannot say what your employer must do or whether any decision was discriminatory.',
      letter: letter(
        'Letter template: reasonable accommodation request to an employer or recruiting body',
        'I am [APPLYING FOR / EMPLOYED AS] [JOB TITLE OR ADVERTISEMENT REFERENCE] at [ORGANISATION]. I find it hard to [THE BARRIER, in plain words: for example complete the online test with the current format, use a standard workstation, or attend an interview on the upper floor].',
        'I request the following adjustment: [THE CHANGE YOU ARE ASKING FOR: for example the test in [FORMAT], extra time of [AMOUNT YOU CHOOSE], an accessible venue, [SPECIFIC SOFTWARE OR EQUIPMENT], or a changed schedule]. I ask that this be provided from [DATE] so that I can take part in the process or do the work on an equal basis with others.',
      ),
    },
    infrastructure: {
      type: 'result',
      title: 'A general accessibility barrier in a building, public place or website',
      summary:
        'A barrier that makes a place or service hard for many people to use, such as a missing ramp, lift, accessible toilet, signage or a website that does not work with screen readers, is a general accessibility concern rather than a request for a change for one person. It is usually raised with the owner or authority responsible for the building or service, and often with a local or State authority. A personal adjustment request can be made alongside it.',
      provisions: [
        A14,
        A21,
        RPWD('It places duties on the State and on establishments about accessibility of buildings, transport, information and communication, and it sets out how accessibility rules and timelines are set and enforced.', 'The standards, the timelines and the responsible office are set in rules and guidelines that differ by type of building and place, and that change. Check the current versions.'),
        COMMISSIONER,
      ],
      unknowns: ['Who owns or runs the building or website, and which authority approved it.', 'Exactly what is missing or broken, and how many people it affects.', 'Whether a complaint has already been made, and the reference number.', 'Whether the problem is also stopping you personally from using the service, which can be raised as a personal request too.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Note in plain words what the barrier is, where it is, and who it affects. A photo from a public place is fine, if taken safely.', documents: ['Name and address of the place or the website address'] },
        { who: 'The owner, manager or the department that runs it', what: 'Write to ask that the barrier be fixed, and ask for a written reply and a reference number.' },
        { who: 'The local municipal body, the State department concerned, or the State Commissioner for Persons with Disabilities', what: 'If it is not fixed, make a written complaint to the authority responsible for buildings or the service, and check the official sites for the right office.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC_COMMON,
      uncertainty:
        'This guide has not verified the accessibility standards and timelines for a specific kind of building or website, and cannot say whether the owner is bound to act by a certain date.',
      letter: letter(
        'Letter template: general accessibility complaint about a building, place or website',
        'I am writing about [NAME AND ADDRESS OF THE PLACE, OR WEBSITE ADDRESS]. The following barrier makes it hard for many people to use it: [THE BARRIER, in plain words: for example there is no ramp, the lift is out of order, the website does not work with a screen reader].',
        'I request that the barrier be addressed, and that you tell me in writing what steps are planned and when. If another office is responsible, please tell me which, and forward this complaint to it. I also ask for a reference number for this complaint.',
      ),
    },
    refused: {
      type: 'result',
      title: 'You asked for an adjustment and were refused or ignored',
      summary:
        'If a request was refused or ignored, the next step is usually a short follow-up in writing that asks for the reason, then the grievance redressal officer, and then the Commissioner for Persons with Disabilities. The refusal may be based on a reason that is lawful, such as an undue burden, or a different adjustment may be offered, so ask for the reason.',
      provisions: [A14, RA, GRO, COMMISSIONER, { ref: 'Article 226', kind: 'constitutional', why: 'High Courts can issue writs to enforce Fundamental Rights and for other purposes.', limits: 'Courts often expect other remedies to be tried first, and a lawyer can say whether this route fits.' }],
      unknowns: ['What was asked, to whom and when, and whether it is in writing.', 'What reason was given, if any, and whether another option was offered.', 'Whether the establishment is run by the State or a private body.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Gather the earlier request and any reply or notes, with dates. If nothing is written, write down what was said and when.', documents: ['Your earlier request and any reply'] },
        { who: 'The head of the office, institution or employer', what: 'Send a short written follow-up that asks for the decision and the reason in writing, using the letter below.' },
        { who: 'The grievance redressal officer', what: 'Approach the officer with the follow-up and the earlier request, and ask for a reply.' },
        { who: 'The State or Chief Commissioner for Persons with Disabilities, or a lawyer or the District Legal Services Authority', what: 'Ask whether a complaint to the Commissioner or another route fits, and how.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC_COMMON,
      uncertainty:
        'A refusal is not always unlawful, and this guide cannot say whether yours was. It gives no assurance of any decision by any authority.',
      letter: {
        title: 'Letter template: follow-up after a refusal or no reply',
        paragraphs: [
          'To: [HEAD OF OFFICE OR INSTITUTION / GRIEVANCE REDRESSAL OFFICER]. Date: [DATE]. From: [YOUR NAME]. Contact and preferred format for the reply: [YOUR PREFERENCE].',
          'Subject: Follow-up to my request of [DATE OF EARLIER REQUEST] for a reasonable accommodation.',
          'On [DATE] I asked for [THE ADJUSTMENT]. I have [NOT RECEIVED A REPLY / RECEIVED A REPLY ON [DATE] SAYING [WHAT WAS SAID]].',
          'I request that you tell me in writing: (1) the decision on my request; (2) the reason for it; (3) whether any other adjustment can be offered that meets the same need; and (4) the name of the officer I can approach if I am not satisfied. This request does not need me to share a diagnosis or medical details.',
          'Please reply by [A REASONABLE DATE YOU CHOOSE]. I understand this letter is a request and not a legal petition. Yours sincerely, [YOUR NAME].',
        ],
      },
    },
    explore: {
      type: 'result',
      title: 'Exploring your rights when you are not sure where to start',
      summary:
        'Articles 14 and 21 and the Rights of Persons with Disabilities Act, 2016 are the main places to look. A person with a disability is a person with equal rights and not a person lacking capacity. You do not need to disclose a diagnosis to explore, and you can choose a sector above and come back to a letter template.',
      provisions: [A14, A21, A41, RA, GRO, COMMISSIONER],
      unknowns: ['Where the barrier is: an office, school, transport or workplace.', 'Whether you need a change for yourself or you want to report a general barrier.', 'Who runs the place or service.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Think about the one thing that makes it hard to take part, and one change that would help. Go back to the first question and pick the nearest sector.' },
        { who: 'The District Legal Services Authority', what: 'Ask for a free consultation if you are eligible. Persons with disabilities are among the groups for whom the Legal Services Authorities Act provides free legal services, but eligibility is decided by that authority.' },
        { who: 'The State Commissioner for Persons with Disabilities', what: 'Check on the official sites how to reach the office and what kinds of complaints it takes.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC_COMMON,
      uncertainty:
        'Without the facts this guide cannot say which route applies. Indian Sign Language resources should be linked here once verified; none are linked yet.',
    },
  },
};
