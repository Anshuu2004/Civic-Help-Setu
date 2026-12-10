// Bonded Labour and Forced Labour Rescue-to-Rehabilitation Rights Workflow (#2967). Survivor-centred and discreet.
// Rescue, release, inquiry and rehabilitation are kept as separate stages, and nothing here promises any release,
// support, payment or approval. The guide never advises confronting an employer.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'Ministry of Labour and Employment', url: 'https://labour.gov.in/', checkedOn: '2026-12-10' },
  { label: 'National Legal Services Authority: free legal aid and DLSA details', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
];

const ART_23 = {
  ref: 'Article 23',
  kind: 'fundamental',
  why: 'Traffic in human beings, begar and other similar forms of forced labour are forbidden, and any breach is an offence punishable in accordance with law. It protects everyone, and it can be enforced against private persons as well as the State.',
  limits: 'The State may require public service for public purposes. The exact offences and the process are in Acts of Parliament and State law, and courts decide how Article 23 applies to a given case.',
};

const ART_21 = {
  ref: 'Article 21',
  kind: 'fundamental',
  why: 'No person may be deprived of life or personal liberty except by procedure established by law. Court decisions have read it to include living with dignity.',
  limits: 'Its detailed meaning comes from court decisions and the facts of each case.',
};

const BLA = {
  ref: 'Bonded Labour System (Abolition) Act, 1976',
  kind: 'statutory',
  why: 'The Act abolishes the bonded labour system, frees people held in it, and cancels any obligation to repay a bonded debt. It describes bonded labour as forced or partly forced labour linked to a debt, advance or similar obligation. It gives roles to the District Magistrate and to officers the State authorises, and it provides for Vigilance Committees at district and sub-division level.',
  limits: 'Whether a situation is bonded labour in law depends on detailed facts. How the Act is carried out, and by whom, is set by State arrangements. Check the current text and State rules. This guide does not decide whether any person is a bonded labourer.',
};

const OTHER_LAWS = {
  ref: 'Labour, wage and migrant-worker laws, and current criminal law',
  kind: 'statutory',
  why: 'Unpaid or underpaid wages, unsafe work, the treatment of migrant workers, threats, or confinement may also fall under labour and criminal laws, besides the Bonded Labour Act.',
  limits: 'Labour laws have been consolidated and revised in recent years, and criminal law was reformed in 2024. Check which versions are in force and ask a lawyer or labour officer which apply.',
};

const LSA = {
  ref: 'Article 39A and the Legal Services Authorities Act, 1987',
  kind: 'directive',
  why: 'The State is to provide free legal aid so that justice is not denied because of economic or other disabilities. The Act sets up legal services authorities and lists classes of people who may get free legal services, which includes a victim of trafficking in human beings or begar.',
  limits: 'A Directive Principle guides the State. Free legal services come from the Act and depend on its conditions and on the authority\'s own checks.',
};

const SCHEME = {
  ref: 'Central and State schemes for the rehabilitation of released bonded labourers',
  kind: 'policy',
  why: 'The central government and some States have had schemes for the rehabilitation of people released from bonded labour.',
  limits: 'Schemes are set by the government, can change, and have their own conditions, forms and approvals. This guide does not state any amount, and it cannot promise that any support will be given. Check the current scheme on the official sites and with the district office.',
};

const STAGES_NOTE = 'Rescue, release, inquiry and rehabilitation are separate stages. A person can be reached by help at one stage and still be waiting at another, so ask the authority which stage the matter is in, and write down what you are told.';

const SURVIVOR_EVIDENCE = [
  'Your safety comes first. Do not take risks to collect proof, and do not tell the employer or anyone connected to them that you plan to leave or report.',
  'If you can do so safely, keep a private record of dates, places, work done, money paid or owed, and the names you know, in a few plain words. Record only what you know yourself. Nobody will judge you for what you cannot remember.',
  'Keep any papers you have, such as identity documents, messages or receipts, in a place the employer cannot reach, or give copies to someone you trust. Do not alter or destroy anything. If your documents are being held by someone else, say so to the authority.',
  'Do not post anything about the matter or any names in public or on social media. Share details only with the authority or support person you have chosen, and only with your consent. Location and employer details should be shared only when you choose and understand the reason.',
];

const ESCALATION = [
  'Call 112 if anyone is in immediate danger.',
  'Contact the District Magistrate\'s office or the officer the State has authorised, and ask for the matter to be taken up and for a written acknowledgement or reference number.',
  'Contact the district labour office, or the District Legal Services Authority for free legal services. The national legal services helpline is 15100, but numbers can change, so check nalsa.gov.in.',
  'The State or National Human Rights Commission can receive complaints, and a trusted civil-society organisation that works on bonded labour may help with the process. Check that any organisation is genuine before sharing details.',
  'A lawyer can say whether a High Court (Article 226) or the Supreme Court (Article 32) should be approached.',
];

