// Constitutional Rights Claim Navigator (#2957). Article numbers and their plain meaning are from the
// text of the Constitution of India. Nothing here says a right was violated; it points to where to look.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'National Legal Services Authority: free legal aid and DLSA details', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
  { label: 'National Human Rights Commission', url: 'https://nhrc.nic.in/', checkedOn: '2026-12-10' },
];

const ESCALATION_COMMON = [
  'Ask the office for a written reply and note the date you asked.',
  'Use the public grievance route for that department (for example CPGRAMS for central departments, or the State portal).',
  'Take advice from a lawyer or your District Legal Services Authority about which court or commission is the right place.',
  'A High Court (Article 226) or the Supreme Court (Article 32) may be approached for enforcing Fundamental Rights; a lawyer can tell you whether and how in your case.',
];

export default {
  slug: 'rights-claim-navigator',
  issue: 2957,
  title: 'Constitutional Rights Claim Navigator',
  summary:
    'Choose what kind of problem you faced and who was involved. The guide shows which parts of the Constitution may be relevant, what is still unknown, and practical next steps. It does not decide whether any right was violated.',
  jurisdiction: 'India (Constitution of India and central law). State laws and local rules can add to or change what applies.',
  urgentNote: 'If anyone is in immediate danger, call 112 (the national emergency number) or go to the nearest safe place first. This guide can wait.',
  reviewNote: 'The constitutional articles below were written from the published text, but a qualified legal reviewer has not yet checked this guide. It needs that review before anyone relies on it.',
  sources: SOURCES,
  start: 'topic',
  nodes: {
    topic: {
      type: 'question',
      prompt: 'Which of these is closest to what happened?',
      help: 'Pick the nearest one. You can go back and try another.',
      options: [
        { id: 'equality', label: 'I was treated unfairly, or kept out of something, because of who I am (for example caste, religion, sex or place of birth)', next: 'who' },
        { id: 'freedom', label: 'I was stopped from speaking, gathering, forming a group, moving, living somewhere or doing my work', next: 'freedoms' },
        { id: 'arrest', label: 'Someone I know was arrested or held by the police', next: 'arrest' },
        { id: 'forced', label: 'Someone is being made to work without pay or freedom to leave, or a child is working', next: 'exploitation' },
        { id: 'religion', label: 'It is about practising a religion, running a religious institution, or a minority institution', next: 'religion' },
        { id: 'school', label: 'A child is being kept out of school', next: 'education' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },
    who: {
      type: 'question',
      prompt: 'Who treated you this way?',
      options: [
        { id: 'state', label: 'A government office, public authority or government job process', next: 'equality-state' },
        { id: 'private', label: 'A private person, shop, employer or other private body', next: 'equality-private' },
        { id: 'unsure', label: 'I am not sure', next: 'equality-private' },
      ],
    },
    'equality-state': {
      type: 'result',
      title: 'Equality provisions that may be relevant to a government action',
      summary: 'When a public authority is involved, the equality articles are usually the first place to look. Whether they apply depends on the facts, the reason given, and any law that allows different treatment.',
      provisions: [
        { ref: 'Article 14', kind: 'fundamental', why: 'Equality before the law and equal protection of the laws, which applies to State action.', limits: 'The law allows reasonable classification, so different treatment is not always unlawful.' },
        { ref: 'Article 15(1)', kind: 'fundamental', why: 'The State may not discriminate only on grounds of religion, race, caste, sex or place of birth.', limits: 'Articles 15(3), 15(4) and 15(5) allow special provisions, for example for women, children and some disadvantaged groups.' },
        { ref: 'Article 16', kind: 'fundamental', why: 'Equality of opportunity in matters of public employment or appointment.', limits: 'Reservation and other provisions in Article 16 apply, and rules differ by recruitment.' },
        { ref: 'Article 17', kind: 'fundamental', why: 'Untouchability is abolished and its practice in any form is forbidden.', limits: 'Specific offences and remedies are in Acts of Parliament, which a lawyer can identify.' },
      ],
      unknowns: ['The exact reason or rule given by the authority.', 'Whether a written order or notice exists.', 'Whether others in the same position were treated differently.', 'Whether a law or rule allows the different treatment.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Write down, in order, what happened, with dates, the office, and any reason that was given.', documents: ['Any written order, notice or reply', 'Application or reference numbers'] },
        { who: 'The office concerned', what: 'Ask politely for the rule or order behind the decision, in writing, and for an acknowledgement.', documents: ['A copy of your request with the date'] },
        { who: 'The department grievance officer', what: 'If there is no answer or the answer is unclear, send a written grievance to the department.', documents: ['Copies of earlier correspondence'] },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether Article 14, 15 or 16 apply and which forum is correct.' },
      ],
      evidence: ['Keep originals safe and share copies.', 'Write notes soon after events and mark them with the date you wrote them.', 'Record only what you saw or were told, and avoid guessing at motives.', 'Do not confront or threaten anyone. Do not alter any document.'],
      escalation: ESCALATION_COMMON,
      uncertainty: 'This guide cannot tell whether the treatment was lawful. That depends on facts, the exact rule used, and court decisions that change over time. Treat it as a map of questions to ask.',
    },
    'equality-private': {
      type: 'result',
      title: 'When a private person or body is involved',
      summary: 'Most Fundamental Rights are claimed against the State, but a few reach private conduct. Statutes may also apply, and the right route depends on who did what.',
      provisions: [
        { ref: 'Article 15(2)', kind: 'fundamental', why: 'No person may be denied access to shops, public restaurants, hotels, places of public entertainment, or wells, tanks and roads used by the public, only on grounds of religion, race, caste, sex or place of birth.', limits: 'It covers listed public places. Other private dealings may fall under different laws.' },
        { ref: 'Article 17', kind: 'fundamental', why: 'The abolition of untouchability is not limited to the State.', limits: 'The offences and remedies are in separate Acts.' },
        { ref: 'Statutes on discrimination and atrocities', kind: 'statutory', why: 'Specific Acts of Parliament and State laws may cover the situation, such as laws on civil rights, atrocities, workplace conduct or disability.', limits: 'Which Act applies depends on the facts and the people involved. A lawyer can identify it.' },
      ],
      unknowns: ['Whether the place or service is open to the public.', 'Which Act, if any, covers this conduct.', 'Whether there is a witness or a record.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Note what happened, when, where and who saw it.', documents: ['Any receipt, message or notice connected to it'] },
        { who: 'The local police station or the District Legal Services Authority', what: 'Ask how to make a complaint if the conduct may be an offence, and ask for a receipt for any complaint you give.' },
        { who: 'A lawyer or legal aid counsel', what: 'Ask which Act and which forum fit your facts.' },
      ],
      evidence: ['Keep messages, receipts and photos you already have or took safely.', 'Ask witnesses if they are willing to be named, and do not pressure them.', 'Do not post accusations about named people online while you seek advice.'],
      escalation: ESCALATION_COMMON,
      uncertainty: 'Whether a Fundamental Right can be claimed against a private party is a question courts decide case by case. This guide only shows where to look.',
    },
    freedoms: {
      type: 'result',
      title: 'Freedom provisions that may be relevant',
      summary: 'Article 19 lists several freedoms, and Article 21 protects life and personal liberty. All of them can be limited by law in the ways the Constitution allows.',
      provisions: [
        { ref: 'Article 19(1)(a) to (g)', kind: 'fundamental', why: 'Freedom of speech and expression, to assemble peaceably without arms, to form associations or unions, to move freely, to reside and settle in any part of India, and to practise any profession or carry on any occupation, trade or business.', limits: 'Articles 19(2) to 19(6) allow reasonable restrictions by law on stated grounds, for example public order, decency or morality, and the security of the State.' },
        { ref: 'Article 21', kind: 'fundamental', why: 'No person may be deprived of life or personal liberty except by procedure established by law. Courts have read several protections into it.', limits: 'What it covers in a particular case is decided by courts, based on the facts.' },
      ],
      unknowns: ['What law or order, if any, was used to stop you.', 'Whether the restriction was written down.', 'Whether the restriction applies to you or to everyone at that place and time.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Note what you were stopped from doing, by whom, under what order or reason, and when.', documents: ['Any written order, permission or refusal'] },
        { who: 'The authority that stopped you', what: 'Ask in writing for the order or rule relied on.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether the restriction is likely to be one the Constitution allows, and where to challenge it.' },
      ],
      evidence: ['Keep the written permission or refusal.', 'Do not break a lawful order while challenging it. Ask a lawyer how to object safely.'],
      escalation: ESCALATION_COMMON,
      uncertainty: 'Courts weigh a freedom against the reasonable restrictions the Constitution allows. Outcomes are hard to predict and this guide does not try to.',
    },
    arrest: {
      type: 'result',
      title: 'Protections that may be relevant after an arrest',
      summary: 'The Constitution gives some protections to a person who is arrested. Criminal procedure law adds details and is updated from time to time, so check the current text and take legal help quickly.',
      provisions: [
        { ref: 'Article 22(1) and 22(2)', kind: 'fundamental', why: 'A person arrested must be told the grounds of arrest as soon as possible, has the right to consult and be defended by a lawyer of their choice, and must be produced before a magistrate within 24 hours, not counting the journey.', limits: 'Article 22(3) lists exceptions, including preventive detention, which has its own safeguards.' },
        { ref: 'Article 21', kind: 'fundamental', why: 'Personal liberty can be taken away only by procedure established by law.', limits: 'Its detailed meaning has developed through court decisions.' },
        { ref: 'Article 39A', kind: 'directive', why: 'The State is to provide free legal aid so that justice is not denied because of economic or other disabilities.', limits: 'A Directive Principle guides the State. Free legal aid itself comes from the Legal Services Authorities Act, 1987.' },
      ],
      unknowns: ['Whether this is an arrest, questioning or preventive detention, which have different rules.', 'Which police station and which law are involved.', 'Whether the person has been produced before a magistrate.'],
      steps: [
        { who: 'A family member', what: 'Note the police station, the time you learned of it, and the name or number of any officer you spoke to.', documents: ['Any paper the police gave'] },
        { who: 'The District Legal Services Authority', what: 'Ask for a legal aid lawyer if the family cannot arrange one. The NALSA site lists how to reach them.' },
        { who: 'A lawyer', what: 'Ask about the arrest papers, medical check, and the next court date.' },
      ],
      evidence: ['Write down times and names as you learn them.', 'Do not obstruct the police, give false information or try to remove anyone from custody.'],
      escalation: [
        'Ask the lawyer to raise any problem with the magistrate.',
        'Complain in writing to a senior police officer and ask for a receipt.',
        'The State or National Human Rights Commission can receive complaints about custody conditions.',
      ],
      uncertainty: 'Criminal procedure law was reformed recently and court decisions keep adding detail. Do not rely on this guide for the rules on arrest. Use it to decide whom to call.',
    },
    exploitation: {
      type: 'result',
      title: 'Protection against exploitation that may be relevant',
      summary: 'The Constitution forbids forced labour and trafficking, and keeps young children out of hazardous work. Specific Acts set out how officials respond.',
      provisions: [
        { ref: 'Article 23', kind: 'fundamental', why: 'Traffic in human beings, begar and other similar forms of forced labour are forbidden, and breaking this is punishable by law.', limits: 'The State may require public service for public purposes. The exact offences and process are in Acts such as the Bonded Labour System (Abolition) Act, 1976.' },
        { ref: 'Article 24', kind: 'fundamental', why: 'No child below 14 years may be employed in a factory, mine or other hazardous employment.', limits: 'Other child labour rules are in separate Acts, and a lawyer or labour officer can say which applies.' },
      ],
      unknowns: ['The age of the person.', 'Whether the person is free to leave.', 'Which district and which local officers are responsible.'],
      steps: [
        { who: 'The district labour or revenue office, or the child helpline', what: 'Report the situation. A person can ask how to do this without being named.' },
        { who: 'The District Legal Services Authority', what: 'Ask about legal aid and about support for people released from forced work.' },
      ],
      evidence: ['Do not confront the employer or the person at risk, because it may put them in danger.', 'Note dates, places and names you already know. Do not try to collect more by taking risks.'],
      escalation: ['Ask the local authority for a written acknowledgement of the report.', 'Contact the State or National Human Rights Commission or a trusted civil-society group.'],
      uncertainty: 'Whether a situation is forced labour or child labour in law depends on detailed facts. This guide points to authorities and does not decide it.',
    },
    religion: {
      type: 'result',
      title: 'Religious and minority-institution provisions that may be relevant',
      summary: 'Articles 25 to 30 deal with freedom of religion and the rights of minorities in education. The guide takes no view on any belief.',
      provisions: [
        { ref: 'Article 25', kind: 'fundamental', why: 'All persons are equally entitled to freedom of conscience and the right to profess, practise and propagate religion.', limits: 'It is subject to public order, morality, health and the other Fundamental Rights, and the State may regulate secular activity linked to religion.' },
        { ref: 'Article 26', kind: 'fundamental', why: 'Religious denominations have the right to manage their own affairs in matters of religion, and to own and administer property.', limits: 'It is subject to public order, morality and health.' },
        { ref: 'Article 28', kind: 'fundamental', why: 'It limits religious instruction in institutions wholly maintained out of State funds.', limits: 'Different rules apply to institutions that are only aided or that are under certain endowments.' },
        { ref: 'Articles 29 and 30', kind: 'fundamental', why: 'Groups with a distinct language, script or culture may conserve it, and minorities may set up and run educational institutions of their choice.', limits: 'Article 30 does not exempt an institution from every regulation, and who counts as a minority is decided by law and courts.' },
      ],
      unknowns: ['Whether the institution is public, aided or private.', 'What order or action is being questioned.', 'Which State and which education or administrative authority is involved.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Note the institution, the order or notice, and the dates.', documents: ['The order or notice in question'] },
        { who: 'The education department or the authority named in the order', what: 'Make a written representation and keep the acknowledgement.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which forum, such as a tribunal, commission or High Court, deals with it.' },
      ],
      evidence: ['Keep official notices and correspondence.', 'Keep descriptions neutral and factual. Avoid commenting on anyone\'s beliefs.'],
      escalation: ESCALATION_COMMON,
      uncertainty: 'Disputes about religious practice and minority institutions turn on detailed legal tests. This guide does not assume anyone\'s status or beliefs.',
    },
    education: {
      type: 'result',
      title: 'Education provisions that may be relevant',
      summary: 'Article 21A and the Right of Children to Free and Compulsory Education Act, 2009 cover elementary education. Details such as admission process and age rules are set by the State.',
      provisions: [
        { ref: 'Article 21A', kind: 'fundamental', why: 'The State must provide free and compulsory education to children from six to fourteen years, in the way the State decides by law.', limits: 'It covers that age group. Other ages are covered by other provisions and schemes.' },
        { ref: 'Right of Children to Free and Compulsory Education Act, 2009', kind: 'statutory', why: 'The Act sets out entitlements and duties of schools and governments.', limits: 'State rules set admission procedures. Some provisions, such as seats for disadvantaged groups, have their own process.' },
      ],
      unknowns: ['The child\'s age.', 'Which school and which State.', 'What reason the school gave, and whether it is written down.'],
      steps: [
        { who: 'The parent or guardian', what: 'Ask the school for the reason in writing and keep a copy of the application.', documents: ['Admission application with date', 'Any reply from the school'] },
        { who: 'The block or district education officer', what: 'Make a written complaint with the school\'s reply attached.' },
        { who: 'The State Commission for Protection of Child Rights', what: 'Ask whether it can take up the matter.' },
      ],
      evidence: ['Keep copies of applications and replies.', 'Keep the child out of any argument with the school and share only what is needed.'],
      escalation: ESCALATION_COMMON,
      uncertainty: 'Age rules and admission steps differ by State and change. Check the current State rules before acting.',
    },
    general: {
      type: 'result',
      title: 'Where to start when you are not sure',
      summary: 'A few general routes help in most situations, and they can help you work out which right is involved.',
      provisions: [
        { ref: 'Article 32', kind: 'fundamental', why: 'The right to approach the Supreme Court to enforce Fundamental Rights is itself a Fundamental Right.', limits: 'It is for enforcing Fundamental Rights. A lawyer can tell you whether your matter fits and whether another forum should be tried first.' },
        { ref: 'Article 226', kind: 'constitutional', why: 'High Courts can issue writs to enforce Fundamental Rights and for other purposes.', limits: 'The power is wide but courts often expect other remedies to be tried first.' },
        { ref: 'Article 39A', kind: 'directive', why: 'The State is to provide free legal aid. This is the Directive Principle behind legal services authorities.', limits: 'The right to legal aid is given by the Legal Services Authorities Act, 1987.' },
      ],
      unknowns: ['What exactly happened, and when.', 'Who was involved.', 'Which written records exist.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Write the events in order with dates, in your own words, for yourself.' },
        { who: 'The District Legal Services Authority', what: 'Ask for a free consultation. Eligibility is decided by that authority.' },
        { who: 'The department concerned', what: 'Make a written representation and keep the acknowledgement.' },
      ],
      evidence: ['Keep documents safe and share copies.', 'Do not post details publicly while you take advice.'],
      escalation: ESCALATION_COMMON,
      uncertainty: 'Without knowing the facts, this guide cannot say which right is involved. A short talk with a legal aid lawyer can often settle that.',
    },
  },
};
