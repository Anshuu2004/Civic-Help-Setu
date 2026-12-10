// Equality and Discrimination Incident-to-Remedy Evidence Planner (#2962).
// Articles 14 to 17 and 29(2) are stated from the text of the Constitution. Named Acts are well known central laws; which
// one applies, and who may use it, depends on facts the guide does not ask for. The guide never infers anyone\'s identity
// and never says that discrimination has been established.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'Centralised Public Grievance Redress and Monitoring System (CPGRAMS), Government of India', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
  { label: 'National Human Rights Commission', url: 'https://nhrc.nic.in/', checkedOn: '2026-12-10' },
];

const A14 = {
  ref: 'Article 14',
  kind: 'fundamental',
  why: 'Equality before the law and equal protection of the laws, which applies to State action.',
  limits: 'The law allows reasonable classification, so different treatment is not always unlawful. It is mainly a protection against the State.',
};
const A15_1 = {
  ref: 'Article 15(1)',
  kind: 'fundamental',
  why: 'The State may not discriminate against any citizen only on grounds of religion, race, caste, sex or place of birth.',
  limits: 'Articles 15(3), 15(4) and 15(5) allow special provisions, for example for women, children and some disadvantaged groups. The word "only" matters, so the reason for the treatment matters.',
};
const A15_2 = {
  ref: 'Article 15(2)',
  kind: 'fundamental',
  why: 'No citizen may, only on grounds of religion, race, caste, sex or place of birth, be subject to any disability, liability or restriction regarding access to shops, public restaurants, hotels and places of public entertainment, or the use of wells, tanks, bathing ghats, roads and places of public resort maintained wholly or partly out of State funds or dedicated to the public.',
  limits: 'It covers listed places. Other private dealings may fall under other laws.',
};
const A16 = {
  ref: 'Article 16',
  kind: 'fundamental',
  why: 'Equality of opportunity in public employment or appointment, and no discrimination in it only on grounds of religion, race, caste, sex, descent, place of birth or residence.',
  limits: 'Article 16 allows reservation and other provisions, and recruitment rules differ. It is about State employment.',
};
const A17 = {
  ref: 'Article 17',
  kind: 'fundamental',
  why: 'Untouchability is abolished and its practice in any form is forbidden. Enforcing any disability arising from untouchability is an offence punishable by law.',
  limits: 'The offences and remedies are in Acts of Parliament, and a lawyer can identify which Act fits the facts.',
};
const A29_2 = {
  ref: 'Article 29(2)',
  kind: 'fundamental',
  why: 'No citizen may be denied admission into an educational institution maintained by the State or receiving aid out of State funds only on grounds of religion, race, caste, language or any of them.',
  limits: 'It concerns State-maintained or State-aided institutions and admission. Other protections apply to other cases.',
};
const PCR = {
  ref: 'Protection of Civil Rights Act, 1955',
  kind: 'statutory',
  why: 'It provides punishments for the practice of untouchability, for example in denying entry to places of worship or public places, or refusing services.',
  limits: 'Whether it fits depends on the facts and on how the conduct is described. It is enforced through the police and the courts, and a lawyer can advise.',
};
const ATROCITIES = {
  ref: 'Scheduled Castes and Scheduled Tribes (Prevention of Atrocities) Act, 1989',
  kind: 'statutory',
  why: 'It deals with offences against members of Scheduled Castes and Scheduled Tribes and with special courts and relief.',
  limits: 'Whether it applies depends on the facts and on who the persons involved are. This guide does not assume or ask anyone\'s background. A lawyer or legal aid counsel can tell you if it fits.',
};
const RPWD = {
  ref: 'Rights of Persons with Disabilities Act, 2016',
  kind: 'statutory',
  why: 'It deals with equality and non-discrimination for persons with disabilities, access, education and employment, and has Commissioners for Persons with Disabilities.',
  limits: 'It applies only if the matter relates to disability, and only if you choose to raise it. This guide does not assume anyone\'s health or ability.',
};
const POSH = {
  ref: 'Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013',
  kind: 'statutory',
  why: 'It requires employers to set up an Internal Committee to receive complaints of sexual harassment at the workplace.',
  limits: 'It applies only to sexual harassment matters. Other discrimination at work has other routes.',
};
const A39A = {
  ref: 'Article 39A',
  kind: 'directive',
  why: 'The State is to provide free legal aid so that justice is not denied because of economic or other disabilities.',
  limits: 'A Directive Principle guides the State. Free legal services come from the Legal Services Authorities Act, 1987, and the authority decides who is eligible.',
};

