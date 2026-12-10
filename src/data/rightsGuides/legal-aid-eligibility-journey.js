// Free Legal Aid Entitlement Checker and DLSA Application Journey (#2960).
// The structure of legal services authorities and the categories of people who may get free legal services come from
// the Legal Services Authorities Act, 1987 (Section 12 lists the categories). Income ceilings and forms are set by the
// governments and authorities and change, so none are stated here.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'National Legal Services Authority: official website', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
  { label: 'National Legal Services Authority: legal services information', url: 'https://nalsa.gov.in/legal-services', checkedOn: '2026-12-10' },
];

const A39A = {
  ref: 'Article 39A',
  kind: 'directive',
  why: 'The State is to see that the legal system promotes justice on the basis of equal opportunity and, in particular, to provide free legal aid by suitable legislation or schemes so that opportunities for securing justice are not denied to any citizen by reason of economic or other disabilities.',
  limits: 'A Directive Principle guides the State and is not by itself a ticket to a lawyer. The enforceable right to free legal services is given by the Legal Services Authorities Act, 1987, and by court decisions on legal aid for persons in custody.',
};
const A14_21 = {
  ref: 'Articles 14 and 21',
  kind: 'fundamental',
  why: 'Equality before the law and the right to life and personal liberty. Courts have linked fair procedure, and access to a lawyer for people facing loss of liberty, to these articles.',
  limits: 'The extent of the link has been developed through court decisions and depends on the facts.',
};
const LSA = {
  ref: 'Legal Services Authorities Act, 1987',
  kind: 'statutory',
  why: 'The Act sets up the National Legal Services Authority, State Legal Services Authorities, District Legal Services Authorities, Taluk Legal Services Committees and committees for the High Courts and the Supreme Court. Section 12 lists who is entitled to legal services, and the Act provides for Lok Adalats.',
  limits: 'Eligibility is decided by the competent legal services authority on its own forms and criteria, which include limits set by governments. Read the current text on India Code and ask the authority.',
};

const ELIGIBILITY_NOTE =
  'Final eligibility is decided by the competent legal services authority. This guide does not decide it, and it does not promise that an application will be accepted.';

const NO_UPLOAD = [
  'You do not need to upload caste, income or identity documents to this guide. It never asks for them, and it stores nothing. Take the original papers to the legal services office yourself.',
  'Keep copies of what you hand over, and ask for a receipt or acknowledgement.',
  'Legal aid from the authority is free for those who qualify. Do not pay anyone who offers to "arrange" or "approve" legal aid, and do not hand over originals to an agent. If someone asks for money, tell the legal services authority.',
  'Do not alter any document. If a paper is missing, say so to the authority and ask what they accept in its place.',
];

const ESC = [
  'If the Taluk or District authority has not replied, ask in writing for the status and note the date. You can also call the legal services helpline (15100). Numbers can change, so confirm on the official NALSA website.',
  'If the matter is stuck, write to the State Legal Services Authority, whose contact details are on the NALSA website.',
  'If a legal aid lawyer is not doing the work, tell the legal services authority in writing. Ask whether another lawyer can be assigned.',
  'If the office details on any list look wrong or old, tell the authority and the NALSA website team, so the listing can be corrected.',
];

const DOCS = ['Any court or police paper about the matter (a notice, summons, order, case number or FIR copy)', 'A short note of what help you need and the date of the next hearing, if any'];

const APPLICATION_LETTER = {
  title: 'Blank application for free legal services (fill in yourself)',
  paragraphs: [
    'To: The Secretary, [DISTRICT OR TALUK] Legal Services Authority or Committee, [PLACE]',
    'Date: [DATE]',
    'Subject: Application for free legal services',
    'I, [YOUR NAME], of [YOUR ADDRESS], request free legal services under the Legal Services Authorities Act, 1987. The kind of help I need is: [LEGAL ADVICE / A LAWYER IN COURT / HELP WRITING A PAPER / MEDIATION OR LOK ADALAT].',
    'The matter is [A SHORT, FACTUAL DESCRIPTION IN YOUR OWN WORDS]. The court or office is [COURT OR OFFICE], and the next date is [DATE OR NONE].',
    'I believe I may be entitled because [THE REASON IN YOUR OWN WORDS, FOR EXAMPLE THE CATEGORY YOU THINK APPLIES]. I understand that the Authority decides eligibility and I will provide whatever papers it asks for.',
    'My contact details are [PHONE AND ADDRESS]. I need help in the language [YOUR LANGUAGE], and [ANY ACCESS NEED, OR NONE].',
    'Yours faithfully, [YOUR NAME]',
  ],
};

