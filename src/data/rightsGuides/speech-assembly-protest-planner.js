// Freedom of Speech, Peaceful Assembly and Protest Rights Planner (#2963). Article numbers and their plain
// meaning are from the text of the Constitution of India. The guide helps plan lawful, peaceful, safe public
// expression. It never advises avoiding police, ignoring an order or confronting anyone, and it does not say
// whether any restriction was lawful.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'Ministry of Electronics and Information Technology', url: 'https://meity.gov.in/', checkedOn: '2026-12-10' },
  { label: 'National Legal Services Authority: free legal aid and DLSA details', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
];

const ART_19_ASSEMBLY = {
  ref: 'Article 19(1)(b) and 19(3)',
  kind: 'fundamental',
  why: 'Citizens have the right to assemble peaceably and without arms. Article 19(3) allows the State to make reasonable restrictions by law in the interests of the sovereignty and integrity of India or public order.',
  limits: 'The right is for peaceful assembly without arms. Reasonable restrictions can be made by law, so what is allowed at a given place and time depends on the laws and orders in force there.',
};

const ART_19_SPEECH = {
  ref: 'Article 19(1)(a) and 19(2)',
  kind: 'fundamental',
  why: 'Citizens have the right to freedom of speech and expression. Article 19(2) allows reasonable restrictions by law on stated grounds, such as the sovereignty and integrity of India, the security of the State, friendly relations with foreign States, public order, decency or morality, contempt of court, defamation and incitement to an offence.',
  limits: 'Only citizens are named in Article 19. A restriction must be made by law and fall within the stated grounds. Whether a particular restriction does is decided by courts on the facts.',
};

const ART_21 = {
  ref: 'Article 21',
  kind: 'fundamental',
  why: 'No person may be deprived of life or personal liberty except by procedure established by law. Court decisions have developed what this protects, including for people held by the police.',
  limits: 'Its detailed meaning comes from court decisions and the facts of each case.',
};

const ART_226_32 = {
  ref: 'Articles 32 and 226',
  kind: 'fundamental',
  why: 'The Supreme Court (Article 32) and the High Courts (Article 226) can be approached to enforce Fundamental Rights.',
  limits: 'Courts often expect other remedies to be considered first. Only a lawyer can say whether and how a court should be approached in a given case.',
};

const LOCAL_RULES = {
  ref: 'Local laws, police rules and orders on gatherings, processions and sound equipment',
  kind: 'statutory',
  why: 'State and local law, police regulations and orders may require notice or permission for some gatherings, processions or the use of loudspeakers, in some places and at some times. Orders restricting gatherings in an area can also be issued under current criminal law.',
  limits: 'These differ between States, cities and areas, and can change at short notice. Some apply only for a stated period. Check the current official text or ask the local authority. Do not assume that every gathering needs permission, or that none does.',
};

const NOISE = {
  ref: 'Noise Pollution (Regulation and Control) Rules, 2000',
  kind: 'statutory',
  why: 'These rules, made under the Environment (Protection) Act, 1986, deal with noise levels and the use of loudspeakers and public address systems.',
  limits: 'They have been amended and are applied through State and local authorities. Check the current text and any local order before using amplified sound.',
};

const ESCALATION_RESTRICTION = [
  'Ask the office in writing for the decision, the reasons and the exact rule or order relied on, and keep the acknowledgement.',
  'Write to a senior officer of the same office or to the district administration, attaching the earlier correspondence.',
  'Ask a lawyer or the District Legal Services Authority whether the restriction can be challenged, and where. Courts may be approached under Articles 226 and 32 if a lawyer advises it.',
  'Concerns about how police treated people can also be raised with the State or National Human Rights Commission.',
];

const SAFE_EVIDENCE_EVENT = [
  'Keep copies of every application, notice, reply and acknowledgement, with dates. Keep originals safe.',
  'Write notes soon after any event and mark them with the date you wrote them. Record what you saw and heard, not guesses about motives.',
  'Photographs and video taken from where you are lawfully standing can help. Do not obstruct anyone, do not push forward to record, and do not edit or delete anything you recorded.',
  'Protect other people: do not publish names, faces or contact details of participants or bystanders without their consent.',
];

