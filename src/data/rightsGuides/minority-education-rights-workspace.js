// Cultural and Linguistic Minority Education Rights Support Workspace (#2965). Article numbers and their plain
// meaning are from the text of the Constitution of India. The guide never infers minority status from a name,
// language or place, never says Article 30 exempts an institution from every regulation, and never replaces the
// authoritative legal text with a summary or a translation.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'National Commission for Minorities', url: 'https://ncm.nic.in/', checkedOn: '2026-12-10' },
  { label: 'Ministry of Education', url: 'https://www.education.gov.in/', checkedOn: '2026-12-10' },
];

const TEXT_NOTE = 'Only the official text of the Constitution and of each Act is authoritative. A translation or a plain-language summary, including this one, never replaces it. If a translation and the official text seem to differ, rely on the official text and ask a lawyer.';

const ART_29 = {
  ref: 'Article 29(1)',
  kind: 'fundamental',
  why: 'Any section of citizens residing in India or any part of it, having a distinct language, script or culture, has the right to conserve it. This right is about conserving language, script and culture. It is not limited to minorities in the sense of Article 30, and it does not by itself create a right to run an institution.',
  limits: 'It is a right to conserve. How it is applied in education depends on the law, State policy and the facts. Do not assume that anyone has a particular language, script or culture.',
};

const ART_29_2 = {
  ref: 'Article 29(2)',
  kind: 'fundamental',
  why: 'No citizen can be denied admission to any educational institution maintained by the State or receiving aid out of State funds on grounds only of religion, race, caste, language or any of them.',
  limits: 'It covers State-maintained and State-aided institutions and denial on those grounds only. It does not remove merit or other lawful admission criteria.',
};

const ART_30 = {
  ref: 'Article 30(1)',
  kind: 'fundamental',
  why: 'All minorities, whether based on religion or language, have the right to establish and administer educational institutions of their choice. This is separate from Article 29(1): it is about institutions, not about conserving a language or culture in general.',
  limits: 'Article 30 does not exempt an institution from every regulation. Court decisions have allowed reasonable regulation, for example to maintain educational standards, while protecting the core of management. Who is a minority, and for which area, is decided by law and courts. Do not assume anyone\'s status.',
};

const ART_30_AID = {
  ref: 'Article 30(2)',
  kind: 'fundamental',
  why: 'In granting aid to educational institutions, the State cannot discriminate against an institution only because it is under the management of a minority, whether based on religion or language.',
  limits: 'Conditions that apply to all institutions, such as standards and accounts, can still apply. Whether an institution is a minority institution can itself be disputed.',
};

const ART_350 = {
  ref: 'Article 350',
  kind: 'directive',
  why: 'Every person is entitled to submit a representation for the redress of any grievance to any officer or authority of the Union or of a State in any of the languages used in the Union or in the State, as the case may be.',
  limits: 'It is one of the Special Directives in Part XVII, not a Fundamental Right, and the label shown for it here is only the nearest available. It is about submitting a representation and does not say which language the reply must be in. How far it can be enforced is a question for a lawyer, and local rules and practice on accepted languages differ.',
};

const ART_350A = {
  ref: 'Article 350A',
  kind: 'directive',
  why: 'Every State and every local authority within the State is to endeavour to provide adequate facilities for instruction in the mother tongue at the primary stage of education to children belonging to linguistic minority groups.',
  limits: 'It is a direction to endeavour, so it guides the State and is not by itself a promise of a particular school. It is one of the Special Directives in Part XVII of the Constitution, not a Fundamental Right. The details are in State policy.',
};

const ART_21A = {
  ref: 'Article 21A and the Right of Children to Free and Compulsory Education Act, 2009',
  kind: 'statutory',
  why: 'Article 21A makes elementary education for children from six to fourteen years a Fundamental Right as the State decides by law, and the 2009 Act sets out entitlements and duties for schools and governments.',
  limits: 'State rules set admission procedures. Whether and how the Act applies to a particular institution that claims Article 30 protection is a question for a lawyer. Check the current text.',
};

const ART_14_15 = {
  ref: 'Articles 14 and 15(1)',
  kind: 'fundamental',
  why: 'Equality before the law and equal protection of the laws, and no discrimination by the State only on grounds of religion, race, caste, sex or place of birth.',
  limits: 'They apply to State action. Reasonable classification and special provisions allowed by the Constitution are not discrimination in this sense.',
};