export default {
  slug: 'bonded-labour-rights-workflow',
  issue: 2967,
  title: 'Bonded Labour and Forced Labour Rescue-to-Rehabilitation Rights Workflow',
  summary:
    'A discreet, survivor-centred guide. Choose the situation that is closest. It explains Article 23 and the Bonded Labour System (Abolition) Act, 1976 in plain words, keeps rescue, release, inquiry and rehabilitation as separate stages, and lists who to contact and how to keep a private record safely. It does not decide whether anyone is a bonded labourer, and it does not promise any release, support or payment.',
  jurisdiction:
    'India (Constitution of India and central law). The Act is carried out through the District Magistrate and State arrangements, and rehabilitation schemes are set by the central and State governments, so the right office, the process and the support available differ by State and district.',
  urgentNote:
    'If anyone is in immediate danger, call 112 (the national emergency number) or go to a safe place first. Do not confront an employer. If it is safe to do so, get to a place where you can phone. This guide can wait.',
  reviewNote:
    'The article and the Act are described from published sources, but a qualified legal reviewer has NOT yet checked this guide. It needs review against the current central and State rules before anyone relies on it. It cannot verify district authorities, official channels or the current scheme terms, and it has no accounts, consent screens, safe storage, deletion controls, location sharing or employer notification: it stores and sends nothing. Check each office and number on the official sites.',
  sources: SOURCES,
  start: 'topic',
  nodes: {
    topic: {
      type: 'question',
      prompt: 'Whose situation is it?',
      help: 'Pick the nearest one. You do not need to give your name, location or the employer\'s name. Nothing you choose is stored or sent.',
      options: [
        { id: 'self', label: 'I am being made to work and cannot leave freely, or I work to repay a debt', next: 'self-danger' },
        { id: 'other', label: 'Someone I know may be in that situation', next: 'other-q' },
        { id: 'helper', label: 'I am a helper, teacher, health worker, official or part of an organisation', next: 'helper-referral' },
        { id: 'freed', label: 'A person has been freed or has left, and asks about what comes next', next: 'stage-q' },
        { id: 'unsure', label: 'I am not sure', next: 'stages-overview' },
      ],
    },
    'self-danger': {
      type: 'question',
      prompt: 'Are you in danger right now?',
      options: [
        { id: 'danger', label: 'Yes, I am being threatened or hurt, or I fear I will be soon', next: 'safety-now' },
        { id: 'stuck', label: 'Not at this moment, but I cannot leave or I owe a debt I cannot repay', next: 'self-discreet' },
        { id: 'unsure', label: 'I am not sure', next: 'self-discreet' },
      ],
    },
    'other-q': {
      type: 'question',
      prompt: 'Is the person in danger right now?',
      options: [
        { id: 'danger', label: 'Yes, they may be threatened or hurt', next: 'safety-now' },
        { id: 'stuck', label: 'Not at this moment, but they seem unable to leave', next: 'other-report' },
        { id: 'unsure', label: 'I am not sure', next: 'other-report' },
      ],
    },
    'stage-q': {
      type: 'question',
      prompt: 'Which stage is the person at?',
      options: [
        { id: 'release', label: 'They have been reached or rescued and are waiting for release papers or an inquiry', next: 'release-inquiry' },
        { id: 'rehab', label: 'They have been released and ask about support afterwards', next: 'rehabilitation' },
        { id: 'unsure', label: 'I am not sure', next: 'stages-overview' },
      ],
    },
    'safety-now': {
      type: 'result',
      title: 'Danger right now',
      summary:
        'Safety comes first. Do not confront the employer or anyone else. Get to a safe place if you can do so without being noticed, and call for help. Questions about papers and rights can wait.',
      provisions: [ART_21, ART_23, BLA],
      unknowns: [
        'Whether you or the person can reach a phone or a safe place.',
        'The district, so that the right local officers can be reached.',
        'Whether anyone else, such as a child, is also in danger.',
      ],
      steps: [
        { who: 'You, or a person who is with you', what: 'Call 112 if you can do so safely. Say where you are as best you can and that someone is in danger. You may ask whoever answers how your details can be kept private.' },
        { who: 'A trusted person outside the workplace', what: 'If you cannot call, ask someone you trust to call 112 or the district officers for you, and give them only what is needed.' },
        { who: 'The police or the officer who arrives', what: 'Ask who they are, ask for a reference number, and ask what will happen next. You can ask to speak to a legal aid lawyer.' },
      ],
      evidence: SURVIVOR_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'This guide cannot send help, check danger or decide whether a situation is bonded labour. It only points to the emergency number and to the route that follows. ' + STAGES_NOTE,
    },
    'self-discreet': {
      type: 'result',
      title: 'You cannot leave freely or work to repay a debt, and you are not in danger at this moment',
      summary:
        'You have not done anything wrong. You can ask for help quietly, without confronting anyone. Choose who to tell and when. The route is through the District Magistrate\'s office or officers the State has authorised, the police or the labour office, and free legal services are available through the legal services authority if you qualify.',
      provisions: [ART_23, BLA, OTHER_LAWS, LSA],
      unknowns: [
        'Whether you are free to leave, to keep your own documents and to be paid.',
        'Whether a debt or advance is involved, and who holds the records.',
        'Which district you are in, and which officers serve it.',
        'Whether you would like to be named or want help to stay anonymous as far as the law allows.',
      ],
      steps: [
        { who: 'You', what: 'Decide whether you would like to tell one person you trust. If you are able, find out the nearest safe place you can go to, and keep the emergency number 112 in mind.' },
        { who: 'The District Magistrate\'s office, the district labour office, or the police', what: 'When you can do so safely, ask how to report. You can ask whether you may do so without giving your employer\'s name at first, and how your details will be kept private. Ask for a written acknowledgement or reference number.', documents: ['Any document you hold that shows your name and age', 'Your private record of dates, work and money, if you have kept one'] },
        { who: 'The District Legal Services Authority', what: 'Ask for free legal services. The national legal services helpline is 15100, but numbers can change, so check nalsa.gov.in. Eligibility is decided by that authority.' },
        { who: 'A trusted civil-society group, if you choose', what: 'Ask whether they can accompany you to the office. Check that the group is genuine before sharing details.' },
      ],
      evidence: SURVIVOR_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'This guide cannot say whether your situation is bonded labour in law, how long anything will take, or what support may follow. ' + STAGES_NOTE,
    },
    'other-report': {
      type: 'result',
      title: 'Someone you know may be unable to leave',
      summary:
        'You can help most by listening, staying safe yourself, and finding the right office for them, not by confronting the employer. The person should decide what is done wherever possible. If they are a child, use the child protection route and Childline 1098 as well.',
      provisions: [ART_23, BLA, OTHER_LAWS, LSA],
      unknowns: [
        'Whether the person wants help, and whether they have agreed to you contacting anyone.',
        'Whether the person is a child.',
        'The district and which officers serve it.',
        'Whether you have a safe way to stay in touch with the person.',
      ],
      steps: [
        { who: 'You', what: 'Listen without judging. Ask the person what they would like to happen. Do not ask them to describe painful events, and do not make promises you cannot keep.' },
        { who: 'The District Magistrate\'s office, the district labour office, or the police', what: 'Ask how a concern can be reported and how the person\'s details are kept private. Share the person\'s location or the employer\'s details only after they agree or when it is needed for their safety, and tell them what you shared.', documents: ['Basic facts you already know, in a few plain words'] },
        { who: 'The District Legal Services Authority', what: 'Ask how the person can get free legal services. Eligibility is decided by that authority.' },
      ],
      evidence: SURVIVOR_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'This guide cannot tell whether the person is in bonded labour, and cannot say what the authorities will do. ' + STAGES_NOTE,
    },
    'helper-referral': {
      type: 'result',
      title: 'For helpers, officials and organisations',
      summary:
        'Your role is to connect the person with the right office quietly and with their consent where possible. Do not enter a workplace, confront an employer, or share details beyond what is needed. Keep the person informed at every step.',
      provisions: [ART_23, BLA, OTHER_LAWS, LSA, SCHEME],
      unknowns: [
        'Whether the person has given informed consent to each step.',
        'Whether the person is a child, a migrant worker or someone with a disability, which may need different routes and support.',
        'The district, and the current contact details of the responsible officers.',
        'Whether your organisation has a safeguarding and confidentiality policy.',
      ],
      steps: [
        { who: 'You', what: 'Explain in simple words what you can and cannot do, and ask for consent before sharing the person\'s location or the employer\'s details with anyone. Write down what the person agreed to.' },
        { who: 'The District Magistrate\'s office or the officer the State has authorised', what: 'Ask for the current process for reporting and for the release and inquiry stages. Ask for a named contact and reference number.', documents: ['The person\'s agreed account, kept private', 'Any identity document the person chooses to share'] },
        { who: 'The district labour office, the police and the District Legal Services Authority', what: 'Coordinate so that the person is not asked to repeat painful details to each office.' },
        { who: 'Your own organisation', what: 'Check the current rules on reporting duties, data protection and consent. Duties of this kind need legal review.' },
      ],
      evidence: SURVIVOR_EVIDENCE.concat(['Keep notes about the person only as long as needed, in a secure place, and share them only with those who need them.']),
      escalation: ESCALATION,
      uncertainty:
        'This guide cannot verify district contacts or current processes, and a helper should not rely on it alone. ' + STAGES_NOTE,
    },
    'release-inquiry': {
      type: 'result',
      title: 'After a rescue: release and inquiry',
      summary:
        'After a person is reached or rescued, the authorities work through further stages under the Act. Release and the inquiry are separate from rehabilitation. Ask the authority which stage the matter is in, what documents are needed, and who the contact person is. This guide does not say how long any stage takes.',
      provisions: [BLA, ART_23, LSA, OTHER_LAWS],
      unknowns: [
        'Which stage the matter is in, and who is dealing with it.',
        'Whether release papers or a similar record of release have been issued, and by whom.',
        'Whether the person has been told their rights in a language they understand.',
        'Whether unpaid wages, documents held by others, or offences by others are being looked into.',
      ],
      steps: [
        { who: 'The person or a helper', what: 'Ask the District Magistrate\'s office or the officer dealing with the matter which stage it is at, what the inquiry covers, and what documents are given at release. Ask for a written note of the answer.', documents: ['Any paper issued so far, with its date', 'The name and number of the officer dealing with the matter'] },
        { who: 'The person or a helper', what: 'Ask for the person\'s statement to be taken in a place and in a language where they are comfortable, and ask whether a legal aid lawyer or support person may be present.' },
        { who: 'The District Legal Services Authority', what: 'Ask for a legal aid lawyer to help with the inquiry, with any claim for unpaid wages and with any complaint against others.' },
      ],
      evidence: SURVIVOR_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'This guide cannot say what stage the matter is in, how long it will take, what the inquiry will find, or whether any paper will be issued. ' + STAGES_NOTE,
    },
    rehabilitation: {
      type: 'result',
      title: 'After release: asking about rehabilitation and support',
      summary:
        'Rehabilitation is a separate stage that follows release. Support, if any, depends on the current rules and schemes, on the person\'s situation, and on the decision of the officers concerned. This guide cannot promise any support or payment, and it does not state amounts.',
      provisions: [SCHEME, BLA, LSA, ART_21],
      unknowns: [
        'Whether the person has release papers or a similar record, and from whom.',
        'Which central or State scheme is current, and what it offers and requires.',
        'Which district office takes the application, and what papers are needed.',
        'The person\'s needs, for example housing, health, schooling for children, skills or work.',
      ],
      steps: [
        { who: 'The person or a helper', what: 'Ask the District Magistrate\'s office or the district labour office which schemes are current, what papers are needed and how to apply. Ask for a written note of the answer and a reference number.', documents: ['Release papers or a similar record, if issued', 'Identity documents, if available', 'A private record of work and dates, if one was kept'] },
        { who: 'The District Legal Services Authority', what: 'Ask for help with applications and with any claim the person may have, including unpaid wages. Eligibility is decided by that authority.' },
        { who: 'Health, school and social services', what: 'Ask separately about services the person and any children may use, such as health care and schooling, that do not depend on the rehabilitation process.' },
        { who: 'A trusted civil-society group, if the person chooses', what: 'Ask whether they can help with the process and follow-up. Check that the group is genuine.' },
      ],
      evidence: SURVIVOR_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Support depends on current schemes and on decisions by officers, which this guide cannot predict or promise. It does not state any amount. ' + STAGES_NOTE,
    },
    'stages-overview': {
      type: 'result',
      title: 'The stages in plain words, and where to start when you are not sure',
      summary:
        'Article 23 forbids forced labour and trafficking. The Bonded Labour System (Abolition) Act, 1976 abolishes bonded labour and gives roles to the District Magistrate and authorised officers. In practice, help comes in separate stages, and you can ask for help at any of them.',
      provisions: [ART_23, BLA, SCHEME, LSA],
      unknowns: [
        'Whether anyone is in danger now.',
        'Which stage the person is at, if any.',
        'The district and which officers serve it.',
      ],
      steps: [
        { who: 'Anyone', what: 'Rescue is reaching a person who needs help to leave, and it may involve the police and district officers. Call 112 if anyone is in danger.' },
        { who: 'The District Magistrate\'s office or the officer the State has authorised', what: 'Release is the stage where the authority records that a person is free of the bonded labour obligation. Ask what papers are given.' },
        { who: 'The same authorities', what: 'An inquiry looks into the facts and any offences. Ask who is responsible and how the person is protected during it.' },
        { who: 'The district labour office and related offices', what: 'Rehabilitation is support for the person after release, under current schemes. Ask what exists and how to apply.' },
        { who: 'The District Legal Services Authority', what: 'Ask for free legal services at any stage. The national legal services helpline is 15100, but numbers can change.' },
      ],
      evidence: SURVIVOR_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'This is a simple description of stages that are set by the Act, State rules and current schemes, and it may not match what happens in your district. ' + STAGES_NOTE,
    },
  },
};