const EVID = [
  'Write a dated chronology in your own words: what happened, when, where, who was there, and what words were used, kept to facts. Mark the day you wrote it. Do not guess motives or label anyone.',
  'Keep original documents safe (notices, offer or rejection letters, messages, receipts, forms) and give copies when needed. Never alter, add to or delete anything.',
  'Record only what you can lawfully see or already have. Do not secretly enter private spaces, take other people\'s property, or confront or threaten anyone.',
  'Note the names and contact details of witnesses only if they are willing, and do not pressure them. Tell them what you plan to do with the information.',
  'Think about retaliation: tell a lawyer or legal aid counsel before you complain if you fear a bad response. Ask the body you approach what it can keep confidential, and do not assume it can.',
  'Redact or remove any detail you do not want to share before you give anyone a copy of your notes. This guide stores nothing, and its exported brief holds only multiple-choice answers.',
];

const ESC_BASE = [
  'Ask the lawyer or the District Legal Services Authority which forum fits your facts, and what is the safest first step if you fear retaliation.',
  'A High Court (Article 226) or the Supreme Court (Article 32) may be approached for Fundamental Rights against State action. A lawyer can advise whether and how.',
];

const ONE_LINE_LIMIT =
  'This guide cannot say that any treatment was discrimination in law. That depends on the facts, the exact rule used, and court decisions that change over time. It does not ask about or infer anyone\'s caste, religion, sex, disability or other identity.';

function statement(to) {
  return {
    title: 'Blank factual statement for a complaint (fill in yourself)',
    paragraphs: [
      'To: ' + to,
      'Date: [DATE]',
      'Subject: Complaint about treatment on [DATE OF INCIDENT] at [PLACE OR OFFICE]',
      'I, [YOUR NAME], write about an incident on [DATE] at [PLACE]. In [YOUR SETTING, FOR EXAMPLE A RECRUITMENT, A SERVICE OR A WORKPLACE] I was [WHAT HAPPENED, IN FACTS ONLY: WHO DID OR SAID WHAT, WHEN, IN WHAT ORDER].',
      'The reason given to me was [REASON GIVEN, OR NONE WAS GIVEN]. Other people in a similar position were [WHAT HAPPENED TO THEM, IF YOU KNOW FROM YOUR OWN OBSERVATION, OR LEAVE OUT].',
      'People who saw or know about it are [NAMES, ONLY IF THEY AGREE]. Documents I have are [LIST OF DOCUMENTS].',
      'If you choose, say here why you think the treatment was linked to a protected ground: [YOUR REASON, OR LEAVE OUT]. I ask that you look into this, tell me what action will be taken and who is dealing with it, and acknowledge this letter.',
      'Please keep my details confidential as far as the rules allow, and please do not treat me unfairly because I have written.',
      'Yours faithfully, [YOUR NAME AND CONTACT DETAILS]',
    ],
  };
}

