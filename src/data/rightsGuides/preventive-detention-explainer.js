// Preventive Detention Rights and Advisory Board Safeguard Explainer (#2961).
// Article 22(3) to 22(7) is stated from the text of the Constitution. Preventive detention laws differ from each other
// and are amended, so no law-specific time limit is stated here. The guide abstains when the law or order is unknown.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'Ministry of Home Affairs: official website', url: 'https://www.mha.gov.in/en', checkedOn: '2026-12-10' },
  { label: 'National Legal Services Authority: free legal aid and DLSA details', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
];

const A22_3 = {
  ref: 'Article 22(3)',
  kind: 'fundamental',
  why: 'The arrest safeguards in Article 22(1) and 22(2) do not apply to an enemy alien or to a person arrested or detained under a law providing for preventive detention.',
  limits: 'This means preventive detention is judged by its own safeguards in Article 22(4) to 22(7), and by the particular law, and not by the arrest rules.',
};
const A22_4_7 = {
  ref: 'Article 22(4) to 22(7)',
  kind: 'fundamental',
  why: 'Article 22(4): a preventive detention law cannot allow detention beyond three months unless an Advisory Board of persons qualified to be High Court judges has reported before the three months end that there is sufficient cause, with an exception for laws made by Parliament under Article 22(7). Article 22(5): the authority making the order must communicate the grounds as soon as may be and give the earliest opportunity to make a representation against the order. Article 22(6): facts need not be disclosed if the authority considers disclosure against the public interest. Article 22(7): Parliament may prescribe the cases in which a person may be held beyond three months without an Advisory Board opinion, the longest period, and the procedure for an Advisory Board inquiry.',
  limits: 'The three-month figure in Article 22(4) is the text as published. Check the current official text of the Constitution and of the particular detention Act, because the Act can set its own periods under Article 22(7) and the law can be amended. This guide states no other time limit.',
};
const A21 = {
  ref: 'Article 21',
  kind: 'fundamental',
  why: 'No person may be deprived of life or personal liberty except by procedure established by law.',
  limits: 'Courts have developed how this applies to preventive detention, and the detail depends on the facts and the law.',
};
const HABEAS = {
  ref: 'Articles 32 and 226 (habeas corpus)',
  kind: 'fundamental',
  why: 'The Supreme Court and the High Courts can issue the writ of habeas corpus to examine whether a detention, including a preventive detention order, is lawful.',
  limits: 'Whether and when a petition is suitable depends on facts, the law and court rules. A lawyer must advise. A filing does not guarantee any outcome.',
};
const A39A = {
  ref: 'Article 39A',
  kind: 'directive',
  why: 'The State is to provide free legal aid so that justice is not denied because of economic or other disabilities.',
  limits: 'A Directive Principle guides the State. Free legal services come from the Legal Services Authorities Act, 1987, and the legal services authority decides eligibility.',
};
const SEVENTH = {
  ref: 'Seventh Schedule and preventive detention laws',
  kind: 'statutory',
  why: 'Both Parliament and State legislatures may make preventive detention laws on the subjects listed in the Seventh Schedule. Examples of such laws include central Acts such as the National Security Act, 1980 and the Conservation of Foreign Exchange and Prevention of Smuggling Activities Act, 1974, and several State Acts.',
  limits: 'Each law has its own grounds, authorities, time periods and Advisory Board process. Only the Act named in the order governs. Read its current text on India Code.',
};

const ESC = [
  'Ask the lawyer about a representation against the order, about the Advisory Board, and about whether habeas corpus under Article 226 or Article 32 is a suitable route.',
  'Ask the District Legal Services Authority for a legal aid lawyer if the family cannot arrange one. Numbers and addresses change, so use the NALSA website or the helpline (15100) and confirm the details.',
  'The State Human Rights Commission or the National Human Rights Commission can receive complaints about the conditions of detention.',
  'Keep every written reply and acknowledgement. A lawyer can show them to the court or the Advisory Board.',
];

const ORGANISE = [
  'Keep a dated list: the date and time of the order, the date and time the detainee received the order and the grounds, the date any representation was sent and to whom, and the date of each reply.',
  'Keep originals safe and give copies to the lawyer. Do not alter, add to or throw away any paper.',
  'Write down names and designations of officers you deal with, and what was said, soon after, and mark the day you wrote it.',
  'Do not confront officers, argue, or try to move the detainee. Avoid public posts about the case while you take advice.',
];

const ABSTAIN_NOTE =
  'Because the law and order are not known, this guide does not say which process or time limits apply and does not guess.';