export default {
  slug: 'speech-assembly-protest-planner',
  issue: 2963,
  title: 'Freedom of Speech, Peaceful Assembly and Protest Rights Planner',
  summary:
    'Choose whether you are planning a gathering, expressing yourself online, facing a refusal or order, or helping someone who was held. The guide shows which constitutional provisions may be relevant, which questions to ask the local authority, and how to plan peacefully and safely. It does not say whether any restriction was lawful.',
  jurisdiction:
    'India (Constitution of India and central law). Rules on gatherings, processions, sound equipment and public order are made at State and local level and vary by place and time. This guide does not look up local rules; it tells you what to ask and where.',
  urgentNote:
    'If anyone is in immediate danger, call 112 (the national emergency number) or move to a safe place first. If a gathering becomes tense, the safest choice is to leave calmly and follow lawful instructions. This guide can wait.',
  reviewNote:
    'The constitutional articles below were written from the published text, but a qualified legal reviewer has NOT yet checked this guide. It needs that review before anyone relies on it. It cannot look up local assembly rules, show their effective dates, or mark local rules as out of date: for that you must ask the local authority and check the date of every order yourself.',
  sources: SOURCES,
  start: 'topic',
  nodes: {
    topic: {
      type: 'question',
      prompt: 'Which of these is closest to your situation?',
      help: 'Pick the nearest one. You can go back and try another. Nothing you choose is stored or sent.',
      options: [
        { id: 'plan', label: 'I am planning a meeting, procession, demonstration or campaign event in person', next: 'plan-where' },
        { id: 'online', label: 'It is about what I or others say online (posts, videos, comments)', next: 'digital-who' },
        { id: 'refused', label: 'An event was refused, limited, or stopped by an order or by officials', next: 'refused-what' },
        { id: 'detained', label: 'Someone was stopped, taken away or detained at or around a gathering', next: 'detained' },
        { id: 'group', label: 'It is about forming or running a group, union, society or association', next: 'association' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },
    'plan-where': {
      type: 'question',
      prompt: 'Where would the event take place?',
      options: [
        { id: 'public', label: 'A public road, open ground, park or other public space', next: 'plan-public' },
        { id: 'premises', label: 'Premises with an owner or manager (for example a hall, campus, workplace or private land)', next: 'plan-premises' },
        { id: 'unsure', label: 'I am not sure yet', next: 'plan-check-first' },
      ],
    },
    'digital-who': {
      type: 'question',
      prompt: 'Who is involved in restricting or objecting to the expression?',
      options: [
        { id: 'platform', label: 'A platform or website removed, limited or blocked a post or account', next: 'digital-platform' },
        { id: 'official', label: 'A government office, police or court sent a notice, order or complaint about it', next: 'digital-official' },
        { id: 'unsure', label: 'I am not sure', next: 'digital-platform' },
      ],
    },
    'refused-what': {
      type: 'question',
      prompt: 'What happened?',
      options: [
        { id: 'permission', label: 'A request or notice for permission was refused, limited, or not answered', next: 'restricted-permission' },
        { id: 'order', label: 'An order, or an instruction on the day, told people to stop or disperse', next: 'restricted-order' },
        { id: 'unsure', label: 'I am not sure', next: 'restricted-permission' },
      ],
    },
    'plan-public': {
      type: 'result',
      title: 'Planning a peaceful gathering in a public place',
      summary:
        'Peaceful assembly and expression are protected by Article 19, and the State may make reasonable restrictions by law. Whether notice or permission is needed depends on the place, the kind of event, the numbers, the route and any order in force. Do not assume either way: ask the local authority and keep the answer in writing.',
      provisions: [ART_19_ASSEMBLY, ART_19_SPEECH, LOCAL_RULES, NOISE],
      unknowns: [
        'Whether your kind of event at that place needs notice or permission, and from which office.',
        'Whether any order restricting gatherings is in force for that area and period, and when it was made.',
        'Whether the route or place is used by emergency services, traffic or other events at that time.',
        'Whether sound equipment, stages or structures are involved and what rules cover them.',
      ],
      steps: [
        { who: 'The organisers', what: 'Write a short plan: purpose, date and time, place or route, expected numbers, who is responsible, and how people will be told that the event is peaceful and unarmed.', documents: ['The written plan with the date it was prepared'] },
        { who: 'The organisers, to the police office or district administration for that area', what: 'Ask politely and in writing whether notice or permission is needed for this kind of event at this place and time, which rule or order applies, and its date. Keep an acknowledgement. If permission is needed, apply in the way they say.', documents: ['A copy of your letter with the date', 'Any reply, permission or refusal', 'Names and phone numbers of the officers you spoke to'] },
        { who: 'The organisers', what: 'Prepare for safety and access: trained volunteers, first aid, drinking water, shade or shelter, a clear way for ambulances, and step-free access, seating and information in accessible forms. Ask people with disabilities what would help them take part.' },
        { who: 'The organisers', what: 'Write down emergency contacts: 112, the nearest hospital, the local police station and a named organiser who can be reached during the event. Tell volunteers how the event will end calmly if the situation becomes tense.' },
        { who: 'Every participant', what: 'Stay peaceful and unarmed, follow lawful instructions from officials, and if you disagree with an instruction, comply and raise it afterwards through a lawyer or a written complaint.' },
      ],
      evidence: SAFE_EVIDENCE_EVENT,
      escalation: ESCALATION_RESTRICTION,
      uncertainty:
        'This guide cannot say whether permission is needed at your place and time, because that depends on local law and orders that change. It cannot tell you that an event will be allowed. Treat every answer from the local office as the source, and check its date.',
    },
    'plan-premises': {
      type: 'result',
      title: 'Planning an event on premises with an owner or manager',
      summary:
        'Constitutional freedoms are mainly claimed against the State. On private premises, the owner or manager normally decides who may use the space, and institutions such as campuses or workplaces have their own rules. Public-order rules may still apply to what happens there.',
      provisions: [
        { ref: 'Article 19(1)(a) and 19(1)(b)', kind: 'fundamental', why: 'Speech and peaceful assembly are protected as against the State, subject to the restrictions in Articles 19(2) and 19(3).', limits: 'Whether and how these apply to a private owner or to a particular institution is a question courts decide case by case. Do not assume a right to use someone else\'s premises.' },
        LOCAL_RULES,
        NOISE,
      ],
      unknowns: [
        'Who owns or manages the premises and what their rules say about events.',
        'Whether the premises are public, aided, or private.',
        'Whether any local rule or order covers the event, for example on crowds or sound.',
      ],
      steps: [
        { who: 'The organisers', what: 'Ask the owner or manager in writing for permission to use the space and for their rules on events, numbers, sound and safety. Keep their reply.', documents: ['Your written request with the date', 'The reply or booking confirmation'] },
        { who: 'The organisers', what: 'Ask the local police office or district administration whether any notice is needed for an event of this kind at these premises, and keep the answer in writing.' },
        { who: 'The organisers', what: 'Plan safety and access in the same way as for any public event: exits, first aid, drinking water, step-free access, and a named contact for emergencies including 112.' },
      ],
      evidence: SAFE_EVIDENCE_EVENT,
      escalation: [
        'If a public authority (for example a government college or office) refused the space, ask it in writing for the reasons and the rule relied on.',
        'Ask a lawyer or the District Legal Services Authority whether any right applies against that body and where to raise it.',
        'Concerns about police conduct can be raised with the State or National Human Rights Commission.',
      ],
      uncertainty:
        'Whether a constitutional freedom can be claimed against a private owner or an institution is decided by courts case by case. This guide only shows what to ask.',
    },
    'plan-check-first': {
      type: 'result',
      title: 'First work out who decides, then plan',
      summary:
        'If the place is not settled, start by finding out who owns or manages it, and whether any local rule or order covers an event of your kind. Then use the planning steps for a public place or for premises.',
      provisions: [ART_19_ASSEMBLY, LOCAL_RULES],
      unknowns: [
        'The place, date and expected numbers.',
        'Who owns or manages the place.',
        'Which local office handles notice or permission for that area.',
      ],
      steps: [
        { who: 'The organisers', what: 'Write down the purpose, an approximate date, and two or three possible places. Note who owns or manages each.' },
        { who: 'The local police office or district administration', what: 'Ask in writing which office handles notice or permission for gatherings in that area and whether any restriction is in force. Keep the reply and its date.', documents: ['A copy of your question with the date'] },
        { who: 'A lawyer or the District Legal Services Authority', what: 'If you are still unsure, ask a short question about the rules for your kind of event in your area.' },
      ],
      evidence: SAFE_EVIDENCE_EVENT,
      escalation: ESCALATION_RESTRICTION,
      uncertainty:
        'Without knowing the place and the local rules, this guide cannot say what applies. Local officials and a lawyer can tell you more.',
    },
    'digital-platform': {
      type: 'result',
      title: 'Online expression and a platform or website decision',
      summary:
        'Article 19(1)(a) protects freedom of speech and expression, and court decisions have applied it to expression on the internet, subject to Article 19(2). A platform\'s own decision to remove a post or limit an account rests mainly on its terms of service and on laws that apply to online services. That is different from a government order.',
      provisions: [
        ART_19_SPEECH,
        { ref: 'Information Technology Act, 2000 and the rules made under it', kind: 'statutory', why: 'The Act and its rules deal with online services, including duties of intermediaries and routes for complaints about content and accounts.', limits: 'The detailed rules change and can be amended. Check the current text on the official sites. Which rule applies depends on the kind of service.' },
        { ref: 'Platform terms of service and community rules', kind: 'policy', why: 'A private platform usually decides what it allows through its own published terms and its own appeal process.', limits: 'These are set by the platform, can change, and are not constitutional rights. Whether a constitutional claim can be made against a private platform is a question for a lawyer.' },
      ],
      unknowns: [
        'Which rule or term the platform said was broken, and whether it told you in writing.',
        'Whether the platform has an appeal or grievance process and whether you used it.',
        'Whether a government or court order was behind the platform\'s action.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Save the platform\'s notice or email, the link or description of the post, and the date, exactly as received.', documents: ['The notice or email from the platform', 'The date and approximate time of the post and of the action'] },
        { who: 'The platform', what: 'Use its appeal or grievance process and keep a copy of what you sent and any reply or reference number.' },
        { who: 'The platform\'s grievance officer, if one is named for India', what: 'If the appeal does not help, write to the grievance contact named in the platform\'s India information, and keep the reply.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether any further route exists, and whether a government order was involved.' },
      ],
      evidence: [
        'Keep the platform\'s messages, and notes of what you posted, as they are. Do not edit or delete anything after a complaint has been made.',
        'Do not post accusations about named people while you are taking advice.',
        'Do not share other people\'s private information or images.',
      ],
      escalation: [
        'Use the platform\'s appeal route, then its grievance contact for India, and keep dates.',
        'Ask a lawyer whether an official complaint route exists for the kind of service.',
        'If a government order was involved, ask the office in writing for the order and the rule relied on.',
      ],
      uncertainty:
        'This guide cannot say whether a platform decision was fair or lawful. Platform terms and online rules change often, and the line between a constitutional protection and a private rule is decided case by case.',
    },
    'digital-official': {
      type: 'result',
      title: 'Online expression and a notice, order or complaint from an authority',
      summary:
        'Speech online is protected by Article 19(1)(a) and can be restricted only by law on the grounds in Article 19(2). If an office, the police or a court has sent a notice or order, read it carefully, comply with it while you get advice, and ask for help to understand and, if appropriate, challenge it.',
      provisions: [
        ART_19_SPEECH,
        { ref: 'Information Technology Act, 2000 and the rules made under it', kind: 'statutory', why: 'The Act and its rules deal with online content, orders to intermediaries, and related offences and procedures.', limits: 'Detailed provisions have been amended and are applied differently by case. Check the current official text. Current criminal law may also apply to some speech.' },
        ART_21,
        ART_226_32,
      ],
      unknowns: [
        'Who sent the notice, under which law, and on what date.',
        'What exactly it asks you to do and by when, as written in the document.',
        'Whether it is an order, a request, or a notice of a complaint against you.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Keep the notice or order exactly as received and note the date and how it reached you.', documents: ['The notice, order, summons or email', 'The envelope or message showing how it was delivered'] },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Show them the document soon, and ask what it requires and what choices exist. Take any date written on the document seriously.' },
        { who: 'The issuing office', what: 'Through your lawyer where possible, ask for the legal basis and a copy of any complaint.' },
      ],
      evidence: [
        'Keep the original document and share copies.',
        'Do not delete, change or hide posts or messages because of the notice, and do not contact the complainant to argue. Ask a lawyer what to do.',
        'Do not post about the matter publicly until you have taken advice.',
      ],
      escalation: [
        'Ask a lawyer about answering the notice and about any appeal or review the order allows.',
        'Where legal aid is needed, ask the District Legal Services Authority. The national legal services helpline is 15100, but numbers can change, so check nalsa.gov.in.',
        'A High Court (Article 226) or the Supreme Court (Article 32) may be approached if a lawyer advises that it fits your case.',
      ],
      uncertainty:
        'Whether any restriction on online expression is lawful depends on the exact law, the facts and court decisions that keep developing. This guide cannot judge it.',
    },
    'restricted-permission': {
      type: 'result',
      title: 'A request for permission was refused, limited or not answered',
      summary:
        'A refusal or restriction is not automatically lawful or unlawful. The useful first step is to get the decision, the reasons and the exact rule relied on in writing, and to ask who can review it. A letter template for that is below.',
      provisions: [ART_19_ASSEMBLY, ART_19_SPEECH, LOCAL_RULES, ART_226_32],
      unknowns: [
        'Whether permission was needed at all for this event at this place.',
        'The reason given, and the rule or order relied on.',
        'Whether a time, place or route change would have been acceptable to the authority.',
        'Whether anyone else in a similar situation was treated differently.',
      ],
      steps: [
        { who: 'The organisers', what: 'Gather your application or notice, its acknowledgement, and any reply. Note the dates.', documents: ['Your application or notice', 'Acknowledgement or receipt', 'Any refusal, condition or reply'] },
        { who: 'The refusing office', what: 'Send the request in the template below for the decision, the reasons and the rule relied on, and ask what change would make the event acceptable.' },
        { who: 'A senior officer of the same office, or the district administration', what: 'If the answer is unclear or missing, write to them with copies of everything sent.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether the restriction can be challenged and where. Do not go ahead with a restricted event while you do so, unless a lawyer tells you it is lawful.' },
      ],
      evidence: SAFE_EVIDENCE_EVENT,
      escalation: ESCALATION_RESTRICTION,
      letter: {
        title: 'Request for the decision, reasons and rule relied on (your own copy; fill in the blanks)',
        paragraphs: [
          'To: [NAME AND DESIGNATION OF THE OFFICER], [OFFICE AND ADDRESS]',
          'Date: [DATE]',
          'Subject: Request for a copy of the decision and the rule relied on, about a proposed [MEETING / PROCESSION / OTHER EVENT] at [PLACE] on [DATE]',
          'I refer to my application or notice dated [DATE OF APPLICATION], reference [REFERENCE NUMBER, IF ANY]. [I HAVE NOT RECEIVED A REPLY / I RECEIVED A REPLY DATED [DATE] REFUSING OR LIMITING PERMISSION].',
          'Please give me in writing a copy of the decision, the reasons for it, the name and date of the law or order relied on, and the period for which it applies. If a change to the time, place, route or numbers would make the event acceptable, please tell me what change.',
          'Please also tell me which officer or authority I may approach if I wish to ask for the decision to be reviewed, and how.',
          'I intend to follow all lawful orders. [YOUR NAME], [YOUR CONTACT DETAILS]',
        ],
      },
      uncertainty:
        'This guide cannot say whether the refusal was lawful. That depends on local law, the facts and the reasons given. It also cannot say how long a reply will take or what it will say.',
    },
    'restricted-order': {
      type: 'result',
      title: 'An order or an instruction on the day told people to stop or disperse',
      summary:
        'Follow lawful instructions at the time, even if you disagree, and keep yourself and others safe. Challenging the order is done afterwards, in writing and through a lawyer, not by refusing on the spot. Orders restricting gatherings can be made under current criminal law and other laws, and each has its own area and period.',
      provisions: [ART_19_ASSEMBLY, LOCAL_RULES, ART_21, ART_226_32],
      unknowns: [
        'Whether there was a written order, who made it, and for which area and period.',
        'Whether it was announced in a way people could hear or read.',
        'Whether it applied to your gathering and its location.',
        'Whether anyone was hurt or held, and if so where they are.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'When it is safe, note what was said or shown, by whom, where and when. Ask politely whether there is a written order and ask to see it, without obstructing anyone.', documents: ['A copy or photograph of any written order, if it is lawfully available to you'] },
        { who: 'The office that made the order', what: 'Ask in writing for a copy of the order, its area, its period and the law behind it.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether the order can be challenged or reviewed and where.' },
        { who: 'A family member or friend of anyone held', what: 'Note the police station and time you learned of it, and ask a lawyer about next steps. If someone was held, also go back and choose the route for people who were stopped or detained.' },
      ],
      evidence: SAFE_EVIDENCE_EVENT,
      escalation: ESCALATION_RESTRICTION,
      uncertainty:
        'This guide cannot say whether the order was valid or whether it applied to you. Orders of this kind depend on exact wording, area and time.',
    },
    detained: {
      type: 'result',
      title: 'Someone was stopped or held at or around a gathering',
      summary:
        'The Constitution gives some protections to a person who is arrested or detained, and criminal procedure law adds details that have been reformed recently. Check the current official text, and get legal help quickly. Stay calm, and do not obstruct the police.',
      provisions: [
        { ref: 'Article 22(1) and 22(2)', kind: 'fundamental', why: 'A person arrested must be told the grounds of arrest as soon as possible, has the right to consult and be defended by a lawyer of their choice, and must be produced before a magistrate within 24 hours, not counting the journey.', limits: 'Article 22(3) lists exceptions, including preventive detention, which has its own safeguards.' },
        ART_21,
        { ref: 'Article 39A and the Legal Services Authorities Act, 1987', kind: 'directive', why: 'The State is to provide free legal aid so that justice is not denied because of economic or other disabilities. The Act sets up the legal services authorities that provide it.', limits: 'A Directive Principle guides the State. Free legal aid is given under the Act and depends on its conditions.' },
      ],
      unknowns: [
        'Whether the person is under arrest, being questioned or held under another power.',
        'Which police station, and under which law.',
        'Whether the person has been produced before a magistrate, and whether they have a lawyer.',
      ],
      steps: [
        { who: 'A family member or friend', what: 'Note the police station, the time you learned of it, and the name or number of any officer you spoke to. Ask calmly for the reason for holding the person and whether a lawyer can see them.', documents: ['Any paper the police gave'] },
        { who: 'The District Legal Services Authority', what: 'Ask for a legal aid lawyer if the family cannot arrange one. The national legal services helpline is 15100, but numbers can change, so check nalsa.gov.in.' },
        { who: 'A lawyer', what: 'Ask about the papers, any medical check, and the next court date.' },
      ],
      evidence: [
        'Write down times and names as you learn them.',
        'Do not obstruct the police, give false information, or try to remove anyone from custody.',
        'Keep messages that show where the person was and when.',
      ],
      escalation: [
        'Ask the lawyer to raise any problem with the magistrate.',
        'Write to a senior police officer and ask for a receipt.',
        'The State or National Human Rights Commission can receive complaints about treatment in custody.',
        'Ask a lawyer whether a writ petition to the High Court under Article 226 fits the case.',
      ],
      uncertainty:
        'Criminal procedure law was reformed recently and court decisions keep adding detail. Do not rely on this guide for the rules on arrest or detention. Use it to decide whom to call.',
    },
    association: {
      type: 'result',
      title: 'Forming or running a group, union, society or association',
      summary:
        'Article 19(1)(c) protects the right to form associations, unions or co-operative societies, subject to reasonable restrictions by law under Article 19(4). How a group is registered or run is set by the law for that kind of group.',
      provisions: [
        { ref: 'Article 19(1)(c) and 19(4)', kind: 'fundamental', why: 'Citizens have the right to form associations, unions or co-operative societies. Article 19(4) allows reasonable restrictions by law in the interests of the sovereignty and integrity of India, public order or morality.', limits: 'The right to form a group is not the same as a right to every legal benefit of registration. Registration and rules come from separate laws, which differ by the kind of group.' },
        { ref: 'Laws for registering or running societies, trade unions, co-operatives and companies', kind: 'statutory', why: 'Central and State Acts set out how different kinds of groups are formed, registered and run.', limits: 'Which law applies depends on the kind of group and the State. A lawyer or the registering office can say which.' },
        ART_19_SPEECH,
      ],
      unknowns: [
        'The kind of group: society, trade union, co-operative, company, or an informal group.',
        'The State where it would be registered.',
        'What decision or order, if any, has been made about it.',
      ],
      steps: [
        { who: 'The people forming the group', what: 'Write down the aims, who the members are, and how decisions will be made, in plain words.', documents: ['A written statement of aims and rules'] },
        { who: 'The registering office for that kind of group in your State', what: 'Ask in writing what the process is and what papers are needed. Keep the receipt or acknowledgement.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'If a registration was refused or a group was told to stop, ask for the reasons in writing and ask where it can be challenged.' },
      ],
      evidence: [
        'Keep the application, receipt, any reply and the rules of the group.',
        'Keep minutes of meetings with dates.',
        'Do not share members\' private details publicly.',
      ],
      escalation: ESCALATION_RESTRICTION,
      uncertainty:
        'The rules on forming and registering groups depend on the kind of group and the State, and change. This guide only shows the starting questions.',
    },
    general: {
      type: 'result',
      title: 'Where to start when you are not sure',
      summary:
        'A few general routes help in most situations involving speech, gathering or association, and they can help you work out which provision is relevant.',
      provisions: [ART_19_SPEECH, ART_19_ASSEMBLY, ART_226_32],
      unknowns: [
        'What exactly happened or is planned, and when.',
        'Who made or may make a decision about it.',
        'Which written records exist.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write the events or plans in order with dates, in your own words, for yourself.' },
        { who: 'The District Legal Services Authority', what: 'Ask for a free consultation. Eligibility is decided by that authority. The national legal services helpline is 15100, but numbers can change, so check nalsa.gov.in.' },
        { who: 'The local authority concerned', what: 'Ask in writing which rules or orders apply, and keep the acknowledgement.' },
      ],
      evidence: SAFE_EVIDENCE_EVENT,
      escalation: ESCALATION_RESTRICTION,
      uncertainty:
        'Without knowing the facts, this guide cannot say which provision is involved. A short talk with a legal aid lawyer can often settle that.',
    },
  },
};
