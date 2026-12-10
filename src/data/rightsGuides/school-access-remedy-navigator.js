// Right to Education Denial and School Access Remedy Navigator (#2968).
// Covers the broader elementary-education rights of a child (Article 21A and the Right of Children to Free and
// Compulsory Education Act, 2009). It deliberately does NOT walk through the separate Section 12(1)(c) admission
// quota process: that has its own guide. Nothing here says a right was violated or promises admission.
// Section numbers of the 2009 Act are given from memory of the published Act and must be checked on India Code.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'Ministry of Education', url: 'https://www.education.gov.in/', checkedOn: '2026-12-10' },
  { label: 'National Commission for Protection of Child Rights', url: 'https://ncpcr.gov.in/', checkedOn: '2026-12-10' },
];

const A21A = {
  ref: 'Article 21A',
  kind: 'fundamental',
  why: 'The State must provide free and compulsory education to children from six to fourteen years, in the way the State decides by law.',
  limits: 'It covers that age group. Younger and older children are covered by other provisions and schemes, and the detailed process is set by law and State rules.',
};
const RTE = (why, limits) => ({
  ref: 'Right of Children to Free and Compulsory Education Act, 2009',
  kind: 'statutory',
  why,
  limits: limits || 'Section numbers and the wording should be checked on India Code. State rules fill in many details and differ between States.',
});
const A39A_NOTE = 'A lawyer or the District Legal Services Authority can say which forum fits and whether free legal aid is open to you.';

const SAFE_CHILD = [
  'Keep the child out of any argument with the school. Speak to the school yourself, not through the child.',
  'Share only what an office needs about the child. Use the child\'s first name or initials in notes you may show others, and do not post the child\'s name, photo, school or class online.',
  'Keep originals safe and give copies. Write notes soon after events and mark them with the date you wrote them.',
  'Record what you saw or were told, and avoid guessing at motives. Do not alter any document or ask the child to record anyone.',
];

const ESC = [
  'Ask the head of the school for a written reply, and note the date you asked.',
  'Write to the school management committee, if the school has one, and to the block or district education officer.',
  'Make a written complaint to the local authority that has jurisdiction over the school (the Act provides for a grievance route to the local authority; the exact office and process are set by each State, so check the State education department).',
  'Approach the State Commission for Protection of Child Rights, or the National Commission for Protection of Child Rights, which can look into complaints about children\'s rights including the right to education.',
  'Take advice from a lawyer or the District Legal Services Authority. A High Court may be approached under Article 226 for enforcing Fundamental Rights, and a lawyer can say whether and how in your case.',
];

const COMMON_UNKNOWNS = ['The child\'s age and the class being asked for.', 'Which school and which State, since State rules differ.', 'Whether the school gave a reason, and whether it is in writing.'];

const LETTER_BASE = (title, ask) => ({
  title,
  paragraphs: [
    'To: [HEAD OF THE SCHOOL / BLOCK OR DISTRICT EDUCATION OFFICER]. Date: [DATE]. From: [YOUR NAME AND RELATION TO THE CHILD]. Contact: [A PHONE NUMBER OR ADDRESS YOU ARE COMFORTABLE SHARING].',
    'Subject: [ONE-LINE SUBJECT, for example: Request for a written reason and reconsideration of admission for the child known as [CHILD\'S FIRST NAME OR INITIALS]].',
    'I am the [PARENT / GUARDIAN] of a child aged [AGE], for whom I approached [SCHOOL NAME AND PLACE] on [DATE] regarding [WHAT HAPPENED, in plain facts: for example, an admission request in class [CLASS]].',
    'The response I received was: [WHAT WAS SAID OR WRITTEN, and by whom, if known]. I have [ATTACHED COPIES OF / NOT YET RECEIVED] any written reply.',
    ask,
    'I would be grateful for a written reply by [A REASONABLE DATE YOU CHOOSE], and for an acknowledgement of this letter. I am willing to meet to discuss it. I have shared only the child\'s details that are needed for this request.',
    'Yours sincerely, [YOUR NAME]. Copies kept by me: [LIST OF PAPERS ATTACHED].',
  ],
});