const UNCERT =
  'Preventive detention laws differ and are amended, and court decisions add detail. This guide cannot say which safeguards or time limits apply to a particular order, whether an order is valid, or what will happen next.';

export default {
  slug: 'preventive-detention-explainer',
  issue: 2961,
  title: 'Preventive Detention: Article 22 Safeguards and the Advisory Board',
  summary:
    'Choose where you are. The guide explains in plain words how preventive detention differs from ordinary arrest, what Article 22(3) to 22(7) says, and what an Advisory Board is, and it helps a family organise the papers (order, grounds, dates, representation). It asks which law and order is cited and does not guess when that is unknown. It does not predict any outcome.',
  jurisdiction:
    'India (Constitution of India, and the central or State detention Act named in the order). The Act named in the order governs the detailed process and its time limits. State law may apply.',
  urgentNote:
    'If anyone is in immediate danger or needs urgent medical care, call 112 (the national emergency number) or get medical help first. Contact a lawyer promptly, because preventive detention can involve strict time periods. This guide can wait.',
  reviewNote:
    'Article 22 is stated from the published text, but a qualified legal reviewer has NOT yet checked this guide, including the statements about detention laws. It needs that review before anyone relies on it. Not covered: verified law-by-law processes and time limits linked to current official texts (the guide deliberately gives none), a live DLSA directory (use the NALSA website and helpline), service-date timers, a private chronology export, translation, and accessibility testing with disabled users. The guide asks no free-text questions.',
  sources: SOURCES,
  start: 'start',
  nodes: {
    start: {
      type: 'question',
      prompt: 'Which is closest to the situation?',
      help: 'Pick the nearest. You can go back. Nothing you choose is stored.',
      options: [
        { id: 'order', label: 'A written detention order that names a law has been served', next: 'law' },
        { id: 'noorder', label: 'Someone is held and I am told it is preventive detention, but I have not been shown any order', next: 'no-order' },
        { id: 'arrest', label: 'Someone was arrested in a criminal case (for example a case number or FIR) and I am not sure whether it is preventive', next: 'which-kind' },
        { id: 'learn', label: 'I only want to understand Article 22 and the Advisory Board', next: 'concepts' },
        { id: 'unsure', label: 'I am not sure', next: 'which-kind' },
      ],
    },
    law: {
      type: 'question',
      prompt: 'Does the order name the Act under which it was made?',
      help: 'The name of the Act and the issuing authority are usually on the first page.',
      options: [
        { id: 'central', label: 'Yes, a central (Parliament) Act is named', next: 'grounds' },
        { id: 'state', label: 'Yes, a State Act is named', next: 'grounds' },
        { id: 'unsure', label: 'No, or I am not sure', next: 'abstain' },
      ],
    },
    grounds: {
      type: 'question',
      prompt: 'Were the grounds of detention given to the detainee in writing?',
      options: [
        { id: 'yes', label: 'Yes, in writing', next: 'order-grounds-given' },
        { id: 'no', label: 'No, or only some part of the grounds', next: 'order-no-grounds' },
        { id: 'unsure', label: 'I am not sure', next: 'order-unclear' },
      ],
    },

    'order-grounds-given': {
      type: 'result',
      title: 'Order named a law and written grounds were given',
      summary:
        'With the order and the written grounds in hand, the next work is to check the dates, to see what the particular Act says about representation and the Advisory Board, and to get a lawyer to advise promptly. Article 22(5) requires the grounds to be communicated as soon as may be and the earliest opportunity to make a representation. Whether that was done here is for the lawyer and the court to judge.',
      provisions: [A22_3, A22_4_7, SEVENTH, A21, HABEAS, A39A],
      unknowns: [
        'The exact date and time the order and grounds were served on the detainee.',
        'Which authority made the order, and under which Act and section as written in the order.',
        'Whether a representation has been sent, to whom, and the date.',
        'Whether and when the matter has gone, or is to go, to the Advisory Board.',
        'Any time limits that the named Act sets. Read the Act and ask a lawyer. This guide gives none.',
      ],
      steps: [
        { who: 'A family member', what: 'Collect and number the order, the grounds, and any document the grounds refer to. Note the date and time each was given.', documents: ['The detention order', 'The written grounds', 'Documents referred to in the grounds', 'Proof of the date of service'] },
        { who: 'A lawyer, or the District Legal Services Authority', what: 'Share the papers and ask about the representation, the Advisory Board and the court options under the named Act.' },
        { who: 'The lawyer', what: 'Ask whether the grounds are in a language the detainee understands and whether a translation was given.' },
      ],
      evidence: ORGANISE,
      escalation: ESC,
      uncertainty: UNCERT,
    },

    'order-no-grounds': {
      type: 'result',
      title: 'Order named a law but grounds were not given, or only partly',
      summary:
        'Article 22(5) says the authority making the order shall communicate the grounds as soon as may be and give the earliest opportunity to make a representation. If the grounds were not given, this is an urgent point to raise with a lawyer. Under Article 22(6), the authority is not required to disclose facts it considers against the public interest, so a missing fact does not by itself show a breach. This guide cannot say whether the requirement was met.',
      provisions: [A22_3, A22_4_7, SEVENTH, A21, HABEAS, A39A],
      unknowns: [
        'Whether any grounds were given later, and the date.',
        'Which part, if any, was withheld, and on what stated basis.',
        'The date and time of the order and of any service.',
        'Whether a representation could be made without the full grounds.',
        'Time limits set by the named Act. Read the Act and ask a lawyer. This guide gives none.',
      ],
      steps: [
        { who: 'A family member or the lawyer', what: 'Send a polite written request to the authority that made the order and to the jail or place of detention asking for copies of the order and all grounds. Use the blank letter below and have a lawyer look at it before it goes if you can.', documents: ['A copy of your written request, with the date', 'Proof of sending or the stamped receiving copy'] },
        { who: 'A lawyer or legal aid lawyer', what: 'Tell them the grounds have not been given and ask what to do about a representation and about the court route.' },
        { who: 'The jail or place of detention', what: 'Ask the superintendent how a letter or documents for the detainee can be delivered, and note the answer.' },
      ],
      evidence: ORGANISE,
      escalation: ESC,
      letter: {
        title: 'Blank request for copies of a detention order and grounds (fill in yourself; ask a lawyer to review)',
        paragraphs: [
          'To: [THE AUTHORITY NAMED IN THE ORDER, AND A COPY TO THE SUPERINTENDENT OF THE PLACE OF DETENTION]',
          'Date: [DATE]',
          'Subject: Request for copies of the detention order and grounds for [NAME OF DETAINEE]',
          'I am [YOUR RELATIONSHIP TO THE DETAINEE]. I understand that an order dated [DATE OF ORDER, IF KNOWN] was made against [NAME OF DETAINEE] under [NAME OF ACT AS WRITTEN IN THE ORDER, OR UNKNOWN].',
          'I request copies of the order and of all the grounds and documents on which it is based, in a language the detainee understands, and I ask that you tell me the date and time on which they were given to the detainee.',
          'I also ask that you tell me how and to whom a representation against the order may be sent. Please acknowledge this letter. My contact details are [PHONE AND ADDRESS].',
          'Yours faithfully, [YOUR NAME]',
        ],
      },
      uncertainty: UNCERT,
    },

    'order-unclear': {
      type: 'result',
      title: 'Order named a law but it is unclear whether grounds were given',
      summary:
        'It is common for a family not to know exactly what the detainee received. The first job is to find out from the detainee (if a meeting is allowed), from the lawyer and from the authority, and to note the dates. Do not assume that grounds were or were not given.',
      provisions: [A22_3, A22_4_7, SEVENTH, A21, HABEAS],
      unknowns: [
        'What papers the detainee actually received, and when.',
        'Whether the papers are complete and legible, and in a language the detainee understands.',
        'The dates and times of the order and service.',
        'Time limits set by the named Act. Read the Act and ask a lawyer. This guide gives none.',
      ],
      steps: [
        { who: 'A lawyer, or the District Legal Services Authority', what: 'Share the order and ask the lawyer to check what the detainee received and to see the detainee if possible.', documents: ['The detention order', 'Anything the detainee has sent out'] },
        { who: 'A family member', what: 'Ask the authority in writing for copies of all papers and the date of service, and keep the acknowledgement.' },
      ],
      evidence: ORGANISE,
      escalation: ESC,
      uncertainty: UNCERT,
    },

    abstain: {
      type: 'result',
      title: 'The law or order is not known: please see a lawyer',
      summary:
        'Preventive detention laws differ in their grounds, authorities, time periods and Advisory Board process, so a guide cannot say anything law-specific without knowing which law applies. ' + ABSTAIN_NOTE + ' The most useful step is to get a lawyer to see the order itself as soon as possible.',
      provisions: [A22_3, A22_4_7, SEVENTH, HABEAS, A39A],
      unknowns: [
        'Which law, if any, is the basis for the detention.',
        'The date of the order and the authority that made it.',
        'Whether the detainee was given the grounds in writing.',
        'Whether this is preventive detention at all, or an ordinary arrest or other detention.',
      ],
      steps: [
        { who: 'A lawyer, or the District Legal Services Authority', what: 'Tell them you do not know which law applies and ask them to find out from the authority and the papers. Ask for urgent advice.', documents: ['Any paper that was given or shown'] },
        { who: 'A family member', what: 'Ask politely, in writing, which law and which order the detention is under, who made it, and the date.' },
        { who: 'The State Human Rights Commission or the National Human Rights Commission', what: 'Ask whether it can receive a complaint if you cannot find out where the person is or why.' },
      ],
      evidence: ORGANISE,
      escalation: ESC,
      uncertainty: ABSTAIN_NOTE + ' ' + UNCERT,
    },

    'no-order': {
      type: 'result',
      title: 'Preventive detention mentioned but no order shown',
      summary:
        'A person held under a preventive detention law should be under a written order that names the law, and Article 22(5) deals with communicating the grounds. If no order has been shown, it is not clear whether this is preventive detention at all, or an ordinary arrest or other custody, so ask which law and order is cited and see a lawyer quickly.',
      provisions: [A22_3, A22_4_7, SEVENTH, A21, HABEAS, A39A],
      unknowns: [
        'Whether an order exists and under which Act.',
        'Who is holding the person and where.',
        'Whether the person was produced before a magistrate (which would suggest an arrest in a criminal matter).',
        'The date and time the person was taken.',
      ],
      steps: [
        { who: 'A family member', what: 'Ask the authority politely and in writing: is the person held under a law, which one, who made the order, and can a copy be given. Note the answer and the time.', documents: ['A copy of your written request, with the date'] },
        { who: 'A lawyer, or the District Legal Services Authority', what: 'Say the order has not been shown and ask about urgent options, including a court remedy.' },
      ],
      evidence: ORGANISE,
      escalation: ESC,
      uncertainty: UNCERT,
    },

    'which-kind': {
      type: 'result',
      title: 'Is it an arrest, or preventive detention?',
      summary:
        'An ordinary arrest follows an alleged offence, and the person must be told the grounds, may consult a lawyer, and must be produced before a magistrate within 24 hours, not counting the journey (Article 22(1) and 22(2)). Preventive detention is meant to prevent a future act under a special law, and the arrest rules do not apply to it (Article 22(3)), but it has its own safeguards (Article 22(4) to 22(7)). Which one applies depends on the order and the law named in it. Another guide in this collection covers arrests in detail.',
      provisions: [
        { ref: 'Article 22(1) and 22(2)', kind: 'fundamental', why: 'For an arrest: grounds as soon as possible, a lawyer of choice, and production before the nearest magistrate within 24 hours, not counting the journey.', limits: 'Article 22(3) says these two clauses do not apply to a preventive detention.' },
        A22_3,
        A22_4_7,
        A21,
        A39A,
      ],
      unknowns: [
        'Whether there is a written detention order naming a law, or a case number and arrest papers.',
        'Whether the person has been before a magistrate.',
        'Which authority holds the person and where.',
      ],
      steps: [
        { who: 'A family member', what: 'Ask the authority politely whether the person is under arrest in a criminal case or held under a detention law, and under which one. Note the answer.' },
        { who: 'A lawyer, or the District Legal Services Authority', what: 'Ask them to confirm which system applies as soon as possible.' },
      ],
      evidence: ORGANISE,
      escalation: ESC,
      uncertainty: UNCERT,
    },

    concepts: {
      type: 'result',
      title: 'Article 22 and the Advisory Board in plain words',
      summary:
        'Preventive detention holds a person to prevent them from doing something in the future, rather than punishing something already alleged. Article 22(3) to 22(7) sets its safeguards. An Advisory Board is a body of persons qualified to be High Court judges that reviews, within the period the Constitution sets, whether there is sufficient cause for detention beyond that period. Details differ by law. This is general information, and a specific case needs a lawyer.',
      provisions: [A22_3, A22_4_7, SEVENTH, A21, A39A],
      unknowns: [
        'Which law, if any, applies to your question.',
        'How that law handles grounds, representation and the Advisory Board.',
        'Whether the law has been amended.',
      ],
      steps: [
        { who: 'You', what: 'Read the text of Article 22 on the official Constitution site, and read the Act on India Code if you have a specific law in mind.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'If this is about a real case, ask for advice and do not rely on a general explanation.' },
      ],
      evidence: ORGANISE,
      escalation: ESC,
      uncertainty: UNCERT,
    },
  },
};
