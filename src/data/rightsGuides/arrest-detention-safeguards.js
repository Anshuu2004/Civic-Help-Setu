// Arrest, Detention and Custodial Safeguards Rights Action Guide (#2959).
// Only the constitutional articles are stated in detail. The details of criminal procedure were reformed in 2024 and
// change with court decisions, so this guide says "current criminal procedure law" and sends the reader to the
// current official text instead of quoting section numbers.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'National Legal Services Authority: free legal aid and DLSA details', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
  { label: 'National Human Rights Commission', url: 'https://nhrc.nic.in/', checkedOn: '2026-12-10' },
];

const A22_12 = {
  ref: 'Article 22(1) and 22(2)',
  kind: 'fundamental',
  why: 'A person who is arrested must be told the grounds of arrest as soon as possible, must not be denied the right to consult and be defended by a lawyer of their choice, and must be produced before the nearest magistrate within 24 hours, not counting the journey from the place of arrest to the magistrate. Detention beyond that needs the magistrate\'s authority.',
  limits: 'Article 22(3) says these two clauses do not apply to an enemy alien or to a person arrested or detained under a preventive detention law, which has its own safeguards in Article 22(4) to 22(7).',
};
const A21 = {
  ref: 'Article 21',
  kind: 'fundamental',
  why: 'No person may be deprived of life or personal liberty except by procedure established by law. Courts have read several protections into it, including fair procedure and protection against ill-treatment.',
  limits: 'Detailed meaning has developed through court decisions and depends on the facts.',
};
const A20 = {
  ref: 'Article 20',
  kind: 'fundamental',
  why: 'A person is not to be convicted for an act that was not an offence when it was done, is not to be punished more than the law allowed at that time, is not to be prosecuted and punished twice for the same offence, and is not to be compelled to be a witness against themselves.',
  limits: 'It is about trial and punishment for offences. It does not by itself say what happens at the police station, and a lawyer must say how Article 20(3) applies to a particular question.',
};
const A39A = {
  ref: 'Article 39A',
  kind: 'directive',
  why: 'The State is to provide free legal aid so that justice is not denied because of economic or other disabilities.',
  limits: 'A Directive Principle guides the State. Free legal services come from the Legal Services Authorities Act, 1987, and the authority decides who is eligible.',
};
const CRIM_LAW = {
  ref: 'Current criminal procedure law and court decisions',
  kind: 'statutory',
  why: 'The statute on criminal procedure and court decisions add detail on matters such as a written record of arrest, informing a relative or friend, medical examination, and what must happen before a magistrate.',
  limits: 'The older Code of Criminal Procedure was replaced, so older guides and pamphlets may be out of date. Do not rely on this guide for exact requirements. Check the current official text on India Code and ask a lawyer.',
};

const ESC = [
  'Ask the lawyer to raise any problem directly with the magistrate when the person is produced.',
  'Put any complaint in writing to a senior police officer (for example the Superintendent of Police or Commissioner) and ask for a receipt or acknowledgement.',
  'The State Human Rights Commission or the National Human Rights Commission can receive complaints about custody conditions, and the nearest civil-society or bar association legal aid group can help you find a lawyer.',
  'Ask the District Legal Services Authority whether a duty lawyer or legal aid lawyer can be assigned. Numbers and addresses change, so use the NALSA website or the legal services helpline (15100) and confirm the details.',
];

const FAMILY_CHECKLIST = [
  'Write down, in order: the name of the police station or place, the date and time you learned of the arrest, and the name or number of any officer you spoke with.',
  'Note any case number or FIR number if you have been told it, and keep every paper that the police gave.',
  'Record only what you saw or were told. Leave out guesses about who is to blame.',
  'Keep contact attempts polite and lawful. Do not argue with officers, try to enter restricted areas, or try to remove anyone from custody.',
  'Do not post details online while you take advice, and do not alter or destroy any message, paper or object.',
];

const LEGAL_AID_LETTER = {
  title: 'Blank request for a legal aid lawyer for a person in custody (fill in yourself)',
  paragraphs: [
    'To: The Secretary, District Legal Services Authority, [DISTRICT]',
    'Date: [DATE]',
    'Subject: Request for a legal aid lawyer for a person in police custody',
    'I am [YOUR RELATIONSHIP TO THE PERSON]. [NAME OF PERSON] was arrested on [DATE AND TIME, IF KNOWN] by [POLICE STATION OR PLACE]. As far as I know, the case or FIR number is [NUMBER OR UNKNOWN].',
    'The family is not able to arrange a lawyer. I request that a legal aid lawyer be assigned for the first production before the magistrate and later steps, in accordance with the Legal Services Authorities Act, 1987.',
    'My contact details are [PHONE AND ADDRESS]. Please tell me the name and number of the lawyer, or what further steps the Authority needs. I understand that eligibility is decided by the Authority.',
    'Yours faithfully, [YOUR NAME]',
  ],
};

