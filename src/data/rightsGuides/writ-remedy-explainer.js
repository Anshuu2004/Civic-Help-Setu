// Article 32 and Article 226 Writ Remedy Readiness and Court-Route Explainer (#2958).
// The articles and the plain meaning of the five writs are from the text of the Constitution and widely documented
// court practice. Nothing here says a petition would be accepted, and nothing here is a filed petition or legal opinion.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'eCourts services: official court information portal', url: 'https://ecourts.gov.in/', checkedOn: '2026-12-10' },
  { label: 'Supreme Court of India: official website', url: 'https://sci.gov.in/', checkedOn: '2026-12-10' },
  { label: 'National Legal Services Authority: free legal aid and DLSA details', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
];

const A32 = {
  ref: 'Article 32',
  kind: 'fundamental',
  why: 'The right to move the Supreme Court to enforce the Fundamental Rights is itself a Fundamental Right, and the Court may issue directions, orders or writs, including habeas corpus, mandamus, prohibition, quo warranto and certiorari.',
  limits: 'It is for enforcing Fundamental Rights in Part III. A matter that is only about another legal right usually does not fit it. A lawyer can say whether yours does.',
};
const A226 = {
  ref: 'Article 226',
  kind: 'constitutional',
  why: 'A High Court may issue directions, orders or writs to any person or authority, including a Government, within its territorial jurisdiction, to enforce Fundamental Rights and also for any other purpose.',
  limits: 'Article 226 is a constitutional power of High Courts and sits outside Part III. It is wide, but courts often expect other available remedies to be tried first, and the High Court that can hear a matter depends on territorial rules. Court rules for how to file differ by High Court.',
};
const A227 = {
  ref: 'Article 227',
  kind: 'fundamental',
  why: 'Every High Court has superintendence over all courts and tribunals within its territory.',
  limits: 'This is a supervisory power with its own limits, and a lawyer must say whether it or Article 226 is the better fit.',
};
const A21 = {
  ref: 'Article 21',
  kind: 'fundamental',
  why: 'No person may be deprived of life or personal liberty except by procedure established by law.',
  limits: 'What it covers in a given case has been developed by court decisions and depends on the facts.',
};
const A39A = {
  ref: 'Article 39A',
  kind: 'directive',
  why: 'The State is to see that the legal system promotes justice on the basis of equal opportunity and to provide free legal aid so that justice is not denied by economic or other disabilities.',
  limits: 'A Directive Principle guides the State. The practical route to free legal aid is the Legal Services Authorities Act, 1987, and the authority decides eligibility.',
};

const NOT_FILED =
  'The brief that this guide can export is a set of preparation notes. It is not a petition, not a filed document and not a legal opinion, and it cannot show that any court would accept a matter.';

const ESC = [
  'Ask a qualified advocate, or the District Legal Services Authority (it can arrange a legal aid lawyer if you are eligible), which court is the right forum and what must be filed.',
  'Use the eCourts and High Court or Supreme Court official sites for court filing information, and check the rules of the specific court, which differ.',
  'If an alternative remedy exists (an appeal, review, representation or grievance route), use it as the lawyer advises and keep a copy of every paper.',
  'If a lawyer advises that a writ is suitable, the lawyer will prepare and file the petition. This guide does not do that.',
];

const EVID_COMMON = [
  'Keep originals safe and share copies. Number the pages of the copies.',
  'Write a dated chronology in your own words: what happened, when, where, who was involved. Mark the day you wrote it.',
  'Keep every order, notice, reply and acknowledgement, and the envelope or message that shows when you received it.',
  'Do not alter, add to or throw away any document, and do not confront or threaten anyone. Record only what you saw or were told.',
];

const TIME_NOTE =
  'No time limit is stated by this guide. Courts have their own rules and may take delay into account, so ask a lawyer promptly.';

