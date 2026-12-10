// Constitutional Privacy and Personal Data Grievance Rights Explainer (#2969).
// This guide has NOT verified which parts of the Digital Personal Data Protection Act, 2023 and its rules are in
// force on the date checked. Commencement is staged and can change, so every result tells the person to check the
// official sites. Nothing here is a legal conclusion and nothing asks for passwords, OTPs or identity documents.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'Ministry of Electronics and Information Technology', url: 'https://meity.gov.in/', checkedOn: '2026-12-10' },
  { label: 'Ministry of Home Affairs', url: 'https://www.mha.gov.in/en', checkedOn: '2026-12-10' },
];

const STATUS_UNKNOWN =
  'Which provisions of the Digital Personal Data Protection Act, 2023 and its rules are in force today, and whether the Data Protection Board is able to take complaints yet. This guide has not verified commencement.';

const PRIVACY = {
  ref: 'Article 21 (and the freedoms in Part III)',
  kind: 'fundamental',
  why: 'The Supreme Court has recognised a right to privacy as part of the right to life and personal liberty and of the freedoms and dignity in Part III of the Constitution.',
  limits: 'It is not absolute. Courts look at whether an intrusion rests on a law, serves a legitimate aim and is proportionate. A Fundamental Right is mainly claimed against the State, not against a private company.',
};
const DPDP = (why) => ({
  ref: 'Digital Personal Data Protection Act, 2023',
  kind: 'statutory',
  why,
  limits:
    'Commencement is not verified by this guide. Parts of an Act can come into force on different dates and rules can be notified later, so check the Official Gazette notifications and India Code and MeitY on the date you read this. The Act has exemptions, including for some processing by the State.',
});
const ITACT = {
  ref: 'Information Technology Act, 2000',
  kind: 'statutory',
  why: 'It deals with computer offences, some privacy-related offences and obligations on intermediaries, and may be relevant to a leak, hacking or misuse online.',
  limits: 'Parts of it may be changed by the data-protection law as that law is brought into force. Which provision fits depends on the facts, and a lawyer or the police can say.',
};

const COMMON_EVIDENCE = [
  'Keep a dated screenshot or saved copy of the privacy notice, consent screen, message or email you already have. Do not log in to anyone else\'s account or system to find more.',
  'Never share a password, an OTP, a card number, or an identity document with anyone who contacts you about the complaint. A genuine complaint route does not need them.',
  'Write down, in plain words and with dates, what data was involved, who held it, what you were told, and what you asked for.',
  'Do not confront anyone, post accusations online, or alter or delete records related to the complaint.',
];

const COMMON_ESC = [
  'Ask the organisation\'s own grievance or contact point, in writing, and note the date.',
  'Check on the official sites whether the Data Protection Board or another regulator for your sector is currently able to take complaints on this issue, and how.',
  'Take advice from a lawyer or the District Legal Services Authority about which forum, such as a consumer commission, the regulator or a court, fits your facts.',
  'A High Court (Article 226) or the Supreme Court (Article 32) may be approached for enforcing Fundamental Rights; a lawyer can say whether and how in your case.',
];