const UNCERT_COMMON =
  'Criminal procedure was reformed recently and court decisions keep adding detail, so this guide cannot state exact current requirements. It does not say that any safeguard was or was not followed.';

export default {
  slug: 'arrest-detention-safeguards',
  issue: 2959,
  title: 'Arrest, Detention and Custody: Safeguards Guide for People and Families',
  summary:
    'Choose what is happening. The guide separates an arrest, questioning, other detention and preventive detention, shows which constitutional safeguards (Articles 20, 21 and 22) may be relevant, and gives a calm checklist for families. It does not tell anyone to resist, evade or confront the police, and it does not say whether any safeguard was followed.',
  jurisdiction:
    'India (Constitution of India and current criminal procedure law). The detailed procedure comes from central law that was reformed in 2024, from court decisions, and in some matters from State rules. Check the current official text and ask a lawyer.',
  urgentNote:
    'If anyone is in immediate danger or is being hurt, call 112 (the national emergency number) or go to the nearest safe place first. If a person needs urgent medical care, get medical help first. This guide can wait.',
  reviewNote:
    'Constitutional articles here come from the published text, but a qualified legal reviewer has NOT yet checked this guide against the current criminal procedure law or binding judgments. It needs that review before anyone relies on it. Not covered: a verified, date-stamped explainer of the current criminal procedure provisions and judgments, a live DLSA or duty-counsel directory (use the NALSA website and the helpline), time-based reminders, translation, and accessibility testing with disabled users. The guide asks no free-text questions, so no incident narrative is collected.',
  sources: SOURCES,
  start: 'situation',
  nodes: {
    situation: {
      type: 'question',
      prompt: 'Which is closest to what is happening?',
      help: 'Pick the nearest. You can go back. Nothing you choose is stored.',
      options: [
        { id: 'arrested', label: 'Someone I know has been arrested by the police', next: 'stage' },
        { id: 'questioning', label: 'Someone has been called or taken for questioning, and it is unclear whether they are arrested', next: 'questioning' },
        { id: 'held', label: 'Someone is being held and I do not know on what basis, or where', next: 'unclear-detention' },
        { id: 'preventive', label: 'An order or officer has said the person is held under a preventive detention law', next: 'preventive' },
        { id: 'myself', label: 'I am the person being arrested or questioned, right now', next: 'myself' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },
    stage: {
      type: 'question',
      prompt: 'Where do things stand, as far as you know?',
      options: [
        { id: 'fresh', label: 'The person was just arrested and has not yet been before a magistrate', next: 'arrested-fresh' },
        { id: 'court', label: 'The person has been before a magistrate or a court has passed a custody order', next: 'in-court' },
        { id: 'long', label: 'A day or more has passed and I do not know if the person was produced before a magistrate', next: 'possible-delay' },
        { id: 'unsure', label: 'I am not sure', next: 'arrested-fresh' },
      ],
    },

    'arrested-fresh': {
      type: 'result',
      title: 'A person has just been arrested: first safeguards and first steps',
      summary:
        'An arrest is when the police take a person into custody under the law because of an alleged offence. The Constitution gives the arrested person the right to know the grounds, to consult a lawyer of their choice and to be produced before a magistrate within 24 hours, not counting the journey. The first hours are when a lawyer can help most.',
      provisions: [A22_12, A21, A20, CRIM_LAW, A39A],
      unknowns: [
        'Whether this is an arrest or only questioning, which have different rules.',
        'Which police station is involved, and whether any case or FIR number exists.',
        'Whether the person is a child, in which case a special law (the Juvenile Justice (Care and Protection of Children) Act, 2015) applies.',
        'Whether the family has been told the grounds and where the person is held.',
        'Whether the person needs medical attention or has a condition that needs care.',
      ],
      steps: [
        { who: 'A family member', what: 'Follow the checklist: note the police station, the time you learned, any officer name or number, and any paper given.', documents: ['Any paper the police gave', 'Phone numbers of the station and the officer, if shared'] },
        { who: 'A lawyer, or the District Legal Services Authority if the family cannot arrange one', what: 'Ask them to meet the person and to be present when the person is produced before the magistrate.' },
        { who: 'The lawyer', what: 'Ask about the written record of arrest, whether a relative or friend has been told, and whether a medical examination was done or is needed, and what the current criminal procedure law says.' },
        { who: 'The person\'s family', what: 'Ask the station politely and in writing, if possible, for the grounds of arrest and where the person will be produced, and note the answer.' },
      ],
      evidence: FAMILY_CHECKLIST,
      escalation: ESC,
      letter: LEGAL_AID_LETTER,
      uncertainty: UNCERT_COMMON,
    },

    'in-court': {
      type: 'result',
      title: 'The person has been before a magistrate or a custody order exists',
      summary:
        'Once a magistrate has dealt with the case, the next steps (further custody, bail, the next date) are decisions of the court and the lawyer handles them. The family can keep a clear record of dates and make sure the person has a lawyer.',
      provisions: [A22_12, A21, A39A, CRIM_LAW],
      unknowns: [
        'The court, the date and the next hearing date.',
        'What the order says and for how long it applies.',
        'Whether the person has a lawyer who is present at each date.',
        'Whether the person has raised any complaint about treatment or health.',
      ],
      steps: [
        { who: 'A family member', what: 'Get the name of the court, the case number and the next date, and note them.', documents: ['A copy of the custody or remand order', 'The next date'] },
        { who: 'A lawyer or legal aid lawyer', what: 'Ask what the order means, what the options and procedures are, and how to follow the case. Ask the District Legal Services Authority for a lawyer if needed.' },
        { who: 'The lawyer', what: 'If the person has said they were ill-treated or are unwell, ask the lawyer how to raise it with the court.' },
      ],
      evidence: FAMILY_CHECKLIST,
      escalation: ESC,
      uncertainty: UNCERT_COMMON,
    },

    'possible-delay': {
      type: 'result',
      title: 'It is unclear whether the person was produced before a magistrate',
      summary:
        'Article 22(2) requires production before the nearest magistrate within 24 hours of arrest, not counting the journey time, unless the person is held under a preventive detention law. If the family cannot find out where the person is or whether they were produced, a lawyer should be asked at once about the right step. This guide does not say that the rule was broken.',
      provisions: [
        A22_12,
        A21,
        { ref: 'Articles 32 and 226 (habeas corpus)', kind: 'fundamental', why: 'The Supreme Court and the High Courts can issue the writ of habeas corpus to examine the lawfulness of a detention.', limits: 'Whether a petition is suitable depends on facts and court rules, and alternatives may exist. A lawyer must advise.' },
        A39A,
      ],
      unknowns: [
        'The exact time of arrest and who recorded it.',
        'Whether the person was produced before a magistrate and when.',
        'Whether this is an arrest at all, or questioning or preventive detention.',
        'Which police station and which court are involved.',
      ],
      steps: [
        { who: 'A family member', what: 'Ask the station, politely, where the person is and on what basis, and note the answer, the time and the officer. Use the blank request letter below if it helps.', documents: ['A copy of your written request, with the date', 'Any acknowledgement'] },
        { who: 'A lawyer, or the District Legal Services Authority', what: 'Tell them it may be urgent and ask about contacting the magistrate\'s court and about any court remedy.' },
        { who: 'The State Human Rights Commission or the National Human Rights Commission', what: 'Ask whether it can receive a complaint about a person held without information.' },
      ],
      evidence: FAMILY_CHECKLIST,
      escalation: ESC,
      letter: {
        title: 'Blank request to the police station about a person who may be held (fill in yourself)',
        paragraphs: [
          'To: The Officer in Charge, [POLICE STATION]',
          'Date: [DATE AND TIME]',
          'Subject: Request for information about [NAME OF PERSON]',
          'I am [YOUR RELATIONSHIP TO THE PERSON]. [NAME OF PERSON] was last seen on [DATE AND TIME] at [PLACE]. I have reason to think the person may be at your station or in the custody of the police.',
          'I request that you tell me whether the person is in custody, where, on what basis, and whether the person has been or will be produced before a magistrate, and when. Please also tell me whether the person may speak to a lawyer and to the family.',
          'Please acknowledge this letter. My contact details are [PHONE AND ADDRESS].',
          'Yours faithfully, [YOUR NAME]',
        ],
      },
      uncertainty: UNCERT_COMMON,
    },

    questioning: {
      type: 'result',
      title: 'Being called or taken for questioning is not the same as arrest',
      summary:
        'A person may be called to give information or help an inquiry without being arrested. The Article 22 safeguards for an arrested person are tied to arrest, so it matters whether the person is told they are arrested. Article 20(3) says no person accused of an offence may be compelled to be a witness against themselves. The person should stay calm and polite and take legal advice.',
      provisions: [
        A20,
        A21,
        A22_12,
        CRIM_LAW,
      ],
      unknowns: [
        'Whether the person has been told they are under arrest, and when.',
        'Whether a written notice or summons was given, and what it says.',
        'Whether the person is a witness, a suspect or an accused.',
        'Where the questioning is happening and for how long.',
      ],
      steps: [
        { who: 'The person or a family member', what: 'Ask politely, and in writing if possible, whether the person is under arrest and under what law, and note the answer, the time and the officer.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask about the notice, what the person must do, and whether a lawyer can be present or nearby. Follow lawful requests while taking advice.' },
        { who: 'A family member', what: 'Note the time the person left home, the place, and the time of last contact.' },
      ],
      evidence: FAMILY_CHECKLIST,
      escalation: ESC,
      uncertainty: UNCERT_COMMON + ' Whether a person must answer a given question is a legal question for a lawyer.',
    },

    'unclear-detention': {
      type: 'result',
      title: 'Someone is held and the basis or place is unclear',
      summary:
        'Detention can be arrest, questioning that turns into custody, or preventive detention, and each has different rules. The first job is to find out which one applies and where the person is, using polite written requests and a lawyer.',
      provisions: [
        A21,
        A22_12,
        { ref: 'Article 22(3) to 22(7)', kind: 'fundamental', why: 'These clauses deal with preventive detention, which is a separate system from arrest for an alleged offence.', limits: 'They apply only where a preventive detention law is used. The details are in that law, so ask which law is cited.' },
        { ref: 'Articles 32 and 226 (habeas corpus)', kind: 'fundamental', why: 'The Supreme Court and the High Courts can issue the writ of habeas corpus to examine the lawfulness of a detention.', limits: 'Whether a petition is suitable depends on facts and court rules. A lawyer must advise.' },
        CRIM_LAW,
      ],
      unknowns: [
        'Whether this is an arrest, questioning, or preventive detention.',
        'Which authority is holding the person and where.',
        'Whether any written order or paper exists.',
        'Whether a family member has been informed.',
      ],
      steps: [
        { who: 'A family member', what: 'Ask the police station or the authority, politely and in writing, whether the person is held, where, and under which law. Use the blank letter below.', documents: ['A copy of your written request, with the date', 'Any paper handed over'] },
        { who: 'A lawyer, or the District Legal Services Authority', what: 'Tell them the person\'s whereabouts are unclear and ask about the urgent options.' },
        { who: 'The State Human Rights Commission or the National Human Rights Commission', what: 'Ask whether it can receive a complaint.' },
      ],
      evidence: FAMILY_CHECKLIST,
      escalation: ESC,
      letter: {
        title: 'Blank request for information about a person who may be held (fill in yourself)',
        paragraphs: [
          'To: [OFFICER OR AUTHORITY]',
          'Date: [DATE AND TIME]',
          'Subject: Request for information about [NAME OF PERSON]',
          'I am [YOUR RELATIONSHIP TO THE PERSON]. [NAME OF PERSON] was last seen on [DATE AND TIME] at [PLACE]. I have reason to think the person may be held by your office.',
          'I request that you tell me whether the person is held, where, under which law and order, and for how long, and whether the person has been told the grounds. Please also tell me whether a lawyer and the family may meet the person.',
          'Please acknowledge this letter. My contact details are [PHONE AND ADDRESS].',
          'Yours faithfully, [YOUR NAME]',
        ],
      },
      uncertainty: UNCERT_COMMON,
    },

    preventive: {
      type: 'result',
      title: 'A preventive detention law has been mentioned',
      summary:
        'Preventive detention is different from arrest. It is the holding of a person to prevent them from doing something in the future, rather than punishing an offence already alleged. The Constitution gives it special safeguards in Article 22(4) to 22(7), and the details are in the particular law. Another guide in this collection goes deeper. Here the main point is to ask which law and order is cited and to see a lawyer promptly.',
      provisions: [
        { ref: 'Article 22(3) to 22(7)', kind: 'fundamental', why: 'Preventive detention is outside the arrest safeguards of Article 22(1) and 22(2) but has its own safeguards: the grounds are to be communicated as soon as may be, the detainee is to get the earliest opportunity to make a representation, and a longer detention generally needs an Advisory Board, with exceptions Parliament may set.', limits: 'The facts that may be withheld, the time limits and the Advisory Board process differ by law. Check the current official text of the Constitution and of the particular Act.' },
        A21,
        { ref: 'Articles 32 and 226 (habeas corpus)', kind: 'fundamental', why: 'The Supreme Court and the High Courts can examine the lawfulness of a detention through habeas corpus.', limits: 'Whether a petition is suitable depends on facts and court rules.' },
        A39A,
      ],
      unknowns: [
        'Which law and which order is cited, and its date.',
        'Whether the grounds of detention have been given in writing and when.',
        'Whether the family or lawyer has a copy of the order.',
        'Which authority made the order.',
      ],
      steps: [
        { who: 'A family member', what: 'Ask for a copy of the detention order and the grounds, and note the date each was given.', documents: ['The detention order', 'The grounds of detention', 'Proof of the date of service'] },
        { who: 'A lawyer, or the District Legal Services Authority', what: 'Show them the order and ask about the law-specific process.' },
        { who: 'The guide on preventive detention in this collection', what: 'Read it for how to organise the papers.' },
      ],
      evidence: FAMILY_CHECKLIST,
      escalation: ESC,
      uncertainty: UNCERT_COMMON + ' Do not assume any time limit from this guide. The time limits depend on the specific detention law.',
    },

    myself: {
      type: 'result',
      title: 'If you are being arrested or questioned now',
      summary:
        'Stay calm and polite and do not resist or run, even if you believe the arrest is wrong. Resisting can create new problems and you can challenge a wrongful arrest through lawful steps afterwards. Ask politely for the reason, ask to contact a lawyer and a relative, and ask the officer to note the time. Read anything before you sign it and ask for a copy.',
      provisions: [
        A22_12,
        A20,
        A21,
        CRIM_LAW,
        A39A,
      ],
      unknowns: [
        'Whether you are under arrest or free to leave.',
        'The reason given, and under what law.',
        'Whether you have a lawyer or relative you can contact.',
        'Whether you need medical help or have a condition the officers should know of.',
      ],
      steps: [
        { who: 'You', what: 'Ask politely whether you are under arrest and why. Ask to call a lawyer and a relative.' },
        { who: 'You', what: 'Tell the officers about any health need or medicine. Ask for a medical examination if you are hurt or unwell.' },
        { who: 'A lawyer, or the District Legal Services Authority', what: 'Ask for a legal aid lawyer if you do not have one. Do not pay anyone who claims to arrange it.' },
        { who: 'You', what: 'Ask a lawyer how Article 20(3) applies before you answer questions about the alleged offence.' },
      ],
      evidence: [
        'Do not resist, run, threaten anyone, argue, or hide, destroy or change any object, phone or paper.',
        'Do not sign any paper you have not read or cannot read. Ask for it to be read out and ask for a copy.',
        'Afterwards, write down as much as you remember with times and names, and tell your lawyer.',
        'If you are hurt, ask for a doctor and tell the magistrate and your lawyer.',
      ],
      escalation: ESC,
      uncertainty: UNCERT_COMMON + ' This is general information and not a script. Your lawyer can advise on your own situation.',
    },

    general: {
      type: 'result',
      title: 'Not sure what is happening: first steps',
      summary:
        'Whether something is an arrest, questioning, other detention or preventive detention changes which rules apply. If you do not know, the safest first steps are to find the person\'s whereabouts calmly, call a lawyer or the legal services authority, and keep a note of times and names.',
      provisions: [A22_12, A21, A39A, CRIM_LAW],
      unknowns: [
        'Whether the person is arrested, being questioned, or held under another law.',
        'Where the person is.',
        'Whether a lawyer has been contacted.',
      ],
      steps: [
        { who: 'A family member', what: 'Ask politely at the nearest police station about the person\'s whereabouts and note the answer.' },
        { who: 'The District Legal Services Authority', what: 'Ask for a legal aid lawyer or advice. The NALSA website lists how to contact the authority. Eligibility is decided by that authority.' },
        { who: 'A lawyer', what: 'Describe what you know and ask which steps are urgent.' },
      ],
      evidence: FAMILY_CHECKLIST,
      escalation: ESC,
      uncertainty: UNCERT_COMMON,
    },
  },
};