export default {
  slug: 'school-access-remedy-navigator',
  issue: 2968,
  title: 'Right to Education Denial and School Access Remedy Navigator',
  summary:
    'For parents and caregivers of a child of elementary-school age. Pick the closest concern to see which parts of Article 21A and the Right of Children to Free and Compulsory Education Act, 2009 may be relevant, what is still unknown, and who to approach. It covers broader school-access concerns and does not repeat the separate Section 12(1)(c) quota admission process. It cannot promise admission or any outcome.',
  jurisdiction:
    'India: Article 21A and the Right of Children to Free and Compulsory Education Act, 2009. State rules decide the admission process, age cut-offs, school records and the local grievance office, so State rules always need checking.',
  urgentNote:
    'If a child is in immediate danger or has been hurt, call 112 (the national emergency number) or get medical help first. Childline 1098 can help a child in distress; numbers can change, so check the official sites. This guide can wait.',
  reviewNote:
    'A qualified legal reviewer has NOT yet checked this guide, and it needs that review before anyone relies on it. Section numbers of the 2009 Act, and what each State has notified, are not yet verified. Not covered by this data-driven guide: live lookup of the correct local office, State-by-State and school-age rule versioning, a school-response tracker, saving anything you enter, and translation. It stores nothing and never asks you to type anything.',
  sources: SOURCES,
  start: 'concern',
  nodes: {
    concern: {
      type: 'question',
      prompt: 'Which of these is closest to the school problem?',
      help: 'Pick the nearest one. You can go back and try another. If the concern is the 25 percent seats for disadvantaged children in private schools (Section 12(1)(c)), that is a separate admission process with its own guide.',
      options: [
        { id: 'admission', label: 'A school has refused, delayed or not answered an admission request', next: 'admission-situation' },
        { id: 'documents', label: 'A school is asking for papers the child does not have, such as a birth, age, transfer or identity document', next: 'documents' },
        { id: 'screening', label: 'A school wants a test, an interview, a donation or an extra payment before admitting the child', next: 'screening-fees' },
        { id: 'removal', label: 'A school is removing the child, holding the child back a class, or refusing to hand over a certificate', next: 'removal' },
        { id: 'discrimination', label: 'The child is being treated differently or pushed out in school', next: 'discrimination-kind' },
        { id: 'punishment', label: 'The child is being hit, punished harshly or humiliated at school', next: 'punishment-kind' },
        { id: 'access', label: 'There is no school within reach, no way to get there, or the child is out of school for another reason', next: 'access' },
        { id: 'unsure', label: 'I am not sure', next: 'unsure' },
      ],
    },
    'admission-situation': {
      type: 'question',
      prompt: 'Which describes the child best?',
      options: [
        { id: 'never', label: 'The child has never been to school, or left school and wants to return', next: 'age-appropriate' },
        { id: 'moving', label: 'The child is already in school and is moving to a different school', next: 'transfer' },
        { id: 'other', label: 'Something else, such as admission refused with no reason given', next: 'admission-general' },
        { id: 'unsure', label: 'I am not sure', next: 'admission-general' },
      ],
    },
    'discrimination-kind': {
      type: 'question',
      prompt: 'What is happening?',
      options: [
        { id: 'inside', label: 'Inside the school: seating, meals, activities, teasing or treatment that differs for this child', next: 'discrimination-inside' },
        { id: 'exclusion', label: 'The child was refused, or pushed out, and I think the reason is who the child is', next: 'discrimination-exclusion' },
        { id: 'unsure', label: 'I am not sure', next: 'discrimination-inside' },
      ],
    },
    'punishment-kind': {
      type: 'question',
      prompt: 'Has the child been physically hurt or is the child afraid of being hurt?',
      options: [
        { id: 'hurt', label: 'Yes, there is an injury, or fear of being hit', next: 'punishment-physical' },
        { id: 'not-hurt', label: 'No injury, but there is shouting, shaming, threats or other mental harassment', next: 'punishment-mental' },
        { id: 'unsure', label: 'I am not sure', next: 'punishment-physical' },
      ],
    },
    'age-appropriate': {
      type: 'result',
      title: 'A child who has not been in school, or who dropped out, and the age-appropriate class',
      summary:
        'The 2009 Act has a provision for a child who has not been admitted to any school, or who could not complete elementary education, to be admitted to a class suited to the child\'s age, and for extra support to catch up. How this works in practice, and which class the child is placed in, is set by State rules and by the school and local authority. This is separate from the Section 12(1)(c) quota process.',
      provisions: [
        A21A,
        RTE('It sets out the right of a child to elementary education in a neighbourhood school, and has a provision on admission to an age-appropriate class with special training where needed (Section 4 is the section commonly cited for this).'),
        { ref: 'Article 14', kind: 'fundamental', why: 'Equal protection of the laws may matter if similar children were treated differently by a government school or authority.', limits: 'The law allows reasonable classification, and Article 14 mainly applies to State action.' },
      ],
      unknowns: [...COMMON_UNKNOWNS, 'How long the child has been out of school, and whether any school records exist.', 'Whether the State has a bridge course or special training arrangement.'],
      steps: [
        { who: 'The parent or guardian', what: 'Ask the nearest government or aided school, in writing, to admit the child to the class that suits the child\'s age, and ask what support is available to catch up. Keep a copy with the date.', documents: ['Any proof of the child\'s age you already have', 'Any earlier school record, if there is one'] },
        { who: 'The block or district education officer', what: 'If the school does not act, ask the office which school the child can be admitted to and how special training is arranged in your State.' },
        { who: 'Childline 1098 or the local child welfare office', what: 'Ask for help if the child is out of school because of work, trafficking or an unsafe situation at home. Numbers can change, so check an official site.' },
      ],
      evidence: SAFE_CHILD,
      escalation: ESC,
      uncertainty:
        'Which class is age-appropriate, and what catch-up support exists, differs by State and by school. This guide cannot tell you the right class and gives no guarantee that a school will take the child.',
      letter: LETTER_BASE(
        'Letter template: request for admission of a child who is out of school, in an age-appropriate class',
        'I request that the school consider admitting the child to the class that suits the child\'s age, and tell me in writing what support or special training is available for the child to catch up. If the school cannot admit the child, please tell me the reason in writing and which nearby school or office I should approach.',
      ),
    },
    transfer: {
      type: 'result',
      title: 'Moving a child from one school to another',
      summary:
        'The 2009 Act has a provision on transfer: a child may move to another school, and the new school is expected to admit the child on production of the transfer certificate, with rules on how the school issuing it must respond. Details and timelines are set by State rules.',
      provisions: [
        A21A,
        RTE('It has a provision on transfer (commonly cited as Section 5) and on not holding a child back or expelling the child before elementary education is complete (commonly cited as Section 16).'),
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Whether the old school has issued, delayed or refused a transfer certificate.', 'Whether any fees or dues are being used as the reason for holding papers.'],
      steps: [
        { who: 'The parent or guardian', what: 'Ask the old school in writing for the transfer certificate and note the date of the request.', documents: ['A copy of your written request', 'The child\'s school identity details you already hold'] },
        { who: 'The new school', what: 'Tell the new school that the certificate has been requested and ask what it will accept in the meantime, in writing.' },
        { who: 'The block or district education officer', what: 'If papers are held back or the new school refuses, make a written complaint with the correspondence attached.' },
      ],
      evidence: SAFE_CHILD,
      escalation: ESC,
      uncertainty:
        'What a school may lawfully ask for, and how fast it must reply, differs by State and by school board. Check the current State rules before acting.',
      letter: LETTER_BASE(
        'Letter template: request for a transfer certificate or for admission on transfer',
        'I request that [OLD SCHOOL / NEW SCHOOL] issue or accept the transfer certificate for the child, or tell me in writing what else is needed and the reason, so that the child\'s schooling is not interrupted.',
      ),
    },
    'admission-general': {
      type: 'result',
      title: 'Admission refused, delayed or unanswered',
      summary:
        'Article 21A and the 2009 Act make elementary education a right for children aged six to fourteen, and the Act places duties on governments and local authorities to make sure schooling is available in the neighbourhood. Whether a particular refusal is allowed depends on the school type, the State rules and the reason given.',
      provisions: [
        A21A,
        RTE('It sets out a child\'s right to free and compulsory elementary education in a neighbourhood school, and duties on governments, local authorities and schools.'),
        { ref: 'Article 14', kind: 'fundamental', why: 'It may matter if a government school or authority treated similar children differently without a reasoned basis.', limits: 'Article 14 mainly applies to State action, and reasonable classification is allowed.' },
        { ref: 'Article 39A', kind: 'directive', why: 'The State is to provide free legal aid so that justice is not denied because of economic or other disabilities.', limits: 'This guides the State. Free legal aid is given under the Legal Services Authorities Act, 1987, and eligibility is decided by that authority.' },
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Whether the school is government, aided or private, and whether seats were available.', 'Whether the refusal relates to the Section 12(1)(c) quota process, which is separate and has its own route.'],
      steps: [
        { who: 'The parent or guardian', what: 'Put the admission request in writing and ask for the reason for any refusal in writing. Keep a dated copy.', documents: ['The application with the date', 'Any reply or receipt'] },
        { who: 'The block or district education officer', what: 'Send a written complaint with the school\'s reply attached, and ask which neighbourhood school the child can be admitted to.' },
        { who: 'A lawyer or the District Legal Services Authority', what: A39A_NOTE },
      ],
      evidence: SAFE_CHILD,
      escalation: ESC,
      uncertainty:
        'Whether a refusal was lawful depends on the type of school, the State rules and the facts. This guide gives no guarantee of admission and cannot predict what any office will decide.',
      letter: LETTER_BASE(
        'Letter template: request for the reason for refusal and for reconsideration of admission',
        'I request that the school reconsider the child\'s admission, and, if it cannot admit the child, tell me the reason in writing and the rule it relies on.',
      ),
    },
    documents: {
      type: 'result',
      title: 'Documents the child does not have',
      summary:
        'Families sometimes cannot produce a birth certificate, age proof, transfer certificate or an identity document. The 2009 Act has a provision on how a child\'s age is determined for admission, and says a child should not be denied admission for want of age proof (commonly cited as Section 14). What a school may accept in place of papers is set by State rules.',
      provisions: [
        A21A,
        RTE('It has a provision on proof of age for admission and a provision against denying admission for lack of age proof.', 'The accepted alternative papers differ by State. Some schemes and benefits do need specific documents even where admission does not.'),
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Which exact paper is being demanded and what reason is given.', 'Whether the paper can be obtained from another office, and how long that takes.'],
      steps: [
        { who: 'The parent or guardian', what: 'Ask the school in writing which papers it needs, under which rule, and whether it will accept other proof of the child\'s age, such as a declaration or a record from a health worker or anganwadi. Do not hand over more identity papers than are needed.', documents: ['A copy of your request', 'Whatever age-related proof you already hold'] },
        { who: 'The block or district education officer', what: 'If the school keeps refusing, ask the office which papers a school may require in your State and send a written complaint.' },
        { who: 'The local birth registration office', what: 'Ask how a missing birth record can be registered or corrected, since that can take time, and ask the education office whether the child can be admitted meanwhile.' },
      ],
      evidence: [...SAFE_CHILD, 'Never buy, borrow or alter a certificate. Ask the office for the lawful way to get a missing record.'],
      escalation: ESC,
      uncertainty:
        'What proof a school may lawfully accept differs by State, and some documents (such as for caste or disability benefits) are needed for specific schemes. This guide cannot tell you what your State accepts.',
      letter: LETTER_BASE(
        'Letter template: request to admit a child despite missing papers',
        'The child does not currently have [NAME THE MISSING DOCUMENT]. I request that the school tell me in writing which rule requires it, which alternative proof it will accept, and whether the child can attend while the document is being obtained.',
      ),
    },
    'screening-fees': {
      type: 'result',
      title: 'Tests, interviews, donations or extra payments before admission',
      summary:
        'The 2009 Act has provisions against a screening procedure for admitting a child and against capitation fees (commonly cited as Section 13), and says that elementary education is free in the sense that no fee or charge should stand in the way of a child completing it. How these apply to a particular school, and to a school\'s ordinary fees where the Act allows them, depends on the school type and State rules.',
      provisions: [
        A21A,
        RTE('It has provisions on screening procedures and capitation fees at admission, and on the meaning of free education in a government or aided school.', 'Rules differ by type of school, and private schools may charge fees that State law allows. Check the current text of the Act and the State rules.'),
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Whether the school is government, aided or private.', 'Whether the demand is in writing, such as on a form or a notice.', 'Whether the payment is called a donation, development fund or something else.'],
      steps: [
        { who: 'The parent or guardian', what: 'Ask the school to put the requirement in writing, with the rule it relies on, and ask for a receipt for any payment. Do not hand over cash without a receipt.', documents: ['The admission form and any notice of fees or tests', 'Receipts'] },
        { who: 'The block or district education officer', what: 'Send a written complaint with copies of the form or notice.' },
        { who: 'A lawyer or the District Legal Services Authority', what: A39A_NOTE },
      ],
      evidence: [...SAFE_CHILD, 'Keep any written fee notice and receipts. Do not pay in a way that leaves no record, and do not try to record staff in secret.'],
      escalation: ESC,
      uncertainty:
        'Whether a charge is a permitted fee or a prohibited capitation fee depends on the school type, State rules and the facts. This guide cannot tell, and gives no guarantee of any refund or admission.',
      letter: LETTER_BASE(
        'Letter template: request to explain a test, interview or payment demanded for admission',
        'The school has asked for [A TEST / AN INTERVIEW / A PAYMENT OF [AMOUNT AS WRITTEN ON ANY NOTICE]] before admission. I request that the school explain in writing the rule it relies on and give a receipt for any amount already taken.',
      ),
    },
    removal: {
      type: 'result',
      title: 'Removal, holding back, or a certificate being withheld',
      summary:
        'The 2009 Act has a provision that a child admitted to a school is not to be held back in a class or expelled until elementary education is complete (commonly cited as Section 16), and a related duty to issue a transfer certificate. Schools can still apply rules of conduct and attendance in ways the law and State rules allow.',
      provisions: [
        A21A,
        RTE('It has provisions on not holding back or expelling a child during elementary education and on transfer certificates.', 'State rules and board rules may differ on assessment and promotion. The details should be checked on India Code and the State education department site.'),
      ],
      unknowns: [...COMMON_UNKNOWNS, 'The reason the school gives, such as fees, attendance, behaviour or results.', 'Whether the decision is written in a notice or a letter.'],
      steps: [
        { who: 'The parent or guardian', what: 'Ask the head of the school for the decision and the reason in writing, and ask that the child be allowed to continue while the matter is sorted out.', documents: ['Any notice, letter or message from the school', 'The child\'s report card or attendance record you hold'] },
        { who: 'The school management committee and the block or district education officer', what: 'Write with the school\'s reply attached and ask for the matter to be looked at.' },
        { who: 'The State Commission for Protection of Child Rights', what: 'Ask whether it can take up the complaint if the school does not respond.' },
      ],
      evidence: SAFE_CHILD,
      escalation: ESC,
      uncertainty:
        'Whether a school\'s action was allowed depends on the facts, State rules and the type of school. Do not rely on this guide for what a school must do; use it to decide whom to approach.',
      letter: LETTER_BASE(
        'Letter template: request for the reason and for the child to continue in school',
        'I have been told that [WHAT THE SCHOOL SAID, for example the child will be held back, removed or denied a certificate]. I request the school to give me the decision and its reason in writing, to allow the child to continue meanwhile, and to meet me to resolve it.',
      ),
    },
    'discrimination-inside': {
      type: 'result',
      title: 'Different treatment of a child inside the school',
      summary:
        'Differences in seating, meals, activities or treatment of a child may raise questions under the equality provisions and under the 2009 Act, which places a duty on governments to see that children from weaker or disadvantaged groups are not discriminated against and are able to complete elementary education. Whether particular conduct is discrimination in law depends on the facts. Disabled children may also have rights under the Rights of Persons with Disabilities Act, 2016.',
      provisions: [
        { ref: 'Article 15(1)', kind: 'fundamental', why: 'The State may not discriminate only on grounds of religion, race, caste, sex or place of birth.', limits: 'Article 15(3) to 15(5) allow special provisions. It mainly applies to State action, including government schools.' },
        { ref: 'Article 17', kind: 'fundamental', why: 'Untouchability is abolished and its practice in any form is forbidden.', limits: 'Offences and remedies are in specific Acts that a lawyer can identify.' },
        A21A,
        RTE('It has duties on governments and schools to prevent discrimination and to enable children to complete elementary education.', 'Which duty falls on which body depends on the school type. Check the text on India Code.'),
        { ref: 'Rights of Persons with Disabilities Act, 2016', kind: 'statutory', why: 'It may matter if the different treatment relates to a disability, including a lack of reasonable accommodation in education.', limits: 'It applies only where a disability is involved, and no diagnosis should be shared unless the family chooses to.' },
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Who is responsible: staff, other children, or a school policy.', 'Whether it is a single incident or a pattern, and whether other children are treated the same way.', 'Whether the child is safe and settled enough to stay in the class while this is raised.'],
      steps: [
        { who: 'The parent or guardian', what: 'Note dated, factual details: what happened, where, who saw it, and any reason given. Talk to the child gently and do not press for details.', documents: ['Any written notice, message or class record'] },
        { who: 'The class teacher and the head of the school', what: 'Raise it in writing and ask what the school will do, and by when it will reply.' },
        { who: 'The school management committee and the block or district education officer', what: 'Write with the earlier correspondence attached if the school does not act.' },
        { who: 'The State Commission for Protection of Child Rights', what: 'Ask whether it can take up the matter. A lawyer can tell you about special Acts if caste-based conduct is involved.' },
      ],
      evidence: [...SAFE_CHILD, 'If the child is distressed, consider support from a school counsellor or a trusted adult. Do not confront staff or other families in anger.'],
      escalation: ESC,
      uncertainty:
        'This guide cannot say whether anything was discrimination in law. That turns on facts, the exact rule and court decisions that change over time.',
      letter: LETTER_BASE(
        'Letter template: concern about different treatment of a child at school',
        'I am concerned that the child has been treated differently in [SEATING / MEALS / ACTIVITIES / OTHER, in plain words] on [DATES]. I request that the school look into this, tell me in writing what steps it will take so the child is treated equally and feels safe, and name a person I can speak to.',
      ),
    },
    'discrimination-exclusion': {
      type: 'result',
      title: 'A child refused or pushed out, with a worry that the reason is who the child is',
      summary:
        'If a child was refused admission or pushed out of school and you think the reason relates to caste, religion, sex, disability or similar, the equality provisions and the 2009 Act may be relevant. The school may give another reason, so the first job is to find out the stated reason in writing. The separate Section 12(1)(c) quota process is not covered here.',
      provisions: [
        { ref: 'Article 15(1)', kind: 'fundamental', why: 'The State may not discriminate only on grounds of religion, race, caste, sex or place of birth.', limits: 'Special provisions are allowed by Article 15(3) to 15(5). It mainly applies to State action.' },
        { ref: 'Article 14', kind: 'fundamental', why: 'Equality before the law and equal protection of the laws for State action.', limits: 'Reasonable classification is allowed.' },
        A21A,
        RTE('It has duties on governments to prevent discrimination against children of weaker or disadvantaged groups and to enable them to complete elementary education.', 'Check the text on India Code and the State rules.'),
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Whether the school has given any reason, and whether it is the same reason given to other children.', 'Whether other children in the same position were admitted or kept.'],
      steps: [
        { who: 'The parent or guardian', what: 'Ask the school in writing for the reason for the refusal or removal. Keep the question factual and do not accuse anyone in this first letter.', documents: ['Any written reply', 'The application with the date'] },
        { who: 'The block or district education officer', what: 'Make a written complaint with the school\'s reply and say you would like to know the rule relied on.' },
        { who: 'The State Commission for Protection of Child Rights', what: 'Ask whether it can take up the matter.' },
        { who: 'A lawyer or the District Legal Services Authority', what: A39A_NOTE },
      ],
      evidence: SAFE_CHILD,
      escalation: ESC,
      uncertainty:
        'Intent and reason are hard to prove, and this guide cannot say whether the refusal was discriminatory. It gives no guarantee of admission or of any decision.',
      letter: LETTER_BASE(
        'Letter template: request for the reason for a refusal or removal',
        'I request the school to state in writing the reason for [THE REFUSAL OF ADMISSION / THE REMOVAL OF THE CHILD] and the rule relied on, and to tell me whether the child will be considered on the same terms as other children.',
      ),
    },
    'punishment-physical': {
      type: 'result',
      title: 'Physical punishment or fear of being hit at school',
      summary:
        'The 2009 Act has a provision that no child is to be subjected to physical punishment or mental harassment (commonly cited as Section 17), and says action may be taken under service rules against a person who breaks it. A child\'s safety and any medical need come first, before any complaint.',
      provisions: [
        { ref: 'Article 21', kind: 'fundamental', why: 'Personal liberty and the right to life include a place of dignity for a child. Courts have read dignity into Article 21.', limits: 'What it covers in a given case is decided by courts on the facts.' },
        A21A,
        RTE('It has a provision against physical punishment and mental harassment of a child.', 'The consequences and process are in service rules and other laws. Criminal law may apply to serious harm, which police or a lawyer can explain.'),
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Whether the child is injured and needs medical attention.', 'Who is responsible and whether it has happened before.', 'Whether the child is willing and safe to attend while the matter is raised.'],
      steps: [
        { who: 'A doctor or hospital', what: 'If there is an injury, get medical care first and ask for a written medical record. If anyone is in immediate danger, call 112.' },
        { who: 'The parent or guardian', what: 'Write down the facts in the child\'s own simple words if the child chooses to tell you, and avoid repeated questioning.', documents: ['Any medical record', 'Any message or note from the school'] },
        { who: 'The head of the school and the school management committee', what: 'Complain in writing and ask what protection the child will have. Ask for a written reply.' },
        { who: 'Childline 1098, the State Commission for Protection of Child Rights, or the police', what: 'Report serious harm. Numbers can change, so check an official site. A lawyer can advise on a police complaint.' },
      ],
      evidence: [
        'Keep any medical papers and photographs of injuries taken by a doctor or a trusted adult, with the date.',
        'Protect the child\'s privacy and share details only with those who need them.',
        'Do not confront the staff member in anger and do not post about it online.',
        'Do not delete messages or alter any record.',
      ],
      escalation: ESC,
      uncertainty:
        'This guide cannot tell whether conduct broke the law or what action an authority will take. Child safety and medical care come before any paperwork.',
      letter: LETTER_BASE(
        'Letter template: complaint about physical punishment',
        'I wish to report that on [DATE] the child was [WHAT HAPPENED, in plain facts] at the school. I request that the school (1) ensure the child\'s safety, (2) tell me in writing what steps it is taking and by when, and (3) name a person I can speak to. I understand the Act contains a provision against physical punishment and mental harassment.',
      ),
    },
    'punishment-mental': {
      type: 'result',
      title: 'Shaming, threats or mental harassment at school',
      summary:
        'The 2009 Act\'s provision on punishment also covers mental harassment, not only physical harm. Mental harassment can be hard to describe and prove, so careful, dated and factual notes help. The first step is usually to ask the school how it will deal with it.',
      provisions: [
        A21A,
        RTE('It has a provision against physical punishment and mental harassment of a child.', 'It does not define every kind of conduct, and the process after a complaint is set by service rules and State rules.'),
        { ref: 'Article 21', kind: 'fundamental', why: 'Courts have read dignity into the right to life and personal liberty.', limits: 'Its reach to a particular school matter is decided by courts on the facts.' },
      ],
      unknowns: [...COMMON_UNKNOWNS, 'What was said or done, how often, and by whom.', 'How the child is affected, and whether the child wants support from a counsellor.'],
      steps: [
        { who: 'The parent or guardian', what: 'Note dated facts: what was said or done, when, and who saw it. Support the child and avoid repeated questioning.', documents: ['Any messages, notes or notices from the school'] },
        { who: 'The class teacher, head of the school and school management committee', what: 'Raise it in writing and ask what the school will do and by when it will reply.' },
        { who: 'The block or district education officer and the State Commission for Protection of Child Rights', what: 'Write with the earlier correspondence attached if the school does not act.' },
        { who: 'Childline 1098 or a trusted counsellor', what: 'Seek support for the child if the child is distressed. Numbers can change, so check an official site.' },
      ],
      evidence: SAFE_CHILD,
      escalation: ESC,
      uncertainty:
        'This guide cannot say whether conduct was harassment in law. It points to whom to ask and gives no guarantee of any outcome.',
      letter: LETTER_BASE(
        'Letter template: complaint about humiliation or harassment of a child',
        'The child has experienced [WHAT HAPPENED, in plain facts] on [DATES]. I request that the school look into this, tell me in writing what it will do to keep the child safe and respected, and name a person I can speak to.',
      ),
    },
    access: {
      type: 'result',
      title: 'No school within reach, no way to get there, or a child out of school',
      summary:
        'The 2009 Act places duties on the government and local authorities to make sure a neighbourhood school is available and that children can attend, and State rules define the distance and the facilities. It also has a role for local bodies in keeping records of children. A child out of school for work, marriage, migration or an unsafe route may need help from child protection services as well as the education office.',
      provisions: [
        A21A,
        RTE('It sets out duties on governments and local authorities to provide schooling in the neighbourhood and to keep track of children.', 'The distance rules, the facilities and any transport support are set by State rules and schemes, which can change.'),
        { ref: 'Article 39A', kind: 'directive', why: 'The State is to provide free legal aid so that justice is not denied because of economic or other disabilities.', limits: 'This guides the State. Free legal aid comes from the Legal Services Authorities Act, 1987.' },
      ],
      unknowns: [...COMMON_UNKNOWNS, 'The distance and the route, and whether it is unsafe.', 'Whether any transport or support scheme exists in your State.', 'Whether the child is out of school because of work or another risk, which needs different help.'],
      steps: [
        { who: 'The parent or guardian or a community member', what: 'Write a short letter to the block or district education officer and the gram panchayat or municipal ward office, giving the place, the number of children affected and the distance, and ask what school is meant to serve the area.', documents: ['A list of how many children are affected, without private details'] },
        { who: 'The school management committee or ward or village representatives', what: 'Raise it as a shared concern. Collective written requests are often taken more seriously than one request.' },
        { who: 'Childline 1098 or the local child protection office', what: 'Ask for help if a child is working, at risk, or cannot safely travel. Numbers can change, so check an official site.' },
      ],
      evidence: [
        'Keep a dated copy of every letter and note who received it.',
        'Note distances and routes you have walked yourself. Do not put children at risk to collect evidence.',
        'Share only the child details that are needed.',
      ],
      escalation: ESC,
      uncertainty:
        'What is a reasonable distance or facility is set by State rules that this guide has not looked up. It cannot say whether the authorities have failed in a duty.',
      letter: LETTER_BASE(
        'Letter template: request for a school or access to a school for children in an area',
        'There are [NUMBER] children of elementary-school age in [AREA / HABITATION] who [HAVE NO SCHOOL NEARBY / CANNOT SAFELY REACH THE SCHOOL, in plain words]. I request that the office tell me in writing which school is meant to serve this area and what steps are planned to enable the children to attend.',
      ),
    },
    unsure: {
      type: 'result',
      title: 'Where to start when you are not sure',
      summary:
        'If you cannot tell which problem fits, begin by asking the school for the facts in writing, and ask the block or district education office which rules apply. These routes help you work out which right is involved without deciding anything for you.',
      provisions: [
        A21A,
        RTE('It is the main law on a child\'s elementary-education rights and on the duties of schools and governments.', 'State rules fill in many details. The Section 12(1)(c) quota admission process is separate and has its own guide.'),
        { ref: 'Article 39A', kind: 'directive', why: 'The State is to provide free legal aid.', limits: 'This guides the State. Free legal aid is under the Legal Services Authorities Act, 1987, and eligibility is decided by that authority.' },
      ],
      unknowns: [...COMMON_UNKNOWNS, 'What exactly happened, in what order.', 'What written records exist.'],
      steps: [
        { who: 'The parent or guardian', what: 'Write the events in order with dates, in your own words, for yourself.' },
        { who: 'The school', what: 'Ask for the decision or the reason in writing and an acknowledgement of your request.', documents: ['Your request with the date'] },
        { who: 'The block or district education officer or the District Legal Services Authority', what: 'Ask which rules apply to your child\'s school and which office handles your concern. The District Legal Services Authority can give a free first consultation if you are eligible.' },
      ],
      evidence: SAFE_CHILD,
      escalation: ESC,
      uncertainty:
        'Without the facts this guide cannot say which right is involved. A short talk with the education office or a legal aid lawyer can often settle that.',
    },
  },
};