const ART_226_32 = {
  ref: 'Articles 32 and 226',
  kind: 'fundamental',
  why: 'The Supreme Court (Article 32) and the High Courts (Article 226) can be approached to enforce Fundamental Rights.',
  limits: 'Courts often expect other remedies to be considered first. A lawyer can say whether and how a court should be approached.',
};

const COMMISSION_ROUTE = 'Ask a lawyer whether a statutory commission can take up the matter, such as the National Commission for Minorities or a State minorities commission, a commission for minority educational institutions, or the State Commission for Protection of Child Rights, and check what each can currently do.';

const ESCALATION = [
  'Ask the office for a written reply and note the date you asked.',
  'Use the public grievance route for that department (for example CPGRAMS for central departments, or the State portal).',
  'Take advice from a lawyer or your District Legal Services Authority about which tribunal, commission or court is the right place.',
  COMMISSION_ROUTE,
  'A High Court (Article 226) or the Supreme Court (Article 32) may be approached to enforce Fundamental Rights; a lawyer can tell you whether and how in your case.',
];

const NEUTRAL_EVIDENCE = [
  'Keep originals safe and share copies. Keep every order, notice, reply and acknowledgement, with dates.',
  'Describe events neutrally and factually. Do not guess at anyone\'s community, language or motives.',
  'You do not have to state a religion, community or mother tongue to ask for a copy of an order or the rule behind it. Say it only if you choose to.',
  'Keep a child out of arguments with an institution and share only what is needed. Do not post names, images or details of children or staff publicly.',
];