export default {
  slug: 'legal-aid-eligibility-journey',
  issue: 2960,
  title: 'Free Legal Aid: Who May Qualify and How to Approach the Right Office',
  summary:
    'Choose what you need. The guide explains Article 39A and the Legal Services Authorities Act, 1987, shows which legal services office to approach for the court you are dealing with, and gives a document checklist and a blank application you fill in yourself. Final eligibility is decided by the legal services authority. This guide cannot decide it and cannot promise acceptance.',
  jurisdiction:
    'India (Constitution of India and the central Legal Services Authorities Act, 1987). State governments set some criteria, such as income ceilings and State Legal Services Authority rules. Confirm with the authority.',
  urgentNote:
    'If anyone is in immediate danger, call 112 (the national emergency number). If someone has been arrested, take them to a lawyer or the legal services office as soon as you can. This guide can wait.',
  reviewNote:
    'The description of the Act and Article 39A is from the published text, but a qualified legal reviewer has NOT yet checked this guide. It needs that review before anyone relies on it. Not covered: versioned eligibility rules, verified live directories of Taluk, District and State authorities (use the NALSA website and the 15100 helpline), a submission or follow-up tracker, a process for correcting stale contact details inside this app, assisted applications, multilingual and low-literacy support, and accessibility testing with disabled users.',
  sources: SOURCES,
  start: 'need',
  nodes: {
    need: {
      type: 'question',
      prompt: 'What do you need help with?',
      help: 'Pick the nearest. You can go back. Nothing you choose is stored.',
      options: [
        { id: 'custody', label: 'Someone has been arrested or is in custody and needs a lawyer', next: 'custody' },
        { id: 'case', label: 'I have, or I am about to have, a court case (as a party, in a civil, family, criminal or other matter) and I need a lawyer', next: 'forum' },
        { id: 'advice', label: 'I need legal advice or help with a paper, and no case is in court yet', next: 'advice' },
        { id: 'settle', label: 'I want to try to settle a dispute without a long trial', next: 'lok-adalat' },
        { id: 'qualify', label: 'I want to understand whether I might qualify', next: 'category' },
        { id: 'unsure', label: 'I am not sure', next: 'start-here' },
      ],
    },
    forum: {
      type: 'question',
      prompt: 'Where is the matter being heard, or going to be heard?',
      help: 'Choose the lowest court that applies. A lawyer or the authority can correct it.',
      options: [
        { id: 'lower', label: 'A court or tribunal at taluk or district level', next: 'lower-court' },
        { id: 'hc', label: 'A High Court', next: 'high-court' },
        { id: 'sc', label: 'The Supreme Court', next: 'supreme-court' },
        { id: 'unsure', label: 'I am not sure', next: 'start-here' },
      ],
    },
    category: {
      type: 'question',
      prompt: 'Which of these is closest to the person who needs help?',
      help: 'This is only to explain the ideas. You are not asked to prove or record anything here. The authority decides.',
      options: [
        { id: 'listed', label: 'I think a group named in the Act may apply to me (for example women, children, persons with disabilities, workers, or people in custody)', next: 'category-listed' },
        { id: 'income', label: 'I do not think I am in a named group, but my household income is low', next: 'category-income' },
        { id: 'unsure', label: 'I am not sure', next: 'category-unsure' },
      ],
    },

    custody: {
      type: 'result',
      title: 'A person in custody who needs a lawyer',
      summary:
        'A person who is arrested has the constitutional right under Article 22(1) to consult and be defended by a lawyer of their choice. The Legal Services Authorities Act lists persons in custody among those who may be given free legal services, and legal services authorities also work with courts to provide lawyers at first production before a magistrate. ' + ELIGIBILITY_NOTE,
      provisions: [
        { ref: 'Article 22(1)', kind: 'fundamental', why: 'A person who is arrested may not be denied the right to consult and be defended by a legal practitioner of their choice.', limits: 'It is about arrested persons. Article 22(3) lists exceptions such as preventive detention, which has separate safeguards.' },
        A39A,
        LSA,
        A14_21,
      ],
      unknowns: [
        'Whether the person has been before a magistrate, and the next date.',
        'Which District Legal Services Authority covers the police station or court.',
        'Whether the family wants a lawyer of its own choice or a legal aid lawyer.',
        'Whether the person is a child (a separate special law applies).',
      ],
      steps: [
        { who: 'A family member', what: 'Note the police station, the court and the date, and any case number.', documents: DOCS },
        { who: 'The District Legal Services Authority for that district', what: 'Ask for a legal aid lawyer, using the blank application below or by asking at the office. The NALSA website lists how to reach the office and the helpline.' },
        { who: 'The court\'s legal services desk, if the court has one', what: 'Ask whether a duty lawyer can be present on the next date.' },
      ],
      evidence: NO_UPLOAD,
      escalation: ESC,
      letter: APPLICATION_LETTER,
      uncertainty: ELIGIBILITY_NOTE + ' Which lawyer is assigned and how fast depend on the authority and court.',
    },

    'lower-court': {
      type: 'result',
      title: 'Matter at a taluk or district level court or tribunal',
      summary:
        'The District Legal Services Authority and the Taluk Legal Services Committee are the usual offices for matters heard at those levels. They can give advice, arrange a lawyer to represent you, and may help with court fees and other costs, if they find you eligible. ' + ELIGIBILITY_NOTE,
      provisions: [A39A, LSA, A14_21],
      unknowns: [
        'Which Taluk or District office covers the court where the matter is heard.',
        'Whether you fall within a category the Act names, or within an income criterion set by the government.',
        'Whether the matter is one in which the authority gives assistance.',
        'What the authority needs to see to decide.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Find the legal services office at the court building or on the NALSA website, and ask what form they use.', documents: DOCS },
        { who: 'The Taluk or District Legal Services office', what: 'Submit the application in person or as they instruct, and ask for a receipt with a date and a contact number.' },
        { who: 'The office', what: 'Ask what documents they accept as proof of the category you think applies, and how long a decision usually takes, so you can plan.' },
      ],
      evidence: NO_UPLOAD,
      escalation: ESC,
      letter: APPLICATION_LETTER,
      uncertainty: ELIGIBILITY_NOTE,
    },

    'high-court': {
      type: 'result',
      title: 'Matter in a High Court',
      summary:
        'The Act provides for a legal services committee for each High Court, and the State Legal Services Authority is also a point of contact. Procedures and forms differ by High Court. ' + ELIGIBILITY_NOTE,
      provisions: [A39A, LSA, A14_21],
      unknowns: [
        'Which High Court, and which bench.',
        'The case number and next date.',
        'The category or criterion on which you may qualify.',
        'Whether the High Court legal services committee needs a specific form.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Find the High Court Legal Services Committee on the High Court or NALSA website.', documents: DOCS },
        { who: 'The High Court Legal Services Committee or the State Legal Services Authority', what: 'Ask how to apply and what they need. Ask for a receipt.' },
        { who: 'The District Legal Services Authority', what: 'If you are not sure where to start, ask them to direct you to the right office.' },
      ],
      evidence: NO_UPLOAD,
      escalation: ESC,
      letter: APPLICATION_LETTER,
      uncertainty: ELIGIBILITY_NOTE,
    },

    'supreme-court': {
      type: 'result',
      title: 'Matter in the Supreme Court',
      summary:
        'The Act provides for a Supreme Court Legal Services Committee that gives legal services for matters before the Supreme Court. ' + ELIGIBILITY_NOTE,
      provisions: [A39A, LSA],
      unknowns: [
        'The case type and number.',
        'Whether you qualify under the Committee\'s own criteria.',
        'Whether the Committee needs a specific form.',
        'Whether a lawyer already represents you.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Find the Supreme Court Legal Services Committee on the official Supreme Court or NALSA website.', documents: DOCS },
        { who: 'The Supreme Court Legal Services Committee', what: 'Ask how to apply and what proof it needs. Ask for a receipt.' },
      ],
      evidence: NO_UPLOAD,
      escalation: ESC,
      letter: APPLICATION_LETTER,
      uncertainty: ELIGIBILITY_NOTE,
    },

    advice: {
      type: 'result',
      title: 'Legal advice or help with a paper before a case begins',
      summary:
        'Legal services authorities provide legal advice and may help with drafting. Many have legal aid clinics or front offices and some give pre-litigation help. ' + ELIGIBILITY_NOTE,
      provisions: [A39A, LSA],
      unknowns: [
        'The nature of the problem and whether there is any deadline set by a notice or order.',
        'Which District office is nearest.',
        'Whether you meet the authority\'s eligibility criteria.',
        'Whether the help you need is one the authority gives.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write a short list of questions and bring any notice or paper related to the problem.', documents: ['Any notice, order or letter about the problem'] },
        { who: 'The District or Taluk Legal Services office or legal aid clinic', what: 'Ask for an advice appointment and ask what they need to see. The NALSA website lists how to reach them.' },
        { who: 'The helpline (15100)', what: 'Call to ask where to go. Numbers can change, so confirm it on the NALSA website.' },
      ],
      evidence: NO_UPLOAD,
      escalation: ESC,
      letter: APPLICATION_LETTER,
      uncertainty: ELIGIBILITY_NOTE + ' If a notice or order carries a date by which you must act, ask for advice straight away. This guide cannot say what any such date is.',
    },

    'lok-adalat': {
      type: 'result',
      title: 'Settling a dispute through Lok Adalat or mediation',
      summary:
        'The Legal Services Authorities Act provides for Lok Adalats, which help parties settle disputes by agreement. Whether a particular kind of dispute can be taken to a Lok Adalat depends on the law and on the court or authority. Taking part is voluntary and the authority explains how.',
      provisions: [
        LSA,
        A39A,
        { ref: 'Lok Adalat provisions of the Legal Services Authorities Act, 1987', kind: 'statutory', why: 'Lok Adalats are organised by legal services authorities to help parties reach a settlement.', limits: 'Which disputes are suitable, and the effect of an award, are in the Act and the rules. Read the current text and ask the authority.' },
      ],
      unknowns: [
        'Whether the dispute is already in court or not.',
        'Whether the other side is willing to take part.',
        'Whether the dispute is of a kind the Act allows to be taken up.',
        'Whether a Lok Adalat is scheduled in your area.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write down what you would be willing to accept, so you can discuss it calmly.' },
        { who: 'The District Legal Services Authority', what: 'Ask whether your kind of dispute can be taken to a Lok Adalat or mediation and when the next one is held.', documents: DOCS },
        { who: 'A lawyer', what: 'Ask them to explain what a settlement means before you agree to it.' },
      ],
      evidence: NO_UPLOAD,
      escalation: ESC,
      uncertainty: 'This guide cannot say whether a dispute is suitable, whether the other side will take part, or what a settlement would mean for you. ' + ELIGIBILITY_NOTE,
    },

    'category-listed': {
      type: 'result',
      title: 'A group named in the Act may apply',
      summary:
        'Section 12 of the Legal Services Authorities Act lists categories of people who may be given legal services. They include members of Scheduled Castes or Scheduled Tribes, victims of trafficking or begar, women and children, persons with disabilities, people affected by certain disasters or violence, industrial workmen, and persons in custody. The Act and the rules are updated from time to time, so read the current text.',
      provisions: [
        LSA,
        A39A,
        { ref: 'Article 23', kind: 'fundamental', why: 'It forbids trafficking in human beings and forced labour such as begar, which is why victims of these are named in the Act\'s list.', limits: 'The offences and processes are in other Acts, for example the Bonded Labour System (Abolition) Act, 1976.' },
      ],
      unknowns: [
        'Which category, if any, applies to you, and what the authority accepts as proof.',
        'Whether the authority needs a certificate or only a statement.',
        'Whether you can proceed first and bring papers later.',
        'Whether a State rule adds or changes anything.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Go to or call the District Legal Services office and say which category you think applies. Ask what proof they accept.', documents: DOCS },
        { who: 'The office', what: 'Ask whether you can bring the originals to the office instead of sending copies to anyone else, and ask for a receipt.' },
      ],
      evidence: NO_UPLOAD,
      escalation: ESC,
      letter: APPLICATION_LETTER,
      uncertainty: ELIGIBILITY_NOTE + ' You do not have to state or prove anything about your identity to this guide.',
    },

    'category-income': {
      type: 'result',
      title: 'Low household income',
      summary:
        'The Act also lets a person with annual income below a limit set by the government be given legal services. The limit is set by the relevant government and can change, and this guide does not state a figure. Ask the legal services authority for the current criterion and the proof it accepts.',
      provisions: [LSA, A39A],
      unknowns: [
        'The current income criterion for your State or for the court where the matter is heard.',
        'What proof of income the authority accepts, for example whether a self-declaration is enough.',
        'Whether income is assessed for the individual or the household.',
        'Whether you may also fall within a named category.',
      ],
      steps: [
        { who: 'The District or Taluk Legal Services office', what: 'Ask what the current criterion is and what proof they accept.', documents: DOCS },
        { who: 'You', what: 'If asked for income proof, take the original to the office yourself, and keep a copy.' },
      ],
      evidence: NO_UPLOAD,
      escalation: ESC,
      letter: APPLICATION_LETTER,
      uncertainty: 'The income criterion is not stated here because it is set by the government and changes. ' + ELIGIBILITY_NOTE,
    },

    'category-unsure': {
      type: 'result',
      title: 'Not sure if you qualify',
      summary:
        'You do not need to work out the answer alone. Eligibility is decided by the competent legal services authority, and the office can tell you which category or criterion might apply. Going to ask costs nothing.',
      provisions: [LSA, A39A, A14_21],
      unknowns: [
        'Which category or criterion could apply.',
        'Which office covers your matter.',
        'What the authority needs to see.',
        'Whether the help you need is one the authority gives.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Call the legal services helpline (15100) or visit the District Legal Services office, and ask whether you might qualify and what to bring. Confirm the number on the NALSA website.', documents: DOCS },
        { who: 'The office', what: 'Ask for a receipt for any application or papers you hand over.' },
      ],
      evidence: NO_UPLOAD,
      escalation: ESC,
      letter: APPLICATION_LETTER,
      uncertainty: ELIGIBILITY_NOTE,
    },

    'start-here': {
      type: 'result',
      title: 'Where to start when you are not sure',
      summary:
        'The District Legal Services Authority is the usual starting point. It can tell you whether you may qualify, which office handles your court, and what help is available. Article 39A is the constitutional promise behind legal aid, and the Legal Services Authorities Act, 1987 is how it is put into practice.',
      provisions: [A39A, LSA, A14_21],
      unknowns: [
        'What kind of matter you have.',
        'Which court or office is involved.',
        'Which authority covers your area.',
        'What papers exist.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Note what the problem is and which court or office is involved.', documents: DOCS },
        { who: 'The District Legal Services Authority', what: 'Visit or call and ask for a free first consultation. The NALSA website lists how to reach the office, and the helpline is 15100 (confirm it on the NALSA website).' },
      ],
      evidence: NO_UPLOAD,
      escalation: ESC,
      letter: APPLICATION_LETTER,
      uncertainty: ELIGIBILITY_NOTE,
    },
  },
};