export default {
  slug: 'discrimination-evidence-planner',
  issue: 2962,
  title: 'Equality and Discrimination: From Incident to Complaint Route',
  summary:
    'Choose who treated you unfairly and in what setting. The guide shows which equality articles (Articles 14 to 17 and 29(2)) and Acts may be relevant, which kind of body to approach, how to keep notes and documents safely, and how to think about retaliation. It never decides that discrimination happened, never asks or assumes anyone\'s identity, and stores nothing, so you can explore it anonymously.',
  jurisdiction:
    'India (Constitution of India and central law). Whether a Fundamental Right can be claimed depends largely on whether the State is involved. State laws, State commissions and service rules may add routes, so check the State position.',
  urgentNote:
    'If you or anyone is in immediate danger, call 112 (the national emergency number) or go to a safe place first. This guide can wait.',
  reviewNote:
    'The articles and Act descriptions are from the published text and general understanding, but a qualified legal reviewer has NOT yet checked this guide. It needs that review before anyone relies on it. Not covered: a verified directory of commissions and officers with jurisdiction checks, redaction tools before export (the guide asks no free-text questions, so the exported brief holds only the multiple-choice answers), a free-text incident chronology builder, translation, and accessibility testing with disabled users.',
  sources: SOURCES,
  start: 'actor',
  nodes: {
    actor: {
      type: 'question',
      prompt: 'Who treated you in the way you are worried about?',
      help: 'Pick the nearest. Nothing you choose is stored, and the guide never asks about your identity.',
      options: [
        { id: 'state', label: 'A government office, public authority or State-run body', next: 'state-setting' },
        { id: 'private', label: 'A private person, business or employer', next: 'private-setting' },
        { id: 'school', label: 'A school, college or university', next: 'education' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },
    'state-setting': {
      type: 'question',
      prompt: 'In what setting did it happen?',
      options: [
        { id: 'job', label: 'Recruitment, promotion, posting or conditions of a government job', next: 'state-employment' },
        { id: 'service', label: 'A government service, benefit, office or public facility', next: 'state-service' },
        { id: 'unsure', label: 'I am not sure', next: 'state-service' },
      ],
    },
    'private-setting': {
      type: 'question',
      prompt: 'In what setting did it happen?',
      options: [
        { id: 'place', label: 'Entry to or use of a shop, restaurant, hotel, place of entertainment, or a public well, road or similar place', next: 'private-public-place' },
        { id: 'work', label: 'At a private workplace', next: 'private-workplace' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },

    'state-employment': {
      type: 'result',
      title: 'Government employment: equality provisions that may be relevant',
      summary:
        'When a government body is the employer, Articles 14 and 16 (and Article 15 for discrimination on the listed grounds) are the first places to look. The route usually starts with the department and its rules, and for service disputes a tribunal may be the forum. Whether the treatment was lawful depends on the rule used and the facts.',
      provisions: [A14, A16, A15_1, RPWD, A39A],
      unknowns: [
        'The exact rule, notice or reason given for the decision.',
        'Whether others in a similar position were treated differently.',
        'Which department, and whether the matter concerns central or State government service.',
        'Whether a service tribunal (for example the Central Administrative Tribunal for some central matters) or an internal appeal is the proper forum.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write a factual chronology and gather the notice, advertisement, rule or order.', documents: ['The recruitment notice or service order', 'Your application or representation', 'Any reply or reason given'] },
        { who: 'The department\'s grievance officer or the appointing authority', what: 'Send a written complaint using the blank statement below, and keep the acknowledgement. Central departments also have the CPGRAMS portal, and States have their own portals.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which forum, such as an administrative tribunal or High Court, handles your kind of service matter, and how soon to act.' },
      ],
      evidence: EVID,
      escalation: [
        'Appeal to the next authority under the service rules, and ask for a written reply.',
        'Use CPGRAMS (jurisdiction: central government departments) or the State grievance portal. See the CPGRAMS source on this page.',
        'If the matter concerns a Scheduled Caste or Scheduled Tribe service safeguard and you choose to raise it, check whether the National Commission for Scheduled Castes or the corresponding commission for Scheduled Tribes can look at it, from the commission\'s own site.',
      ].concat(ESC_BASE),
      letter: statement('[GRIEVANCE OFFICER OR APPOINTING AUTHORITY, WITH DEPARTMENT NAME]'),
      uncertainty: ONE_LINE_LIMIT,
    },

    'state-service': {
      type: 'result',
      title: 'Government service or public facility: provisions that may be relevant',
      summary:
        'When a public authority or State-run facility is involved, Articles 14 and 15(1) are the usual starting points, and a grievance route within the department is usually where to begin. If the service is actually run by a private body, the answer may differ.',
      provisions: [A14, A15_1, A15_2, A17, RPWD, A39A],
      unknowns: [
        'The reason or rule given for the treatment, and whether it was written.',
        'Whether the body is government-run or private, as that affects which provisions fit.',
        'Whether others were treated differently in the same situation.',
        'Which department or State is responsible.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write a factual chronology and gather any notice, receipt, token, form or message.', documents: ['Any notice, receipt or form', 'Your application or complaint with the date'] },
        { who: 'The department\'s grievance officer', what: 'Send a written complaint using the blank statement below and keep the acknowledgement. Use the CPGRAMS portal for central departments or the State portal.' },
        { who: 'The State Human Rights Commission or the National Human Rights Commission', what: 'Ask whether the matter falls within their complaint scope, if it concerns a public servant\'s act.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether the treatment may be a legal matter and which forum fits.' },
      ],
      evidence: EVID,
      escalation: [
        'Appeal to the next authority in the department and ask for a written reply.',
        'Use CPGRAMS (jurisdiction: central government departments) or the State grievance portal.',
        'If the matter relates to disability and you choose to raise it, the Chief Commissioner or the State Commissioner for Persons with Disabilities may have a role. Check their official sites for jurisdiction.',
      ].concat(ESC_BASE),
      letter: statement('[GRIEVANCE OFFICER OR HEAD OF THE OFFICE]'),
      uncertainty: ONE_LINE_LIMIT,
    },

    'private-public-place': {
      type: 'result',
      title: 'Entry to or use of a public place by a private party',
      summary:
        'Article 15(2) forbids denying access to shops, public restaurants, hotels, places of public entertainment and listed public places only on grounds of religion, race, caste, sex or place of birth, and Article 17 abolishes untouchability. Specific Acts, such as the Protection of Civil Rights Act, 1955, set offences and remedies. Which one fits depends on the facts.',
      provisions: [A15_2, A17, PCR, ATROCITIES, A39A],
      unknowns: [
        'Whether the place is open to the public.',
        'What exactly was said or done, and by whom.',
        'Whether a witness, receipt, CCTV or message exists.',
        'Which Act, if any, covers the conduct. A lawyer can identify it.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write what happened, when, where and who saw it. Keep any receipt or message already with you.', documents: ['Receipt, ticket or message connected to it'] },
        { who: 'The local police station, or a lawyer or the District Legal Services Authority first', what: 'Ask how to make a complaint if the conduct may be an offence, and ask for a receipt for any complaint you give.' },
        { who: 'A lawyer', what: 'Ask which Act and which forum fit the facts.' },
      ],
      evidence: EVID,
      escalation: [
        'If the police do not take a complaint, ask for a written reason, and ask the lawyer about writing to a senior police officer.',
        'The State Human Rights Commission or the National Human Rights Commission can receive complaints in some matters, so check its scope.',
      ].concat(ESC_BASE),
      uncertainty: ONE_LINE_LIMIT,
    },

    'private-workplace': {
      type: 'result',
      title: 'A private workplace: where to look',
      summary:
        'Most Fundamental Rights are claimed against the State, so Articles 14 to 16 usually do not directly cover a private employer. Statutes and workplace policies may. Which route is right depends on the type of treatment, for example sexual harassment, disability, wages or termination.',
      provisions: [
        { ref: 'Articles 14 to 16', kind: 'fundamental', why: 'Equality principles that bind the State. A private employer is generally not directly covered, though the State\'s own conduct as regulator or contracting party may be.', limits: 'Whether a Fundamental Right can be claimed against a private party is decided by courts case by case.' },
        POSH,
        RPWD,
        { ref: 'Labour and employment laws', kind: 'statutory', why: 'Central and State labour laws deal with wages, hours, termination and workplace conditions, and the State labour department can receive complaints.', limits: 'Which law applies depends on the type of establishment and the issue. A lawyer or labour officer can identify it.' },
        A39A,
      ],
      unknowns: [
        'What kind of treatment, and whether it fits a named Act.',
        'Whether the workplace has a complaint committee or HR route.',
        'The size and type of the employer.',
        'Whether you are still working there.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write a factual chronology and gather appointment letters, policy documents and any messages.', documents: ['Appointment letter or terms of work', 'Any workplace policy', 'Messages or emails about the incident'] },
        { who: 'The employer\'s complaint route (for example the Internal Committee in sexual harassment matters, or HR)', what: 'Send a written complaint using the blank statement below if you are comfortable, and keep the acknowledgement.' },
        { who: 'A lawyer, a labour officer or the District Legal Services Authority', what: 'Ask which Act and which forum fit your facts, and how to protect yourself from retaliation.' },
      ],
      evidence: EVID,
      escalation: [
        'The State labour department can receive complaints about some employment matters, so check its scope.',
        'If the matter involves a possible offence, ask the lawyer about a police complaint.',
      ].concat(ESC_BASE),
      letter: statement('[HR OR COMPLAINT COMMITTEE OF THE EMPLOYER]'),
      uncertainty: ONE_LINE_LIMIT,
    },

    education: {
      type: 'result',
      title: 'Education: provisions that may be relevant',
      summary:
        'Admission and treatment in schools, colleges and universities are covered by several provisions, depending on whether the institution is run by the State, is aided, or is private. Articles 15 and 29(2) and the Right of Children to Free and Compulsory Education Act, 2009 are among those to look at. State rules differ.',
      provisions: [
        A15_1,
        A29_2,
        { ref: 'Article 21A and the Right of Children to Free and Compulsory Education Act, 2009', kind: 'statutory', why: 'Free and compulsory education for children from six to fourteen years, with duties on schools and governments.', limits: 'It covers elementary education. Other ages are covered by other laws and schemes, and admission details are set by the State.' },
        RPWD,
        A39A,
      ],
      unknowns: [
        'Whether the institution is State-run, aided or private.',
        'The reason or rule given, and whether it is written.',
        'The age of the student.',
        'Which State and which education authority is responsible.',
      ],
      steps: [
        { who: 'The student or parent', what: 'Ask the institution for the reason in writing, and keep a copy of the application and reply.', documents: ['Application and date', 'The reply or notice'] },
        { who: 'The block or district education officer, or the university or college grievance cell', what: 'Make a written complaint with the institution\'s reply attached, and keep the acknowledgement.' },
        { who: 'The State Commission for Protection of Child Rights, where a child is involved', what: 'Ask whether it can take up the matter.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which forum fits.' },
      ],
      evidence: EVID,
      escalation: ESC_BASE.concat(['Use the State education grievance route, and ask for a written reply.']),
      uncertainty: ONE_LINE_LIMIT + ' Age rules and admission steps differ by State and change. Check the current State rules.',
    },

    general: {
      type: 'result',
      title: 'Not sure where to start',
      summary:
        'Articles 14, 15, 16 and 17 protect against some kinds of unequal treatment, mostly by the State, and specific Acts cover some private conduct. A good first step is to write down facts and talk to a legal aid lawyer, who can help you work out which route fits and how to stay safe.',
      provisions: [A14, A15_1, A16, A17, A39A],
      unknowns: [
        'Who treated you in the way you are worried about, and in what setting.',
        'What written records exist.',
        'Whether others were treated differently.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write what happened in order, in facts only, with dates.' },
        { who: 'The District Legal Services Authority', what: 'Ask for a free consultation. The NALSA website shows how to reach it. Eligibility is decided by that authority.' },
        { who: 'The department or institution concerned', what: 'If you are comfortable, make a written representation and keep the acknowledgement.' },
      ],
      evidence: EVID,
      escalation: ESC_BASE,
      letter: statement('[PERSON OR OFFICE WHO CAN LOOK INTO IT]'),
      uncertainty: ONE_LINE_LIMIT,
    },
  },
};