export default {
  slug: 'privacy-data-grievance-explainer',
  issue: 2969,
  title: 'Constitutional Privacy and Personal Data Grievance Rights Explainer',
  summary:
    'Choose the kind of privacy or data problem and who holds the data. The guide explains the constitutional privacy principle, shows the different routes (State action, companies, workplaces and schools, regulated sectors and platforms), and helps you prepare a checklist and request. It does not tell you whether your data was misused, and it does not store or ask for any personal details.',
  jurisdiction:
    'India (Constitution of India, the Digital Personal Data Protection Act, 2023 and its rules, the Information Technology Act, 2000, and sector rules). Which provisions are in force must be checked; this guide has not verified it. State and sector regulators may add routes.',
  urgentNote:
    'If someone is threatening you, following you, or has your intimate images, and you may be in danger, call 112 (the national emergency number) or go to a safe place first, then use the high-risk route here. This guide can wait.',
  reviewNote:
    'A qualified legal reviewer has NOT yet checked this guide, and it needs that review before anyone relies on it. It has not verified the commencement status of the Digital Personal Data Protection Act, 2023 or its rules, and it holds no date-stamped regulator list beyond the official source pages. Not covered by this data-driven guide: live lookup of the current authority, saving a record of what was collected, an automatic complaint form, and translation.',
  sources: SOURCES,
  start: 'worry',
  nodes: {
    worry: {
      type: 'question',
      prompt: 'Which of these is closest to your concern?',
      help: 'Pick the nearest one. Nothing you choose is stored. Please do not type or upload any private details anywhere to use this guide.',
      options: [
        { id: 'safety', label: 'Someone is threatening, stalking, or sharing my private details or intimate images', next: 'high-risk' },
        { id: 'data', label: 'An organisation collected, used or shared my personal data in a way that worries me', next: 'holder' },
        { id: 'surveillance', label: 'I am worried about being watched, tracked or having my data taken by the government', next: 'state' },
        { id: 'platform', label: 'It is about a social media or app account, content or a platform\'s rules', next: 'platform' },
        { id: 'unsure', label: 'I am not sure', next: 'unsure' },
      ],
    },
    holder: {
      type: 'question',
      prompt: 'Who holds or used the data?',
      options: [
        { id: 'company', label: 'A company, shop, website or app', next: 'company-issue' },
        { id: 'government', label: 'A government office or a public authority', next: 'state' },
        { id: 'institution', label: 'My employer, or a school or college', next: 'workplace-school' },
        { id: 'regulated', label: 'A bank, insurer, telecom company, hospital or similar regulated body', next: 'sectoral' },
        { id: 'unsure', label: 'I am not sure', next: 'unsure' },
      ],
    },
    'company-issue': {
      type: 'question',
      prompt: 'What is the main problem with the company or app?',
      options: [
        { id: 'collection', label: 'It collected more than seems needed, or I was not told clearly why', next: 'private-collection' },
        { id: 'breach', label: 'My data was leaked, lost, or shared with others', next: 'private-breach' },
        { id: 'request', label: 'I asked to see, correct or delete my data, or to stop its use, and got no proper answer', next: 'private-request' },
        { id: 'unsure', label: 'I am not sure', next: 'private-collection' },
      ],
    },
    'high-risk': {
      type: 'result',
      title: 'High-risk route: stalking, doxxing or intimate-image abuse',
      summary:
        'If someone is stalking you, publishing your private details, or sharing or threatening to share intimate images, your safety and speed matter more than any privacy paperwork. Seek help from the police or the national cyber-crime reporting portal, and from a trusted person. This guide will not ask you to upload or describe any image or personal details.',
      provisions: [
        { ref: 'Article 21', kind: 'fundamental', why: 'Personal liberty and dignity are protected, and the Supreme Court has recognised privacy as part of the right to life and personal liberty.', limits: 'A Fundamental Right is mainly claimed against the State. Action against a private person is usually through criminal and other laws.' },
        { ref: 'Criminal law and the Information Technology Act, 2000', kind: 'statutory', why: 'Stalking, threats, voyeurism, sharing intimate images without consent and unlawful publication of private information can be offences under criminal law and the Information Technology Act.', limits: 'Which offence fits depends on the facts, and the exact sections, which have changed with recent criminal law reforms, should be identified by the police or a lawyer.' },
      ],
      unknowns: ['Whether you are in immediate danger.', 'Who is doing it, if known, and whether it is a current or former partner, acquaintance or a stranger.', 'On which platforms the content is, and whether it is still available.'],
      steps: [
        { who: 'Police (112 in an emergency)', what: 'If you are in danger or being threatened, call 112. You can also go to the nearest police station, with a trusted person if you wish, and ask how to file a complaint and for a receipt.' },
        { who: 'The national cyber-crime reporting portal', what: 'Report online abuse there. Check the correct address on the Ministry of Home Affairs site, and be careful of look-alike sites. Do not upload images to anyone who is not an official channel.' },
        { who: 'The platform where the content appears', what: 'Use its report tools to ask for removal. Ask a trusted person to help if it is too upsetting to do alone.' },
        { who: 'A trusted person, a support organisation, or the District Legal Services Authority', what: 'Ask for support and free legal advice if you are eligible. You do not have to go through this alone.' },
      ],
      evidence: [
        'Do not delete messages or posts that threaten you. Save them as they are, with dates and names or numbers of senders, and ask a trusted person to keep a copy.',
        'Do not forward or re-share intimate images, even to prove they exist. Describe them in words if asked, and let the police advise how evidence is to be handled.',
        'Do not confront or reply to the person if that could make you less safe. Block or limit contact if you can do so safely, after saving evidence.',
        'Never share passwords or OTPs with anyone who says they can help remove the content.',
      ],
      escalation: [
        'Call 112 if there is any immediate danger.',
        'Go to the police station and ask for a written receipt of your complaint. If it is not accepted, ask to speak to a senior officer.',
        'Report on the national cyber-crime reporting portal and to the platform.',
        'Seek legal advice from a lawyer or the District Legal Services Authority about further legal steps, including court orders.',
      ],
      uncertainty:
        'This guide cannot judge your situation or say what the police or a court will do. If you are in doubt about safety, treat it as urgent and seek help in person.',
    },
    'private-collection': {
      type: 'result',
      title: 'A company or app collecting or using data in a way that worries you',
      summary:
        'Whether a company may collect and use certain personal data depends on the law that applies to it, the purpose, the notice and consent given, and any exceptions. The Digital Personal Data Protection Act, 2023 is designed around notice, consent and purpose, but this guide has not verified which of its parts are in force. Read the privacy notice and ask the company in writing.',
      provisions: [
        PRIVACY,
        DPDP('It sets out duties of organisations that decide how personal data is used (called data fiduciaries) and rights of the individual (called the data principal), including about notice, consent, access, correction and erasure and grievance redressal.'),
        ITACT,
      ],
      unknowns: [STATUS_UNKNOWN, 'What notice or consent screen you were shown, and when.', 'Whether the data was needed for the service you asked for.', 'Whether the company is a regulated entity with its own regulator.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Make a short record, in general words only, of what was collected, by whom, the purpose you were told, what you agreed to, and any disclosure.', documents: ['The privacy notice or consent screen, saved as you saw it'] },
        { who: 'The company\'s grievance or contact officer', what: 'Write to ask what data it holds about you, why, who it is shared with, and how to withdraw consent or ask for correction or deletion. Send only what is needed to identify your account, and never your password or an OTP.' },
        { who: 'The official sites (MeitY and India Code)', what: 'Check which provisions of the data-protection law and rules are in force and which authority takes complaints today.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which forum fits, for example a regulator, a consumer commission or a court.' },
      ],
      evidence: COMMON_EVIDENCE,
      escalation: COMMON_ESC,
      uncertainty:
        'This guide cannot say whether the collection was lawful. That depends on which provisions are in force, the purpose, the notice and the consent. Treat it as a checklist of questions and not as a legal conclusion.',
      letter: {
        title: 'Letter template: request to a company about collection and use of my personal data',
        paragraphs: [
          'To: [THE GRIEVANCE OFFICER OR CONTACT POINT NAMED IN THE COMPANY\'S PRIVACY NOTICE]. Date: [DATE]. From: [YOUR NAME]. Account reference, if needed: [A NON-SENSITIVE ACCOUNT OR USER NAME. Do not write a password, an OTP or a card number].',
          'Subject: Request for information about the personal data you hold and its use.',
          'I am a user of [SERVICE OR APP NAME] since about [APPROXIMATE DATE]. I am concerned about [WHAT HAPPENED, in general words, for example: the collection of [KIND OF DATA] that does not seem needed for the service].',
          'To the extent that I have rights under the data-protection law and rules that are in force, I request that you tell me in writing: (1) which personal data about me you hold, in general terms; (2) the purposes for which you use it; (3) whether and with whom you have shared it; (4) how I can withdraw consent, and ask for correction or deletion; and (5) the name and contact details of your grievance officer.',
          'Please do not ask me for more identity documents than are strictly necessary to confirm that the request comes from me. If you need something to confirm my identity, please tell me what and why.',
          'I would be grateful for a written reply by [A REASONABLE DATE YOU CHOOSE]. Yours sincerely, [YOUR NAME].',
        ],
      },
    },
    'private-breach': {
      type: 'result',
      title: 'A leak, loss or sharing of your data by a company or app',
      summary:
        'If a company leaked or shared your data, the questions are what was involved, whether you were told, and whether you face a fraud or safety risk. Financial and identity risks need fast practical steps with your bank or provider. Data-protection law, the Information Technology Act and sector rules may all be relevant; which are in force and which regulator can take a complaint has to be checked.',
      provisions: [
        PRIVACY,
        DPDP('It places duties on data fiduciaries to protect personal data and includes provisions on personal data breaches and on the rights of the data principal.'),
        ITACT,
      ],
      unknowns: [STATUS_UNKNOWN, 'What kind of data was involved, and whether it includes financial or identity details.', 'Whether the company has told you, and what it said.', 'Whether you are already facing misuse, such as scam calls or unauthorised transactions.'],
      steps: [
        { who: 'Your bank, wallet or service provider, if money or accounts are at risk', what: 'Tell them quickly through their official channel and ask what protections they can apply. Never share an OTP or password with anyone who calls you.' },
        { who: 'The national cyber-crime reporting portal or the police', what: 'Report fraud or misuse. Check the official address on the Ministry of Home Affairs site.' },
        { who: 'The company\'s grievance officer', what: 'Write to ask what happened, what data of yours was involved, and what it is doing about it. Keep the reply.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which forum fits, for example a regulator, a consumer commission or a court.' },
      ],
      evidence: [...COMMON_EVIDENCE, 'Keep any notice the company sent about the leak, and any suspicious messages you received, without clicking links in them.'],
      escalation: [
        'Ask the company for a written reply and note the date.',
        'Report fraud or abuse to your bank, the police, or the national cyber-crime reporting portal.',
        ...COMMON_ESC.slice(1),
      ],
      uncertainty:
        'This guide cannot tell whether a breach occurred, who caused it, or what the law requires of the company today. It does not cover compensation, which depends on the forum and facts.',
      letter: {
        title: 'Letter template: asking a company what happened to my data',
        paragraphs: [
          'To: [GRIEVANCE OFFICER OR CONTACT POINT]. Date: [DATE]. From: [YOUR NAME]. Reference: [A NON-SENSITIVE ACCOUNT NAME. Do not write a password, an OTP or a card number].',
          'Subject: Request for information about a possible leak or sharing of my personal data.',
          'On [DATE] I [LEARNED / RECEIVED A NOTICE / NOTICED] that [WHAT HAPPENED, in general words, for example: my contact details appear to have been shared with others].',
          'I request that you tell me in writing: (1) whether my personal data was affected, and in general terms what kind; (2) what you are doing to stop further harm; (3) whom I can contact at your organisation about it; and (4) how I can protect myself.',
          'I would be grateful for a written reply by [A REASONABLE DATE YOU CHOOSE]. Yours sincerely, [YOUR NAME].',
        ],
      },
    },
    'private-request': {
      type: 'result',
      title: 'You asked to see, correct or delete your data, or to stop its use, and got no proper answer',
      summary:
        'The data-protection law is designed to give an individual rights to information, to correction and erasure, and to grievance redressal with the organisation, and to approach the Data Protection Board in some cases. Which of these rights can be used today has to be checked. Start with a clear, dated written request.',
      provisions: [
        DPDP('It sets out rights of the data principal to information, correction and erasure, and to grievance redressal, and it provides for a Data Protection Board.'),
        PRIVACY,
      ],
      unknowns: [STATUS_UNKNOWN, 'Whether the organisation has a named grievance officer.', 'Whether the Board route is open yet, and whether you need to approach the organisation first.', 'What the organisation replied, if anything.'],
      steps: [
        { who: 'The organisation\'s grievance officer or contact point', what: 'Send a short written request and ask for a written reply. Keep proof that you sent it, and the date.', documents: ['A copy of your request', 'Any reply'] },
        { who: 'The official sites (MeitY and India Code)', what: 'Check whether the Data Protection Board or another authority can currently take complaints, and how.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether any other forum fits, such as a consumer commission, if the service is a paid one.' },
      ],
      evidence: COMMON_EVIDENCE,
      escalation: COMMON_ESC,
      uncertainty:
        'This guide cannot say whether the organisation was obliged to answer, or how fast. It has not verified commencement and gives no assurance about any authority\'s powers.',
      letter: {
        title: 'Letter template: request to access, correct or delete my personal data',
        paragraphs: [
          'To: [GRIEVANCE OFFICER OR CONTACT POINT]. Date: [DATE]. From: [YOUR NAME]. Reference: [A NON-SENSITIVE ACCOUNT NAME. Do not write a password, an OTP or a card number].',
          'Subject: Request about my personal data.',
          'On [DATE OF EARLIER REQUEST, if any] I asked you [WHAT YOU ASKED FOR: for example to tell me what data you hold / to correct [DETAIL, in general words] / to delete my data / to stop using my data for [PURPOSE]]. I have [NOT RECEIVED A REPLY / RECEIVED A REPLY THAT DOES NOT ANSWER MY REQUEST].',
          'To the extent I have these rights under the data-protection law and rules in force, I request that you respond in writing, tell me what you will do and by when, and give me the name of the officer I can contact.',
          'Yours sincerely, [YOUR NAME].',
        ],
      },
    },
    state: {
      type: 'result',
      title: 'Government collection of data or surveillance concerns',
      summary:
        'The Supreme Court has recognised privacy as part of the right to life and personal liberty, and the State is bound by Fundamental Rights. At the same time, the State may collect and use data under law for specified purposes, and the data-protection law has exemptions for some State processing. Whether a particular collection or surveillance is lawful depends on the specific law and orders involved.',
      provisions: [
        PRIVACY,
        { ref: 'Article 19(1)(a)', kind: 'fundamental', why: 'Freedom of speech and expression may be affected if people feel unable to communicate freely because of surveillance.', limits: 'Article 19(2) allows reasonable restrictions on stated grounds, including security of the State and public order.' },
        DPDP('It has provisions that apply to the State, and also exemptions for certain State uses.'),
        { ref: 'Right to Information Act, 2005', kind: 'statutory', why: 'It lets a person ask a public authority for information, which may help find out the law or order it relies on.', limits: 'It has exemptions, including for personal information and for security and some other grounds.' },
      ],
      unknowns: [STATUS_UNKNOWN, 'Which law, order or scheme is being used, and by which department.', 'Whether collection is required by law or optional, and whether any notice was given.', 'Whether the concern is about what is collected or about how it is stored and shared.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Note in general words what the authority asked for, under which scheme or form, and what the notice or form said.', documents: ['The form, notice or order, if you have it'] },
        { who: 'The department concerned', what: 'Ask in writing which rule or order requires the data, whether it is mandatory, and how it will be stored and shared.' },
        { who: 'The public information officer of the department', what: 'You may use the Right to Information route to ask for the order or rule relied on. Do not include sensitive personal details in the application.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether a challenge or complaint is possible, and where.' },
      ],
      evidence: [...COMMON_EVIDENCE.slice(0, 1), ...COMMON_EVIDENCE.slice(2), 'Do not try to bypass any lawful process or hack any system to find out whether you are being monitored.'],
      escalation: [
        'Ask the department for a written reply and note the date.',
        'Use the public grievance portal for that department (for example CPGRAMS for central departments, or the State portal).',
        'Take advice from a lawyer about whether a High Court (Article 226) or the Supreme Court (Article 32) may be approached.',
        'Check whether the State or National Human Rights Commission can receive a complaint if the matter involves a public servant.',
      ],
      uncertainty:
        'Surveillance and State data collection are legally complex and often turn on orders that are not public. This guide cannot say whether anything is lawful and cannot tell you whether you are being watched.',
    },
    'workplace-school': {
      type: 'result',
      title: 'An employer, school or college holding or sharing your data',
      summary:
        'Employers, schools and colleges collect personal data, for example attendance, results, biometrics, cameras and health forms. Whether a particular use is permitted depends on the law, the purpose, any consent or notice, and in a government institution also on Fundamental Rights. A child\'s data needs particular care, and a parent or guardian can act for the child.',
      provisions: [
        PRIVACY,
        DPDP('It has provisions on the personal data of employees and of children, including a role for a parent or lawful guardian, and some uses that need no consent.'),
        { ref: 'Institutional rules and service conditions', kind: 'policy', why: 'The employer or institution may have a data, camera, biometrics or code-of-conduct policy that sets out what it collects and who sees it.', limits: 'A policy cannot override a law. It may be changed by the institution.' },
      ],
      unknowns: [STATUS_UNKNOWN, 'Whether the institution is a government body or private.', 'What exactly is collected and the stated purpose.', 'Whether there is a policy you can read and a named officer to complain to.'],
      steps: [
        { who: 'You or a trusted helper (a parent or guardian for a child)', what: 'Note in general words what the institution collects, the stated purpose, and who has access.', documents: ['The policy, form or notice you were given'] },
        { who: 'The human resources office, head of the institution or data contact', what: 'Ask in writing for the policy, the purpose and who can see the data, and ask for a written reply.' },
        { who: 'The management, board or education officer', what: 'Escalate in writing if the first office does not reply. For a child, share only what is needed.' },
        { who: 'A lawyer, the District Legal Services Authority or a union', what: 'Ask about the correct forum for your situation.' },
      ],
      evidence: COMMON_EVIDENCE,
      escalation: COMMON_ESC,
      uncertainty:
        'What an employer or school may lawfully collect depends on the law and the facts and is changing. This guide has not verified current legal status and cannot say whether the institution acted lawfully.',
    },
    sectoral: {
      type: 'result',
      title: 'A bank, insurer, telecom company, hospital or similar regulated body',
      summary:
        'Banks, insurers, telecom companies, hospitals and similar bodies are usually answerable to their own regulator, grievance officer or ombudsman as well. These sector routes may be quicker than a general data complaint, and they may apply even where the data-protection law is not yet in force. The guide does not list them; check the regulator\'s official site.',
      provisions: [
        PRIVACY,
        DPDP('It may apply to these bodies in addition to their sector rules.'),
        { ref: 'Sector regulator rules and grievance mechanisms', kind: 'policy', why: 'Sector regulators usually require the regulated body to have a grievance process and an escalation route, which can include an ombudsman or an appellate officer.', limits: 'The exact route differs by sector and regulator, and changes. Check the regulator\'s official site.' },
        { ref: 'Consumer protection law', kind: 'statutory', why: 'A paid service may also be covered by consumer law, which has its own commissions.', limits: 'Whether it fits depends on the facts, and the forums differ by claim.' },
      ],
      unknowns: [STATUS_UNKNOWN, 'Which regulator oversees the body and what its current complaint process is.', 'Whether the body has already acknowledged your complaint.', 'Whether the problem is about data handling or about service.'],
      steps: [
        { who: 'The body\'s grievance officer', what: 'Make a written complaint and ask for a reference number and a written reply.', documents: ['Your account or reference number only, not passwords or OTPs'] },
        { who: 'The sector regulator', what: 'Check the regulator\'s official site for how to escalate if there is no proper answer.' },
        { who: 'The National Consumer Helpline or the consumer commission', what: 'For a paid service, ask whether consumer law fits. Check the official site for the current process.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask about the right forum.' },
      ],
      evidence: COMMON_EVIDENCE,
      escalation: COMMON_ESC,
      uncertainty:
        'This guide has not verified each sector\'s current rules or complaint route. Check the regulator\'s own site and take advice before relying on any route.',
    },
    platform: {
      type: 'result',
      title: 'A platform, account or content dispute',
      summary:
        'Disputes about a social media or app account, a removed post or a platform\'s rules are often about the platform\'s own terms and its grievance process first. Intermediary duties under the Information Technology Act and its rules may matter. Fundamental Rights are mainly claimed against the State, so they do not directly decide a dispute with a private platform. If the dispute involves threats, stalking or intimate images, use the high-risk route instead.',
      provisions: [
        { ref: 'Information Technology Act, 2000 and rules for intermediaries', kind: 'statutory', why: 'They set duties on online intermediaries, which can include a grievance mechanism and handling of some complaints.', limits: 'The details have changed over time and should be checked on India Code and MeitY. They do not give a right to any particular outcome.' },
        PRIVACY,
        { ref: 'Platform terms and community rules', kind: 'policy', why: 'The platform\'s own rules and appeal process usually decide account and content disputes first.', limits: 'The platform can change its terms, and they are a contract and not a right under the Constitution.' },
      ],
      unknowns: ['What rule the platform says was broken, if it has said.', 'Whether an in-app appeal has been used.', 'Whether the content is a threat or abuse against you, which needs the high-risk route.', STATUS_UNKNOWN],
      steps: [
        { who: 'The platform', what: 'Use the official report or appeal tool, and keep the reference number. Do not follow links from people who offer to recover your account for a fee, and never share an OTP or password.' },
        { who: 'The platform\'s grievance officer', what: 'If the appeal fails, look in its terms or help pages for the named grievance officer and write in plain, factual words.' },
        { who: 'The national cyber-crime reporting portal or the police', what: 'If the problem is hacking, impersonation or threats, report it. Check the official address on the Ministry of Home Affairs site.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which forum fits, if the problem is serious.' },
      ],
      evidence: COMMON_EVIDENCE,
      escalation: COMMON_ESC,
      uncertainty:
        'This guide cannot say whether a platform acted within the rules or the law, and what authority is open for this today. It has not verified the current intermediary rules.',
    },
    unsure: {
      type: 'result',
      title: 'Where to start when you are not sure',
      summary:
        'Privacy and data problems are handled by different routes depending on who holds the data. A first step is a short, general note of what happened and a written question to whoever holds the data. If there is a threat or safety risk, use the high-risk route instead of waiting.',
      provisions: [
        PRIVACY,
        DPDP('It is the central law on personal data protection and the rights of individuals, with duties on organisations.'),
        ITACT,
      ],
      unknowns: [STATUS_UNKNOWN, 'Who holds the data and for what purpose.', 'What exactly happened, and when.', 'Whether there is a safety risk, a financial risk or neither.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Write a short general note of what you noticed and when. Do not write out the private data itself.' },
        { who: 'Whoever holds the data', what: 'Ask in writing what they hold, why, and who they share it with. Keep the reply.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask for a free first consultation if you are eligible, and ask which route fits.' },
      ],
      evidence: COMMON_EVIDENCE,
      escalation: COMMON_ESC,
      uncertainty:
        'Without the facts this guide cannot say which route or law applies. Which provisions are in force has not been verified here.',
    },
  },
};