export default {
  slug: 'minority-education-rights-workspace',
  issue: 2965,
  title: 'Cultural and Linguistic Minority Education Rights Support Workspace',
  summary:
    'Choose the kind of issue: admission, discrimination, administration, language access, recognition or affiliation, or regulatory action. The guide explains Articles 29 and 30 side by side, shows what may be relevant and which questions to ask, and helps you prepare a written representation. It never infers anyone\'s minority status from a name, language or place, and it never replaces the official legal text.',
  jurisdiction:
    'India (Constitution of India and central law). Education is shared between the Union and the States, so State laws, State rules and the State education department matter a great deal. Which office or commission is competent depends on the State, the kind of institution and the board it is affiliated to, and this guide cannot verify that.',
  urgentNote:
    'If anyone is in immediate danger, call 112 (the national emergency number) or move to a safe place first. If a child is in danger, 1098 is the national child helpline. This guide can wait.',
  reviewNote:
    'The articles below were written from the published text of the Constitution, but a qualified legal reviewer has NOT yet checked this guide, and complex institutional disputes need human review by qualified experts before anyone relies on it. It is in English only: it does not offer translations, and it does not look up the current minority status of any institution, which authority is competent in your State, or any judgment. ' + TEXT_NOTE,
  sources: SOURCES,
  start: 'topic',
  nodes: {
    topic: {
      type: 'question',
      prompt: 'What kind of issue is it?',
      help: 'Pick the nearest one. You can go back and try another. You are never asked for your name, religion, language or community, and nothing you choose is stored or sent.',
      options: [
        { id: 'admission', label: 'Admission to an institution was refused, delayed or conditioned', next: 'adm-inst' },
        { id: 'discrimination', label: 'A student or staff member was treated unequally inside an institution', next: 'discrimination' },
        { id: 'administration', label: 'A dispute about who manages the institution, its governing body or its staff', next: 'administration' },
        { id: 'language', label: 'It is about language, script or culture in education or in dealing with offices', next: 'lang-what' },
        { id: 'recognition', label: 'Recognition, affiliation or a certificate for the institution was refused or withdrawn', next: 'recognition' },
        { id: 'regulatory', label: 'An order, notice, inspection or penalty was issued to the institution', next: 'regulatory' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },
    'adm-inst': {
      type: 'question',
      prompt: 'What do you know about the institution?',
      options: [
        { id: 'public', label: 'It is run by the State or receives State aid', next: 'adm-public' },
        { id: 'claims', label: 'It says or is described as a minority institution', next: 'adm-minority' },
        { id: 'unsure', label: 'I am not sure how it is run or funded', next: 'general' },
      ],
    },
    'lang-what': {
      type: 'question',
      prompt: 'What is the language matter about?',
      options: [
        { id: 'instruction', label: 'Learning in the mother tongue at the primary stage', next: 'lang-instruction' },
        { id: 'culture', label: 'Conserving a language, script or culture (for example through a school, class or programme)', next: 'lang-culture' },
        { id: 'offices', label: 'Writing to or dealing with an office in my language', next: 'lang-offices' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },
    'adm-public': {
      type: 'result',
      title: 'Admission to a State-run or State-aided institution',
      summary:
        'Article 29(2) bars denial of admission to a State-maintained or State-aided institution on grounds only of religion, race, caste or language. It does not remove merit or other lawful admission criteria. If elementary education is involved, Article 21A and the 2009 Act may also matter.',
      provisions: [ART_29_2, ART_14_15, ART_21A],
      unknowns: [
        'The reason the institution gave, and whether it is in writing.',
        'The admission rules and the date they were published.',
        'The stage of education and the State.',
        'Whether others were treated differently on the same facts.',
      ],
      steps: [
        { who: 'The applicant or a parent or guardian', what: 'Collect the application, the admission rules and any reply, with dates.', documents: ['Admission application with date', 'The prospectus or admission rules', 'The refusal or any reply from the institution'] },
        { who: 'The institution', what: 'Ask in writing for the reason for the decision and the rule relied on.' },
        { who: 'The block or district education officer, or the State education department', what: 'If there is no clear answer, send a written complaint with the institution\'s reply attached.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether Article 29(2) or the 2009 Act applies and which forum is correct. ' + TEXT_NOTE },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Admission rules differ by State, stage and kind of institution and change over time. This guide cannot say whether a refusal was lawful.',
    },
    'adm-minority': {
      type: 'result',
      title: 'Admission to an institution described as a minority institution',
      summary:
        'Article 30(1) protects the right of minorities to establish and administer educational institutions of their choice, and court decisions have considered how admission works in such institutions, including for people outside the minority. Article 30 does not exempt an institution from every regulation. This guide does not assume that the institution or the applicant belongs to any group.',
      provisions: [ART_30, ART_30_AID, ART_29_2, ART_21A],
      unknowns: [
        'Whether the institution has minority status recognised by a competent authority, which authority, and the date.',
        'Whether the institution is aided, and what the admission rules say.',
        'Whether the matter is about a quota, seat, merit criterion or another condition.',
        'The State, and any State rules on admission that apply to such institutions.',
      ],
      steps: [
        { who: 'The applicant or a parent or guardian', what: 'Collect the admission rules, the application, and any reply, with dates. Ask the institution, in writing, for the basis on which it claims any special status, if relevant.', documents: ['Admission rules or prospectus', 'Application and any reply', 'Any recognition or status certificate the institution shows'] },
        { who: 'The institution', what: 'Ask for the written reason and the rule relied on, and keep a copy.' },
        { who: 'The State education department or affiliating board', what: 'Send a written complaint with the institution\'s reply attached, and keep the acknowledgement.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask how Articles 29 and 30 and State rules apply to this institution. ' + TEXT_NOTE },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Court decisions on admission in minority institutions are detailed, and rules differ by State. Complex disputes need human review by a qualified lawyer. This guide cannot predict an outcome.',
    },
    discrimination: {
      type: 'result',
      title: 'Unequal treatment of a student or staff member',
      summary:
        'What applies depends on who acted. Public and aided institutions are bound by equality provisions in a way a private body may not be, and other Acts may apply. This guide does not decide whether any treatment was discriminatory.',
      provisions: [
        ART_14_15,
        ART_29_2,
        { ref: 'Statutes on discrimination, disability, atrocities and workplace conduct', kind: 'statutory', why: 'Specific Acts of Parliament and State laws may cover the situation, for example Acts on civil rights, atrocities, disability or workplace conduct.', limits: 'Which Act applies depends on the facts and the people involved. A lawyer can identify it. Check the current official text.' },
      ],
      unknowns: [
        'The type of institution: State-run, aided or private.',
        'What was done, to whom and when, and the stated reason.',
        'Whether an internal complaints process exists and whether it was used.',
        'Whether there is a witness or a record.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write down, neutrally and in order, what happened, with dates, places and any reason given.', documents: ['Any notice, message or report about the event'] },
        { who: 'The institution\'s grievance or complaints committee', what: 'Use any internal route the institution has and keep a copy of what you sent and the reply.' },
        { who: 'The education department, or the State or National Commission as a lawyer advises', what: 'Make a written complaint if the internal route does not help.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which Act and which forum fit your facts.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Whether treatment was lawful depends on the facts, the law and the type of institution. This guide only shows where to look.',
    },
    administration: {
      type: 'result',
      title: 'Management, governing body and staff of an institution',
      summary:
        'The right to "administer" in Article 30(1) has been considered in many court decisions. They allow reasonable regulation, for example to maintain educational standards, but also protect core decisions of management. Disputes may involve trust or society law, State education law and service rules for staff.',
      provisions: [
        ART_30,
        ART_30_AID,
        { ref: 'State education Acts, rules on aided institutions, and the governing documents of the body', kind: 'statutory', why: 'Many States have education Acts and rules on management committees, appointments and service conditions for staff of aided institutions. The institution\'s own trust deed or society rules also matter.', limits: 'These differ by State and kind of institution. Check the current Act of your State and ask the education department which applies.' },
      ],
      unknowns: [
        'Whether the institution is aided or unaided, and which body manages it.',
        'Whether the institution claims minority status, on what basis and from which authority. Do not assume it.',
        'What decision is in dispute, who made it, and under what rule.',
        'Whether an appeal or tribunal route is written into the relevant Act.',
      ],
      steps: [
        { who: 'The person or group raising the matter', what: 'Collect the governing documents, the decision or notice, and any correspondence, with dates.', documents: ['Trust deed, society rules or by-laws', 'The decision or notice in question', 'Correspondence with the institution or department'] },
        { who: 'The education department or registering office', what: 'Ask in writing which Act applies and what appeal or review route exists. Keep the acknowledgement.' },
        { who: 'A lawyer', what: 'Ask which tribunal or court deals with this kind of dispute in your State.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Management disputes turn on detailed law that differs by State and on the institution\'s own documents. Complex disputes need human review by qualified experts. This guide cannot judge them.',
    },
    'lang-instruction': {
      type: 'result',
      title: 'Learning in the mother tongue at the primary stage',
      summary:
        'Article 350A directs States and local authorities to endeavour to provide adequate facilities for instruction in the mother tongue at the primary stage for children belonging to linguistic minority groups. The details depend on State language and education policy. This guide does not assume any child\'s mother tongue.',
      provisions: [ART_350A, ART_29, ART_21A],
      unknowns: [
        'The State, and its policy on languages of instruction at the primary stage.',
        'Whether a government or aided school already exists nearby with instruction in the language concerned.',
        'Whether the need is for a new class or section, a school, or books or teachers in an existing school.',
        'Who in the district education office is responsible for such requests.',
      ],
      steps: [
        { who: 'Parents or guardians, or a local group', what: 'Write down, neutrally, the language, the stage of education, the number of children, and the school or area. Do not include children\'s names in anything shared more widely than the education office.', documents: ['Any school record showing the language of instruction', 'Earlier requests and replies'] },
        { who: 'The block or district education officer', what: 'Make a written request for facilities for instruction in the language, asking what State policy says. Keep the acknowledgement.' },
        { who: 'The State education department, or the Special Officer for linguistic minorities under Article 350B (check the current office on the official site)', what: 'If there is no reply, write to them and ask who deals with such requests. Check the current office holder and rules on the official site.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Article 350A directs the State to endeavour, so it does not promise a particular school or class. State policy differs, and this guide does not verify it. ' + TEXT_NOTE,
    },
    'lang-culture': {
      type: 'result',
      title: 'Conserving a language, script or culture',
      summary:
        'Article 29(1) protects the right of any section of citizens with a distinct language, script or culture to conserve it. It is separate from Article 30(1), which concerns minority educational institutions. Article 29(1) does not by itself require the State to fund a programme.',
      provisions: [ART_29, ART_30, ART_350A],
      unknowns: [
        'Whether the matter is about a school, a programme, an exam, an event or an official decision.',
        'Whether a public authority has refused or restricted it, and under which rule.',
        'The State, and its policy on languages and scripts in education.',
      ],
      steps: [
        { who: 'The people raising the matter', what: 'Describe, neutrally, what is to be conserved or taught and what decision was made, with dates.', documents: ['Any notice or order', 'Earlier applications and replies'] },
        { who: 'The authority that made the decision', what: 'Ask in writing for the rule relied on and for an acknowledgement.' },
        { who: 'The education department or a cultural or language body of the State', what: 'Ask what support or recognition schemes exist and whether any apply. These are policy decisions that can change.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether Article 29(1) or Article 30 is relevant, and if so how. ' + TEXT_NOTE },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'How Article 29(1) works in practice depends on the facts and on court decisions. This guide does not assume anyone\'s language, script or culture.',
    },
    'lang-offices': {
      type: 'result',
      title: 'Writing to or dealing with an office in your own language',
      summary:
        'Article 350 allows a person to submit a representation for the redress of a grievance to any officer or authority of the Union or a State in any of the languages used in the Union or in the State. Which languages an office works in and replies in is set by official language laws and rules. A template for a representation is below.',
      provisions: [
        ART_350,
        { ref: 'Official language laws and State rules', kind: 'statutory', why: 'The Union and each State have laws and rules on the official languages of administration and on the languages in which forms, notices and replies are issued.', limits: 'They differ by State and by office, and change. Check the current official text for your State.' },
        { ref: 'Right to information and public grievance systems', kind: 'policy', why: 'Many offices accept grievances and information requests through portals and counters in several languages.', limits: 'Which languages are available is a policy and practice matter that varies. Ask the office.' },
      ],
      unknowns: [
        'The office, the State and the language concerned.',
        'Whether forms or notices are available in that language.',
        'Whether the office has a rule or practice on the language it accepts and replies in.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write the representation in the language you are comfortable in, keep a copy, and ask for a stamped acknowledgement. If you also provide a version in another language, make sure the meaning matches, and keep the first version.', documents: ['A copy of the representation', 'The acknowledgement or receipt number'] },
        { who: 'The office concerned', what: 'Ask in writing which languages it accepts and replies in, and whether it can provide an interpreter or an accessible format for any disability.' },
        { who: 'The grievance officer of the department', what: 'If the office refuses to accept your representation because of its language, send it to the grievance officer, and keep proof of sending.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      letter: {
        title: 'Representation for the redress of a grievance (your own copy; fill in the blanks; write it in the language you choose)',
        paragraphs: [
          'To: [NAME AND DESIGNATION OF THE OFFICER], [OFFICE AND ADDRESS]',
          'Date: [DATE]',
          'Subject: Representation about [SHORT DESCRIPTION OF THE MATTER], reference [REFERENCE NUMBER, IF ANY]',
          'I submit this representation under Article 350 of the Constitution in [LANGUAGE]. It concerns [WHAT HAPPENED, IN A FEW NEUTRAL SENTENCES, WITH DATES].',
          'Please acknowledge receipt, tell me which officer is dealing with the matter, and tell me what further steps, if any, are needed from me. If a reply in [LANGUAGE] or in an accessible format [FOR EXAMPLE LARGE PRINT OR AUDIO] is possible, I request it.',
          'If this office is not the right one, please tell me which office is, and forward this representation if the rules allow.',
          '[YOUR NAME], [YOUR CONTACT DETAILS]',
        ],
      },
      uncertainty:
        'Article 350 is about submitting a representation. It does not by itself decide the language of the reply. This guide has no translations and cannot check which languages your State\'s offices accept. ' + TEXT_NOTE,
    },
    recognition: {
      type: 'result',
      title: 'Recognition, affiliation or a status certificate refused or withdrawn',
      summary:
        'Recognition and affiliation are decided under the rules of the board, university or State department, and a minority status certificate, where one is issued, is decided by an authority named in the relevant law or rules. Article 30 does not exempt an institution from every regulation. This guide does not assume the institution\'s status.',
      provisions: [
        ART_30,
        ART_30_AID,
        { ref: 'Board, university and State rules on recognition and affiliation', kind: 'policy', why: 'Boards, universities and State departments publish the conditions for recognition and affiliation and the process for review or appeal.', limits: 'These rules change. Ask for the current version in writing and check that it applies to the institution.' },
        { ref: 'Commissions and authorities for minorities and minority educational institutions', kind: 'statutory', why: 'The National Commission for Minorities and, in some States, State commissions exist, and a statutory body for minority educational institutions was created by an Act of Parliament in 2004.', limits: 'What each body can decide, and for which institutions, is set by the law and can change. Check the current text and ask a lawyer before relying on it.' },
      ],
      unknowns: [
        'Which authority refused or withdrew the recognition, affiliation or certificate, and under which rule.',
        'The reasons given, and whether there is a stated review or appeal route.',
        'Whether the matter is about standards that apply to all institutions or about status.',
        'The State and the board or university.',
      ],
      steps: [
        { who: 'The institution\'s management', what: 'Collect the application, the decision, the reasons given and the rule relied on, with dates.', documents: ['Application for recognition or affiliation', 'The decision or notice', 'The inspection report, if any'] },
        { who: 'The authority that decided', what: 'Ask in writing for the full reasons and the review or appeal route, and make a written representation within any time written on the decision.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which forum deals with it and whether a commission or tribunal is the right place.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Recognition and status procedures are set by detailed rules that differ by State and board. Complex institutional disputes need human review by qualified experts. This guide cannot predict an outcome.',
    },
    regulatory: {
      type: 'result',
      title: 'An order, notice, inspection or penalty issued to an institution',
      summary:
        'First read the order carefully and note any time it gives you to reply. Reasonable regulation of educational institutions is possible, and court decisions have addressed how far regulation can go in minority institutions. Article 30 does not exempt an institution from every regulation. A letter for asking for the order and its legal basis is below.',
      provisions: [
        ART_30,
        ART_30_AID,
        ART_14_15,
        { ref: 'The Act or rule named in the order', kind: 'statutory', why: 'The order should say which law it is made under. That law will say who can issue it, what notice is required, and what appeal or review exists.', limits: 'If the order does not name the law, ask for it in writing. Check the current official text.' },
        ART_226_32,
      ],
      unknowns: [
        'Which authority issued the order, under which law, and when.',
        'What the order requires and any time it gives, as written in the document.',
        'Whether the order applies to all institutions of that kind or only to this one.',
        'Whether an appeal or review route is written into the law.',
      ],
      steps: [
        { who: 'The institution\'s management', what: 'Read the order in full the day it arrives, note the date received, and keep the envelope or message. Ask a lawyer about any time written in it.', documents: ['The order or notice', 'The envelope or covering message showing the date', 'The institution\'s governing documents'] },
        { who: 'The issuing authority', what: 'Send the request in the template below for the legal basis and the review or appeal route. Reply to the order in the way it requires, with legal advice.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which forum deals with it, and whether Article 30 or another provision is relevant.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      letter: {
        title: 'Request for the legal basis of an order and the review route (your own copy; fill in the blanks)',
        paragraphs: [
          'To: [NAME AND DESIGNATION OF THE OFFICER], [OFFICE AND ADDRESS]',
          'Date: [DATE]',
          'Subject: Order dated [DATE OF ORDER], reference [REFERENCE NUMBER], regarding [NAME OF INSTITUTION]',
          'I refer to the order or notice mentioned above, which I received on [DATE RECEIVED].',
          'Please give me in writing the name and date of the law and the specific provision under which the order was made, the facts or report on which it is based, and a copy of any inspection report relied on.',
          'Please also tell me the review, appeal or representation route available, the authority to whom it lies, and any time stated for it in the law or in the order.',
          'I am replying to the order as it requires. This letter is a request for information and does not replace that reply. [YOUR NAME AND ROLE], [YOUR CONTACT DETAILS]',
        ],
      },
      uncertainty:
        'This guide cannot say whether an order is valid or whether Article 30 helps in a given case. Complex institutional disputes need human review by qualified experts.',
    },
    general: {
      type: 'result',
      title: 'Where to start when you are not sure',
      summary:
        'A few general routes help in most education and language matters, and they can help you work out whether Article 29 or Article 30 is the right place to look. You do not need to state any religion, community or language.',
      provisions: [ART_29, ART_30, ART_29_2, ART_226_32],
      unknowns: [
        'What exactly happened, and when.',
        'Whether the institution is State-run, aided or private.',
        'Which written records exist.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write the events in order with dates, in neutral words, for yourself.' },
        { who: 'The institution or the office concerned', what: 'Ask in writing for the decision, the reasons and the rule relied on, and keep the acknowledgement.' },
        { who: 'The District Legal Services Authority', what: 'Ask for a free consultation. Eligibility is decided by that authority. The national legal services helpline is 15100, but numbers can change, so check nalsa.gov.in.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Without knowing the facts, this guide cannot say which provision is involved. A short talk with a legal aid lawyer can often settle that. ' + TEXT_NOTE,
    },
  },
};
