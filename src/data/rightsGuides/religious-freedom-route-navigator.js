// Religious Freedom and Minority Institution Rights Route Navigator (#2964). Article numbers and their plain
// meaning are from the text of the Constitution of India. The guide takes no view on any belief, does not rank
// or judge any religion, and never assumes anyone's beliefs, community or minority status.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'National Commission for Minorities', url: 'https://ncm.nic.in/', checkedOn: '2026-12-10' },
  { label: 'Ministry of Education', url: 'https://www.education.gov.in/', checkedOn: '2026-12-10' },
];

const ART_25 = {
  ref: 'Article 25',
  kind: 'fundamental',
  why: 'Subject to public order, morality and health and the other Fundamental Rights, all persons are equally entitled to freedom of conscience and the right freely to profess, practise and propagate religion. This covers people of any belief and people with none.',
  limits: 'Article 25(2) lets the State regulate economic, financial, political or other secular activity linked to religious practice, and make laws for social welfare and reform. Where the line falls between religious practice and secular activity has been considered in court decisions and depends on the facts.',
};

const ART_26 = {
  ref: 'Article 26',
  kind: 'fundamental',
  why: 'Subject to public order, morality and health, every religious denomination or any section of it has the right to set up and maintain institutions for religious and charitable purposes, to manage its own affairs in matters of religion, to own and acquire property, and to administer such property in accordance with law.',
  limits: 'The right to manage matters of religion is separate from the administration of property, which is to be in accordance with law. Whether something is a matter of religion, and whether a group is a denomination, is decided by courts on the facts.',
};

const ART_27 = {
  ref: 'Article 27',
  kind: 'fundamental',
  why: 'No person can be compelled to pay any taxes whose proceeds are specifically used to promote or maintain any particular religion or religious denomination.',
  limits: 'It concerns taxes whose proceeds are specifically appropriated for that purpose. It does not cover every kind of public spending or fee.',
};

const ART_28 = {
  ref: 'Article 28',
  kind: 'fundamental',
  why: 'No religious instruction can be given in an educational institution wholly maintained out of State funds. Article 28(3) says no person attending an institution recognised by the State or receiving State aid can be required to take part in religious instruction or worship unless they, or their guardian if they are a minor, have given consent.',
  limits: 'Article 28(2) exempts some institutions administered by the State but set up under an endowment or trust that requires religious instruction. What counts as instruction, and the status of each institution, depends on the facts and on State rules.',
};

const ART_29_30 = {
  ref: 'Articles 29 and 30',
  kind: 'fundamental',
  why: 'Article 29(1): any section of citizens having a distinct language, script or culture has the right to conserve it. Article 29(2): no citizen can be denied admission to an institution maintained by the State or receiving State aid only on grounds of religion, race, caste or language. Article 30(1): all minorities, whether based on religion or language, have the right to establish and administer educational institutions of their choice.',
  limits: 'Article 30 does not exempt an institution from every regulation. Court decisions have allowed reasonable regulation, for example to maintain educational standards. Who counts as a minority, and for which area, is decided by law and courts. Do not assume anyone\'s status.',
};