export default {
  slug: 'writ-remedy-explainer',
  issue: 2958,
  title: 'Writ Remedies: Article 32, Article 226 and the Five Writs',
  summary:
    'Choose what you want to understand. The guide explains in plain words what habeas corpus, mandamus, certiorari, prohibition and quo warranto mean, how the Supreme Court route under Article 32 differs from the High Court route under Article 226, and what to organise before you speak to a lawyer. It does not say whether any court would accept a matter.',
  jurisdiction:
    'India (Constitution of India and general court practice). Which High Court has jurisdiction, how to file, fees, time limits and local court rules depend on the court and the State. Check them with a lawyer and the court itself.',
  urgentNote:
    'If anyone is in immediate danger or is being held right now, call 112 (the national emergency number) or go to the nearest safe place first. Urgent matters may need a lawyer today. This guide can wait.',
  reviewNote:
    'The articles and writ descriptions here were written from the published text and general legal understanding, but a qualified legal reviewer has NOT yet checked this guide. It needs that review before anyone relies on it. Not covered: live court-filing rules, a real directory of advocates or legal services offices, removal of sensitive details before export (this guide asks no free-text questions, so the exported brief holds only the multiple-choice answers), translation, and accessibility testing with disabled users.',
  sources: SOURCES,
  start: 'need',
  nodes: {
    need: {
      type: 'question',
      prompt: 'Which of these is closest to what you want to understand?',
      help: 'Pick the nearest one. You can go back and try another. Nothing you choose is stored.',
      options: [
        { id: 'held', label: 'Someone is being held and I want to understand the remedy about unlawful detention', next: 'held-q' },
        { id: 'duty', label: 'A public authority has not done something it appears to be required to do', next: 'duty-q' },
        { id: 'order', label: 'An authority, tribunal or lower court made a decision that I think may be beyond its powers or wrongly made', next: 'order-q' },
        { id: 'office', label: 'Someone holds a public office or post and it is unclear whether they are entitled to it', next: 'quo-warranto' },
        { id: 'courts', label: 'I want to understand the difference between the Supreme Court route and the High Court route', next: 'court-q' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },
    'held-q': {
      type: 'question',
      prompt: 'As far as you know, is there a court order or remand order for the person to be held?',
      help: 'If you do not know, choose not sure.',
      options: [
        { id: 'order', label: 'Yes, a court has ordered it', next: 'habeas-ordered' },
        { id: 'none', label: 'No, I know of no court order', next: 'habeas-open' },
        { id: 'unsure', label: 'I am not sure', next: 'habeas-open' },
      ],
    },
    'duty-q': {
      type: 'question',
      prompt: 'Have you already written to the authority asking it to act, and kept a copy?',
      options: [
        { id: 'yes', label: 'Yes, I wrote and I have a copy', next: 'mandamus-tried' },
        { id: 'no', label: 'No, not yet', next: 'mandamus-untried' },
        { id: 'unsure', label: 'I am not sure', next: 'mandamus-untried' },
      ],
    },
    'order-q': {
      type: 'question',
      prompt: 'Does the law behind this decision give a right of appeal, review or revision to another body?',
      help: 'The order or notice often says. If it does not, a lawyer can check.',
      options: [
        { id: 'yes', label: 'Yes, an appeal or review route exists', next: 'order-appeal' },
        { id: 'no', label: 'No, I believe there is none', next: 'order-open' },
        { id: 'unsure', label: 'I am not sure', next: 'order-open' },
      ],
    },
    'court-q': {
      type: 'question',
      prompt: 'What kind of right or duty is involved?',
      options: [
        { id: 'fr', label: 'A Fundamental Right in Part III of the Constitution', next: 'compare-fr' },
        { id: 'other', label: 'Another legal right, or a public duty that is not a Fundamental Right', next: 'compare-other' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },

    'habeas-ordered': {
      type: 'result',
      title: 'Habeas corpus when a court order for detention exists',
      summary:
        'Habeas corpus asks a court to have a detained person brought before it so it can examine whether the detention is lawful. When a court has itself ordered the detention, other remedies in that court (such as an application, appeal or revision) usually come into play, and a lawyer must weigh whether and how a writ fits. Maintainability cannot be judged here.',
      provisions: [
        { ref: 'Habeas corpus (Articles 32 and 226)', kind: 'fundamental', why: 'It is the writ used to test the lawfulness of a detention, and both the Supreme Court and the High Courts can issue it.', limits: 'Where a competent court has ordered the detention, courts apply their own rules about when a writ is suitable. A lawyer must advise.' },
        A21,
        { ref: 'Article 22(1) and 22(2)', kind: 'fundamental', why: 'A person arrested must be told the grounds as soon as possible, may consult and be defended by a lawyer of their choice, and must be produced before the nearest magistrate within 24 hours, not counting the journey time.', limits: 'Article 22(3) lists exceptions, including preventive detention, which has separate safeguards in Article 22(4) to 22(7).' },
        A32,
        A226,
      ],
      unknowns: [
        'Which court gave the order, on what date, and for how long.',
        'Whether a bail or remand application can be made in that same court.',
        'Whether an appeal, revision or other remedy exists and has been tried.',
        'Which High Court has territorial jurisdiction.',
      ],
      steps: [
        { who: 'A family member or trusted helper', what: 'Note the court, case number if known, the date of the order, and the police station or jail where the person is.', documents: ['Copy of the remand or custody order', 'Any arrest paper given to the family'] },
        { who: 'A lawyer, or the District Legal Services Authority if you cannot arrange one', what: 'Ask about the remedies in the court that made the order and whether a writ is also worth considering.' },
        { who: 'A lawyer', what: 'Ask what must be shown to the court and which papers to keep ready. The lawyer prepares any filing.' },
      ],
      evidence: EVID_COMMON,
      escalation: ESC,
      uncertainty: NOT_FILED + ' ' + TIME_NOTE + ' Whether a writ is suitable where a court has ordered detention is a legal question for an advocate.',
    },

    'habeas-open': {
      type: 'result',
      title: 'Habeas corpus when the basis of the detention is unknown',
      summary:
        'Habeas corpus is the remedy courts use to examine whether a detention is lawful, including when a family does not know where a person is or on what basis they are held. Take advice at once, because this can be urgent. Whether a petition would be accepted depends on facts and court rules and is not decided here.',
      provisions: [
        { ref: 'Habeas corpus (Articles 32 and 226)', kind: 'fundamental', why: 'The writ asks the court to require that the detained person be produced so the court can look into the legality of the detention.', limits: 'The court looks at the facts and the law in each case, and alternative routes may exist. A lawyer must advise.' },
        { ref: 'Article 22(1) and 22(2)', kind: 'fundamental', why: 'A person arrested must be told the grounds as soon as possible, may consult and be defended by a lawyer of their choice, and must be produced before the nearest magistrate within 24 hours, not counting the journey time.', limits: 'Article 22(3) lists exceptions, including preventive detention. Whether this is an arrest, questioning or preventive detention affects which rules apply.' },
        A21,
        A32,
        A226,
      ],
      unknowns: [
        'Whether the person has been formally arrested, is being questioned, or is held under a preventive detention law.',
        'Where the person is held and by which authority.',
        'Whether the person has been produced before a magistrate.',
        'Which High Court has territorial jurisdiction.',
      ],
      steps: [
        { who: 'A family member or trusted helper', what: 'Note the time the person was last seen, the places you have asked, and the name or number of any officer you spoke to. Ask politely, in writing if possible, where the person is held and on what basis.', documents: ['Any paper the police gave', 'A copy of any written request you made, with the date'] },
        { who: 'A lawyer, or the District Legal Services Authority', what: 'Tell them it may be urgent and ask whether a writ, or another step such as raising the matter with a magistrate, is right.' },
        { who: 'The state or national human rights commission', what: 'Ask whether it can receive a complaint about a person held without information to the family.' },
      ],
      evidence: EVID_COMMON,
      escalation: ESC,
      uncertainty: NOT_FILED + ' ' + TIME_NOTE + ' This guide cannot tell whether a detention is lawful and does not try to.',
    },

    'mandamus-tried': {
      type: 'result',
      title: 'Mandamus: a public duty and a written request already made',
      summary:
        'Mandamus is a writ directing a public authority to perform a public legal duty. It usually concerns a duty the law imposes, not a matter left to the authority\'s discretion. You have already written; the reply, or silence, and the dates will matter to a lawyer.',
      provisions: [
        { ref: 'Mandamus (Articles 32 and 226)', kind: 'fundamental', why: 'It is the writ used to ask a court to direct a public authority to do what a law requires of it.', limits: 'It does not suit private disputes or matters the authority may decide as it sees fit. A court decides whether a duty exists.' },
        A226,
        A32,
        { ref: 'Article 14', kind: 'fundamental', why: 'Equality before the law and equal protection of the laws may be relevant if similar cases were treated differently.', limits: 'The law allows reasonable classification. Whether it applies is a question of facts.' },
      ],
      unknowns: [
        'Which law or rule creates the duty, and whether it is a duty or a discretion.',
        'Whether the authority has replied, and what reason it gave.',
        'Whether a statutory appeal or grievance route exists and has been used.',
        'Whether the delay or refusal is continuing.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Put your request, any reminders, the replies and the dates in order.', documents: ['Your written request and proof of sending', 'Any acknowledgement or reply', 'The rule, notice or scheme that you believe creates the duty'] },
        { who: 'The authority\'s grievance officer or appellate authority', what: 'If the law gives such a route, use it and keep the acknowledgement. Central departments also have the CPGRAMS portal.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether the duty is one a court can direct, and which court.' },
      ],
      evidence: EVID_COMMON,
      escalation: ESC,
      uncertainty: NOT_FILED + ' ' + TIME_NOTE + ' Whether a writ lies for a particular duty is a question for an advocate.',
    },

    'mandamus-untried': {
      type: 'result',
      title: 'Mandamus: write to the authority first',
      summary:
        'Mandamus is a writ directing a public authority to perform a public legal duty. Courts often expect the person to have first asked the authority and tried other remedies, so a clear written request, with proof of sending, is usually the practical first step. The letter below is a blank to fill in by yourself. It is not a petition and not a legal opinion.',
      provisions: [
        { ref: 'Mandamus (Articles 32 and 226)', kind: 'fundamental', why: 'It is the writ used to ask a court to direct a public authority to do what a law requires of it.', limits: 'It does not suit private disputes or matters left to the authority\'s discretion. Courts often look at whether other remedies were tried.' },
        A226,
        A32,
        { ref: 'Right to Information Act, 2005', kind: 'statutory', why: 'It lets a person ask a public authority for information, for example the status of an application or the rule being applied.', limits: 'It gives access to information and does not itself force the authority to decide in your favour. Exemptions apply.' },
      ],
      unknowns: [
        'Which law or rule creates the duty, and whether it is a duty or a discretion.',
        'Whether a statutory appeal or grievance route exists.',
        'Whether an officer is named in the rule as responsible.',
        'How long the matter has been pending.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write a short, polite request in your own copy of the letter below, send it so you have proof (for example by registered post or by a stamped receiving copy), and note the date.', documents: ['Your copy of the letter with the date', 'Proof of sending or the stamped receiving copy'] },
        { who: 'The authority\'s grievance officer', what: 'If there is no answer, use the grievance route for that department, and keep the acknowledgement.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether a writ is worth considering if the authority does not act, and how soon to come.' },
      ],
      evidence: EVID_COMMON,
      escalation: ESC,
      letter: {
        title: 'Blank request to a public authority (fill in yourself)',
        paragraphs: [
          'To: [NAME AND DESIGNATION OF THE OFFICER OR AUTHORITY]',
          'Date: [DATE]',
          'Subject: Request for action on [YOUR APPLICATION OR MATTER, WITH REFERENCE NUMBER IF ANY]',
          'I submitted [WHAT YOU SUBMITTED] on [DATE] at [OFFICE OR PORTAL]. As far as I know, [THE RULE, NOTICE OR SCHEME YOU RELY ON] provides that [WHAT IT PROVIDES, IN YOUR OWN WORDS].',
          'I have not received a decision or an action on this. I request that you tell me the present status, the reason for any delay, and the date by which a decision can be expected, and that the matter be decided according to the applicable rules.',
          'If another office or officer is responsible, please forward this request to that office and tell me. Please send an acknowledgement of this letter.',
          'Yours faithfully, [YOUR NAME] [YOUR ADDRESS AND CONTACT DETAILS]',
        ],
      },
      uncertainty: NOT_FILED + ' ' + TIME_NOTE + ' Whether any particular duty can be enforced by a writ is for an advocate to say.',
    },

    'order-appeal': {
      type: 'result',
      title: 'Certiorari and prohibition when an appeal or review exists',
      summary:
        'Certiorari asks a higher court to examine, and possibly set aside, a decision of a lower court, tribunal or authority on grounds such as acting without jurisdiction, breach of natural justice or an error of law. Prohibition asks a court to stop a lower body from going beyond its jurisdiction. Where the law gives an appeal or review, courts often expect that route to be used, so the first question for a lawyer is which remedy comes first.',
      provisions: [
        { ref: 'Certiorari and prohibition (Articles 32 and 226)', kind: 'fundamental', why: 'These are writs a High Court or the Supreme Court may issue in relation to the decisions or proposed actions of lower courts, tribunals and authorities.', limits: 'Courts have developed rules about when they will use these writs and when an alternative remedy must be used first. A lawyer must advise.' },
        A226,
        A227,
        A32,
      ],
      unknowns: [
        'The exact law or order, its date, and the authority that made it.',
        'Whether the appeal or review route has a stated period, and whether that period is still running (check the law and the order itself).',
        'Whether the appeal route has been used.',
        'Whether the complaint is about the power of the body or about the merits of its decision.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Gather the order, the notice that led to it, and your replies. Note the date you received the order.', documents: ['The order or decision', 'The notice and your reply', 'Proof of the date of receipt'] },
        { who: 'The appellate or reviewing body named in the law', what: 'Ask the registry or a lawyer how and when to use the appeal or review route. Rules and time periods are in the law itself.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether a writ is also a possible route and in what order to proceed.' },
      ],
      evidence: EVID_COMMON,
      escalation: ESC,
      uncertainty: NOT_FILED + ' ' + TIME_NOTE + ' Time periods for appeals are set by each law, so do not assume any period. Read the order and ask a lawyer straight away.',
    },

    'order-open': {
      type: 'result',
      title: 'Certiorari and prohibition when no appeal route is known',
      summary:
        'Certiorari asks a higher court to examine, and possibly set aside, a decision of a lower court, tribunal or authority on grounds such as acting without jurisdiction, breach of natural justice or an error of law. Prohibition asks a court to stop a lower body from going beyond its jurisdiction. Whether another remedy exists is itself an important unknown that a lawyer should check.',
      provisions: [
        { ref: 'Certiorari and prohibition (Articles 32 and 226)', kind: 'fundamental', why: 'These are writs a High Court or the Supreme Court may issue in relation to the decisions or proposed actions of lower courts, tribunals and authorities.', limits: 'Courts decide case by case whether the writ is suitable. They often ask whether another remedy exists and was tried.' },
        A226,
        A227,
        A32,
        { ref: 'Article 14', kind: 'fundamental', why: 'Fair, non-arbitrary treatment by public authorities may be relevant to a challenge.', limits: 'The law allows reasonable classification, and the claim must be built on facts.' },
      ],
      unknowns: [
        'Whether the law behind the order provides any appeal, review or revision.',
        'The exact reason the authority gave, and whether it was in writing.',
        'Whether you were given a chance to be heard before the decision.',
        'Which High Court has territorial jurisdiction.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Collect the order, any notice or hearing record, and write a dated chronology.', documents: ['The order or decision', 'Any notice, hearing record or minutes', 'Your replies'] },
        { who: 'The authority that made the decision', what: 'Ask in writing for a copy of the full order and the reasons, and ask what remedy the law provides. Keep the acknowledgement.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask them to identify any alternative remedy, how soon to act, and which court is right.' },
      ],
      evidence: EVID_COMMON,
      escalation: ESC,
      uncertainty: NOT_FILED + ' ' + TIME_NOTE + ' This guide cannot tell whether an order is lawful.',
    },

    'quo-warranto': {
      type: 'result',
      title: 'Quo warranto: asking by what authority a public office is held',
      summary:
        'Quo warranto asks a court to inquire by what authority a person holds a public office. It is generally associated with substantive public offices created by law, and courts have set out rules on who may bring it and when. Many appointment disputes are better handled through a service tribunal or another route.',
      provisions: [
        { ref: 'Quo warranto (Articles 32 and 226)', kind: 'fundamental', why: 'It is the writ used to test whether a person lawfully holds a public office.', limits: 'It concerns public offices, not private posts, and courts look at the nature of the office. A lawyer must advise whether the office qualifies.' },
        A226,
        { ref: 'Article 16', kind: 'fundamental', why: 'Equality of opportunity in matters of public employment or appointment may be relevant if the question is about how an appointment was made.', limits: 'Reservation and other provisions in Article 16 apply, and a separate tribunal or service-rule route may be required.' },
      ],
      unknowns: [
        'Whether the post is a public office created by law.',
        'The qualification or process the law requires for the office.',
        'Whether a service tribunal or other body handles disputes about this post.',
        'Whether you were affected personally or are raising a public concern.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write down the office, the person holding it, the date of appointment, and the rule on qualifications or process.', documents: ['The appointment notification or order', 'The rule on qualifications or process'] },
        { who: 'The appointing authority', what: 'If you are personally affected, a written representation may be the first step. Keep the acknowledgement.' },
        { who: 'A lawyer', what: 'Ask whether the office is one for which quo warranto is available and whether another forum is better.' },
      ],
      evidence: EVID_COMMON.concat(['Avoid public accusations about a named person while you take advice.']),
      escalation: ESC,
      uncertainty: NOT_FILED + ' ' + TIME_NOTE + ' Who may bring quo warranto and for which offices is a detailed legal question.',
    },

    'compare-fr': {
      type: 'result',
      title: 'Article 32 and Article 226 where a Fundamental Right is involved',
      summary:
        'Where a Fundamental Right is involved, both the Supreme Court (Article 32) and a High Court (Article 226) have power to issue writs. The Supreme Court is one court for the whole country; there is a High Court for each State or group of States, and the High Court with territorial jurisdiction can hear a matter where the cause of action arises. Which to approach, and whether to try another remedy first, is a decision for a lawyer.',
      provisions: [
        A32,
        A226,
        { ref: 'Article 32(4)', kind: 'fundamental', why: 'The right to move the Supreme Court under Article 32 is not to be suspended except as the Constitution provides.', limits: 'The Constitution provides for suspension in some situations such as a proclamation of Emergency.' },
        { ref: 'Article 226(2)', kind: 'fundamental', why: 'A High Court can issue writs to a person or authority outside its territory if the cause of action arises wholly or partly within its territory.', limits: 'Courts apply their own rules on where a matter belongs.' },
      ],
      unknowns: [
        'Which Fundamental Right is involved, and who is the respondent (a State authority or someone else).',
        'Where the cause of action arose.',
        'Whether any alternative remedy exists and has been tried.',
        'How urgent the matter is.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write the facts in order, with places, dates and the authority involved, so a lawyer can judge the right court.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask which court to approach, whether another remedy should come first, and how soon.' },
        { who: 'Court information websites', what: 'Read the official filing information of the specific court. Rules, formats and fees differ and change.' },
      ],
      evidence: EVID_COMMON,
      escalation: ESC,
      uncertainty: NOT_FILED + ' ' + TIME_NOTE + ' Court practice on which forum to approach first has developed through decisions and changes over time.',
    },

    'compare-other': {
      type: 'result',
      title: 'Article 226 where the matter is not a Fundamental Right',
      summary:
        'Article 32 is for enforcing Fundamental Rights, so a matter that is only about another legal right or a public duty usually belongs in a High Court under Article 226, which is available for Fundamental Rights and also for any other purpose. A statute may also set its own forum such as a tribunal, and that can come first.',
      provisions: [
        A226,
        A32,
        A227,
        A39A,
      ],
      unknowns: [
        'Which law creates the right or duty.',
        'Whether a tribunal, commission or appeal route is set by that law.',
        'Which High Court has territorial jurisdiction.',
        'Whether a private party, rather than a public authority, is the real opponent.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Note the law, order or scheme you rely on and the authority involved.', documents: ['The order, rule or scheme', 'Your representation and the reply'] },
        { who: 'The department concerned', what: 'Make a written representation if you have not, and keep the acknowledgement.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask about the correct forum, and about any tribunal or appeal route that must be used first.' },
      ],
      evidence: EVID_COMMON,
      escalation: ESC,
      uncertainty: NOT_FILED + ' ' + TIME_NOTE + ' Which forum is right for a non-fundamental matter depends on the specific law.',
    },

    general: {
      type: 'result',
      title: 'Not sure which writ or court: where to start',
      summary:
        'Five writs exist (habeas corpus, mandamus, certiorari, prohibition and quo warranto) and two main constitutional routes (Article 32 for the Supreme Court and Article 226 for High Courts). Choosing between them needs the facts. A short conversation with a legal aid lawyer can often settle it, so use this page to prepare your questions.',
      provisions: [
        A32,
        A226,
        A39A,
        { ref: 'Legal Services Authorities Act, 1987', kind: 'statutory', why: 'It sets up the legal services authorities that give free legal services to eligible persons, including advice and representation.', limits: 'Eligibility is decided by the competent authority. The Act does not promise any result in the case itself.' },
      ],
      unknowns: [
        'What exactly happened, and when.',
        'Which authority or person is involved.',
        'What papers exist.',
        'Whether any other remedy exists and has been tried.',
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Write what happened in order, with dates, for yourself.' },
        { who: 'The District Legal Services Authority', what: 'Ask for a free consultation. The NALSA website explains how to reach it. Eligibility is decided by that authority.' },
        { who: 'The department concerned', what: 'If a public authority is involved, make a written representation and keep the acknowledgement.' },
      ],
      evidence: EVID_COMMON,
      escalation: ESC,
      uncertainty: NOT_FILED + ' Without the facts this guide cannot say which writ, if any, is relevant.',
    },
  },
};