const ART_30_AID = {
  ref: 'Article 30(2)',
  kind: 'fundamental',
  why: 'In granting aid to educational institutions, the State cannot discriminate against an institution only because it is under the management of a minority, whether based on religion or language.',
  limits: 'Aid conditions that apply to all institutions, such as standards, can still apply. It applies to minority institutions, and whether an institution is one can be a disputed question.',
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

const ESCALATION = [
  'Ask the office for a written reply and note the date you asked.',
  'Use the public grievance route for that department (for example CPGRAMS for central departments, or the State portal).',
  'Take advice from a lawyer or your District Legal Services Authority about which tribunal, commission or court is the right place.',
  'A High Court (Article 226) or the Supreme Court (Article 32) may be approached to enforce Fundamental Rights; a lawyer can tell you whether and how in your case.',
];

const NEUTRAL_EVIDENCE = [
  'Keep originals safe and share copies. Keep the written order, notice, reply and any acknowledgement.',
  'Describe events neutrally and factually. Leave out opinions about anyone\'s beliefs, community or motives.',
  'You do not need to say what you believe or which community you belong to in order to ask for a copy of an order or the rule behind it.',
  'Do not post accusations about named people or institutions while you take advice.',
];

export default {
  slug: 'religious-freedom-route-navigator',
  issue: 2964,
  title: 'Religious Freedom and Minority Institution Rights Route Navigator',
  summary:
    'A neutral guide to Articles 25 to 30. Choose the kind of question you have. It shows which provisions may be relevant, what limits they have, what is still unknown, and who to approach. It does not rank, validate or judge any belief, and it does not assume anyone\'s beliefs, community or minority status.',
  jurisdiction:
    'India (Constitution of India and central law). State laws, State education rules and local administration can add to or change what applies, and the right office depends on the State and on whether an institution is public, aided or private.',
  urgentNote:
    'If anyone is in immediate danger, call 112 (the national emergency number) or move to a safe place first. This guide can wait.',
  reviewNote:
    'The articles below were written from the published text of the Constitution, but a qualified legal reviewer has NOT yet checked this guide, and its legal distinctions and exceptions need expert review before anyone relies on it. A language and neutrality review has also not been done by people with different perspectives.',
  sources: SOURCES,
  start: 'topic',
  nodes: {
    topic: {
      type: 'question',
      prompt: 'Which of these is closest to the question you have?',
      help: 'Pick the nearest one. You can go back and try another. You are never asked to say what you believe or who you are, and nothing you choose is stored or sent.',
      options: [
        { id: 'individual', label: 'A person was stopped, pressured or treated differently about their own conscience, belief or practice', next: 'ind-who' },
        { id: 'community', label: 'A community or group wants to manage its own religious affairs, its institutions or its property', next: 'comm-what' },
        { id: 'instruction', label: 'It is about religious instruction, prayer or worship in a school or college', next: 'inst-type' },
        { id: 'education', label: 'An educational institution is described as run by a minority, or an order about such an institution is in question', next: 'min-issue' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },
    'ind-who': {
      type: 'question',
      prompt: 'Who acted?',
      options: [
        { id: 'state', label: 'A government office, public authority or State-run institution', next: 'individual-state' },
        { id: 'private', label: 'A private person, group, employer or other private body', next: 'individual-private' },
        { id: 'unsure', label: 'I am not sure', next: 'individual-private' },
      ],
    },
    'comm-what': {
      type: 'question',
      prompt: 'What is the matter about?',
      options: [
        { id: 'religious', label: 'Rites, rituals, practices or who may perform them', next: 'denomination-religious' },
        { id: 'property', label: 'Property, funds, committees, regulation or other administration', next: 'denomination-secular' },
        { id: 'unsure', label: 'I am not sure', next: 'denomination-secular' },
      ],
    },
    'inst-type': {
      type: 'question',
      prompt: 'How is the institution funded or recognised?',
      options: [
        { id: 'state', label: 'It is wholly maintained out of State funds', next: 'instruction-state-funded' },
        { id: 'aided', label: 'It receives State aid or is recognised by the State', next: 'instruction-aided' },
        { id: 'unsure', label: 'It is private, or I am not sure', next: 'instruction-other' },
      ],
    },
    'min-issue': {
      type: 'question',
      prompt: 'What kind of matter is it?',
      options: [
        { id: 'regulation', label: 'An order, rule, aid decision, affiliation or recognition matter', next: 'minority-regulation' },
        { id: 'admission', label: 'Admission, appointment or the running of the institution', next: 'minority-administration' },
        { id: 'unsure', label: 'I am not sure', next: 'minority-regulation' },
      ],
    },
    'individual-state': {
      type: 'result',
      title: 'Freedom of conscience and practice where a public authority acted',
      summary:
        'Articles 25, 14 and 15 are usually the first place to look when a public authority interferes with a person\'s freedom of conscience or practice, or treats people differently. Whether they apply, and whether any restriction is allowed, depends on the facts and the law used.',
      provisions: [ART_25, ART_14_15, { ref: 'Article 21', kind: 'fundamental', why: 'No person may be deprived of life or personal liberty except by procedure established by law. Court decisions have linked it to dignity and personal choice.', limits: 'Its meaning in a given case is decided by courts based on the facts.' }],
      unknowns: [
        'What action was taken and under which law, rule or order.',
        'Whether a written order or notice exists.',
        'Whether the restriction applies to everyone in the same position, or only to some.',
        'Whether the matter is about public order, morality, health, or a secular activity linked to practice.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write down, neutrally and in order, what happened, with dates, the office and any reason given.', documents: ['Any written order, notice or reply', 'Application or reference numbers'] },
        { who: 'The office concerned', what: 'Ask politely for the rule or order behind the action, in writing, and for an acknowledgement.', documents: ['A copy of your request with the date'] },
        { who: 'The department grievance officer', what: 'If there is no answer or the answer is unclear, send a written grievance with the earlier papers attached.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which provisions apply and which forum is correct.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Where a protected religious practice ends and a permitted restriction begins is decided by courts case by case. This guide cannot judge it, and it takes no view on any belief.',
    },
    'individual-private': {
      type: 'result',
      title: 'When a private person or body is involved, or it is unclear who acted',
      summary:
        'Fundamental Rights are mainly claimed against the State, though some provisions reach private conduct and other laws may apply. The right route depends on who did what, and whether any offence or workplace or contract rule is involved.',
      provisions: [
        { ref: 'Article 25', kind: 'fundamental', why: 'Freedom of conscience and the right to profess, practise and propagate religion for all persons.', limits: 'It is subject to public order, morality, health and other Fundamental Rights. Whether it can be claimed directly against a private party is decided case by case.' },
        { ref: 'Article 15(2)', kind: 'fundamental', why: 'No person can be denied access to shops, public restaurants, hotels, places of public entertainment, or wells, tanks and roads used by the public, only on grounds of religion, race, caste, sex or place of birth.', limits: 'It covers the listed public places. Other private dealings fall under other laws.' },
        { ref: 'Criminal law and other Acts', kind: 'statutory', why: 'Acts of Parliament and State laws may cover threats, harm, workplace conduct or discrimination, whatever anyone\'s beliefs.', limits: 'Which law applies depends on the facts. Check the current official text, because criminal law was recently reformed, and ask a lawyer.' },
      ],
      unknowns: [
        'Who acted and in what role.',
        'Whether a threat, injury or loss of work or service was involved.',
        'Whether there is a witness or a record.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Note what happened, when, where and who saw it, in neutral words.', documents: ['Any message, receipt or notice connected to it'] },
        { who: 'The local police station or the District Legal Services Authority', what: 'Ask how to make a complaint if the conduct may be an offence, and ask for a receipt for any complaint you give.' },
        { who: 'A lawyer or legal aid counsel', what: 'Ask which law and which forum fit your facts.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Whether a Fundamental Right can be claimed against a private party, and which Act applies, are questions decided case by case. This guide only shows where to look.',
    },
    'denomination-religious': {
      type: 'result',
      title: 'A community managing its own religious affairs',
      summary:
        'Article 26 gives religious denominations, and sections of them, the right to manage their own affairs in matters of religion, subject to public order, morality and health. Article 25(2) lets the State regulate secular activity linked to religion. Courts decide what is a matter of religion, case by case.',
      provisions: [ART_26, ART_25],
      unknowns: [
        'Whether the group is a religious denomination or a section of one, in the way the law uses the term.',
        'Whether the matter is a religious practice or a secular activity connected to it.',
        'Which authority, order or law is involved, if any.',
        'Whether others within the same community see the matter differently, and whether any internal process exists.',
      ],
      steps: [
        { who: 'The people raising the matter', what: 'Describe the practice or decision in neutral words, and note who made the decision and under what rule or custom, with dates.', documents: ['Any written rules, trust deed or custom documents', 'Any order or notice from an authority'] },
        { who: 'The authority or body named in any order', what: 'Ask in writing for the order and the legal basis, and keep the acknowledgement.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether the matter is likely to be treated as a matter of religion or as a secular matter, and which forum applies.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Courts have developed tests for what counts as a matter of religion. They are detailed and can be applied differently. This guide does not judge any belief or practice.',
    },
    'denomination-secular': {
      type: 'result',
      title: 'Property, funds, committees and regulation linked to a religious body',
      summary:
        'Article 26 covers owning and administering property, but "in accordance with law". The State may regulate secular matters such as finances and administration, and State laws on charitable and religious trusts and endowments differ widely. The right office depends on the State.',
      provisions: [
        ART_26,
        { ref: 'Article 25(2)(a)', kind: 'fundamental', why: 'The State may make laws regulating or restricting economic, financial, political or other secular activity that may be associated with religious practice.', limits: 'It does not allow a law to take over matters that are truly religious. Where the line falls has been dealt with in court decisions.' },
        ART_27,
        { ref: 'State laws on trusts, endowments and charities', kind: 'statutory', why: 'Many States have laws and offices that register and supervise trusts, endowments and charities, including those linked to places of worship.', limits: 'These differ by State. Check the current Act of your State and the office it names.' },
      ],
      unknowns: [
        'The State, and the Act or office that supervises the body.',
        'Whether the body is registered as a trust, society or company, and under which law.',
        'What decision or order is in question, and who made it.',
        'Whether a remedy such as an appeal or review is written into the order or the Act.',
      ],
      steps: [
        { who: 'The people raising the matter', what: 'Collect the registration papers, the governing rules, and any notice or order, with dates.', documents: ['Registration certificate or trust deed', 'Governing rules', 'The order, notice or audit communication in question'] },
        { who: 'The registering or supervising office', what: 'Ask in writing which Act it acts under and what appeal or review route exists. Keep the acknowledgement.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which tribunal, authority or court deals with this kind of dispute in your State.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'State laws on trusts and endowments differ widely and change. This guide cannot say what applies in your State or whether any order is valid.',
    },
    'instruction-state-funded': {
      type: 'result',
      title: 'Religious instruction in an institution wholly maintained out of State funds',
      summary:
        'Article 28(1) says no religious instruction can be provided in an educational institution wholly maintained out of State funds. Teaching about religions or cultures as a subject of study is a different thing from religious instruction, and where the line falls depends on the facts.',
      provisions: [ART_28, ART_25],
      unknowns: [
        'Whether the institution is wholly maintained out of State funds.',
        'What exactly happens: instruction, a prayer, a ceremony, or teaching about religions as a subject.',
        'Whether the institution is covered by the exception in Article 28(2).',
        'Whether a written State rule or circular covers it.',
      ],
      steps: [
        { who: 'The parent, student or staff member', what: 'Note, neutrally, what the activity is, when and how often, and whether attendance is voluntary.', documents: ['Any circular, timetable or notice about the activity'] },
        { who: 'The head of the institution', what: 'Ask in writing for the rule or circular behind the activity, and keep a copy.' },
        { who: 'The education department, through the block or district education officer', what: 'If unclear, write to them with the institution\'s reply attached.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether Article 28 applies to this institution and activity.' },
      ],
      evidence: NEUTRAL_EVIDENCE.concat(['Keep any child out of arguments with the institution and share only what is needed.']),
      escalation: ESCALATION,
      uncertainty:
        'Whether an institution is "wholly maintained" by the State, and whether an activity is "religious instruction", can depend on the facts and State rules. This guide does not decide either.',
    },
    'instruction-aided': {
      type: 'result',
      title: 'Participation in instruction or worship at an aided or recognised institution',
      summary:
        'Article 28(3) says a person attending an educational institution recognised by the State or receiving State aid cannot be required to take part in religious instruction or worship unless they, or their guardian for a minor, have given consent. Different rules apply to other kinds of institution.',
      provisions: [ART_28, ART_25, ART_29_30],
      unknowns: [
        'Whether the institution is recognised or receives aid.',
        'Whether taking part is optional in practice and whether consent was asked for.',
        'Whether the institution says it is run by a minority, and what that claim is based on. Do not assume it.',
        'Whether the matter is about a pupil, a staff member or a parent.',
      ],
      steps: [
        { who: 'The parent, guardian or student', what: 'Note, neutrally, what is required, who asked, and whether any option not to take part was offered.', documents: ['Admission rules or prospectus', 'Any notice about the activity'] },
        { who: 'The head or management of the institution', what: 'Ask in writing whether participation is voluntary, and for the rule behind the requirement.' },
        { who: 'The education department', what: 'If the institution does not reply, write to the education officer with copies.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask how Article 28(3) applies to this institution, including whether it is aided or recognised.' },
      ],
      evidence: NEUTRAL_EVIDENCE.concat(['Keep any child out of arguments with the institution and share only what is needed.']),
      escalation: ESCALATION,
      uncertainty:
        'The rules for aided and recognised institutions depend on how the institution is classified and on State rules. This guide does not assume the status of any institution.',
    },
    'instruction-other': {
      type: 'result',
      title: 'Private institutions, or when the institution type is not known',
      summary:
        'Article 28 refers to institutions maintained by the State, recognised by it, or receiving State aid. The position for a private institution that is neither recognised nor aided is different, and may depend on its rules, contract and other laws. First find out the status of the institution.',
      provisions: [
        ART_28,
        { ref: 'Articles 25 and 29(2)', kind: 'fundamental', why: 'Article 25 protects freedom of conscience and practice. Article 29(2) bars denial of admission to a State-maintained or State-aided institution only on grounds of religion, race, caste or language.', limits: 'Their application to a private institution that is neither State-maintained nor aided is limited and depends on the facts.' },
        { ref: 'Institution rules, contract and other laws', kind: 'statutory', why: 'A private institution\'s admission terms, handbook and applicable education or consumer laws may set out what is required.', limits: 'Which law applies depends on the kind of institution and the State.' },
      ],
      unknowns: [
        'Whether the institution is recognised by the State or receives aid.',
        'What the institution\'s written rules say.',
        'What exactly is required of a pupil, staff member or parent.',
      ],
      steps: [
        { who: 'The parent or guardian', what: 'Ask the institution in writing for its written rules on this, and ask whether it is recognised or aided.', documents: ['The prospectus, admission form or handbook'] },
        { who: 'The education department', what: 'Ask the district education office whether the institution is recognised, and keep the reply.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask how Article 28 and other rules apply once the status is known.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Without knowing how the institution is funded and recognised, this guide cannot say what applies. Find that out first.',
    },
    'minority-regulation': {
      type: 'result',
      title: 'An order, rule, aid, recognition or affiliation matter involving an institution described as minority-run',
      summary:
        'Article 30(1) protects the right of minorities, whether based on religion or language, to establish and administer educational institutions of their choice, and Article 30(2) bars discrimination in State aid on that ground. Article 30 does not exempt an institution from every regulation. This guide does not assume that any institution or person belongs to a minority.',
      provisions: [
        ART_29_30,
        ART_30_AID,
        { ref: 'Right of Children to Free and Compulsory Education Act, 2009', kind: 'statutory', why: 'An Act on elementary education whose application to different kinds of institutions has been considered in court decisions.', limits: 'Whether and how it applies to a particular institution that claims Article 30 protection is a question for a lawyer. Check the current text.' },
        { ref: 'Regulation by education departments, boards and universities', kind: 'policy', why: 'Boards, universities and State departments set rules on recognition, affiliation, standards and aid, which may apply to many kinds of institutions.', limits: 'These rules change. Ask for the current rule in writing and check whether it applies to the institution.' },
      ],
      unknowns: [
        'Whether the institution has a minority status certificate or recognition and from which authority, if any.',
        'Which board, university or department made the order, and under which rule or Act.',
        'Whether the order is aimed at standards that apply to all institutions, or at the institution as a minority one.',
        'The State, and whether the State has its own rules or authority for minority institutions.',
      ],
      steps: [
        { who: 'The management or the person affected', what: 'Collect the order or notice, the institution\'s registration and governing papers, and any recognition or status papers, with dates.', documents: ['The order or notice', 'Registration and governing documents', 'Any status or recognition certificate', 'Correspondence with the board, university or department'] },
        { who: 'The authority that made the order', what: 'Ask in writing for the legal basis, the complete rule relied on, and the review or appeal route. Keep the acknowledgement.' },
        { who: 'The State education department or the body named in the order', what: 'Make a written representation within the time written on the order, if any, and keep the acknowledgement.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which forum deals with it, such as a tribunal, a statutory commission or the High Court, and what the time written on the order means.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION.concat(['Ask a lawyer whether a commission set up for minority educational institutions, or the National Commission for Minorities, can take up the matter, and check what each can currently do.']),
      uncertainty:
        'Disputes about minority institutions turn on detailed legal tests, including how status is worked out and which regulations can apply, and they can differ by State. Complex disputes need review by qualified experts. This guide does not predict outcomes.',
    },
    'minority-administration': {
      type: 'result',
      title: 'Admission, appointments or administration of an institution described as minority-run',
      summary:
        'The right to "administer" in Article 30(1) has been considered in many court decisions. Reasonable regulation, for example to maintain educational standards, has been allowed, while courts have also protected core decisions of management. Admission rules for a State-maintained or aided institution are also affected by Article 29(2).',
      provisions: [ART_29_30, ART_30_AID, ART_14_15],
      unknowns: [
        'Whether the institution is State-maintained, aided or unaided.',
        'Whether the institution claims minority status, on what basis and from which authority.',
        'What exactly is disputed: an admission, an appointment, a rule or a management decision.',
        'The State and any State rules or statutes that apply to the institution.',
      ],
      steps: [
        { who: 'The person affected or the institution\'s management', what: 'Write down, neutrally, what was decided, by whom, on what date, and on what stated ground.', documents: ['The admission rules or prospectus', 'The decision or letter', 'Any selection or merit list issued to you'] },
        { who: 'The institution', what: 'Ask for the written reasons and the rule relied on, and keep a copy.' },
        { who: 'The education department or the affiliating body', what: 'Make a written complaint or representation with the institution\'s reply attached, and keep the acknowledgement.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which forum deals with it and how Articles 29 and 30 interact with the rules in your State.' },
      ],
      evidence: NEUTRAL_EVIDENCE.concat(['Keep any child out of arguments with the institution and share only what is needed.']),
      escalation: ESCALATION,
      uncertainty:
        'Court decisions on admission and administration in such institutions are detailed and have developed over time. This guide cannot say what applies to your case, and it does not assume anyone\'s status.',
    },
    general: {
      type: 'result',
      title: 'Where to start when you are not sure',
      summary:
        'A few general routes help in most situations involving belief, practice or educational institutions, and they can help you work out which Article is involved. You do not need to say what you believe or which community you belong to.',
      provisions: [
        { ref: 'Articles 25 to 28', kind: 'fundamental', why: 'Freedom of conscience and religion for all persons, the right of denominations to manage religious affairs, no compulsory taxes for any particular religion, and freedom as to religious instruction in educational institutions.', limits: 'Each is subject to the limits written in the Article, such as public order, morality and health.' },
        { ref: 'Articles 29 and 30', kind: 'fundamental', why: 'Conservation of a distinct language, script or culture, protection against denial of admission only on stated grounds, and the right of minorities to establish and administer educational institutions.', limits: 'Article 30 does not exempt an institution from every regulation, and who counts as a minority is decided by law and courts.' },
        ART_226_32,
      ],
      unknowns: [
        'What exactly happened, and when.',
        'Whether a public authority, a private body or an educational institution is involved.',
        'Which written records exist.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write the events in order with dates, in neutral words, for yourself.' },
        { who: 'The District Legal Services Authority', what: 'Ask for a free consultation. Eligibility is decided by that authority. The national legal services helpline is 15100, but numbers can change, so check nalsa.gov.in.' },
        { who: 'The department concerned', what: 'Make a written representation and keep the acknowledgement.' },
      ],
      evidence: NEUTRAL_EVIDENCE,
      escalation: ESCALATION,
      uncertainty:
        'Without knowing the facts, this guide cannot say which Article is involved. A short talk with a legal aid lawyer can often settle that.',
    },
  },
};
