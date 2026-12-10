// Child Protection Constitutional Safeguards and Authority Referral Journey (#2966). Written for trusted adults and
// frontline helpers. It is child-centred and safeguarding-first, uses no graphic detail, never asks anyone to
// describe what happened to a child, and does not state mandatory-reporting duties (they need legal review).
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'National Commission for Protection of Child Rights', url: 'https://ncpcr.gov.in/', checkedOn: '2026-12-10' },
  { label: 'National Legal Services Authority: free legal aid and DLSA details', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
];

const ART_21 = {
  ref: 'Article 21',
  kind: 'fundamental',
  why: 'No person may be deprived of life or personal liberty except by procedure established by law. Court decisions have read it to include living with dignity. It applies to children as to everyone.',
  limits: 'Its detailed meaning comes from court decisions and the facts of each case.',
};

const ART_23 = {
  ref: 'Article 23',
  kind: 'fundamental',
  why: 'Traffic in human beings, begar and other similar forms of forced labour are forbidden, and any breach is an offence punishable in accordance with law.',
  limits: 'The exact offences and the process are in Acts of Parliament and State law. The State may require public service for public purposes.',
};

const ART_24 = {
  ref: 'Article 24',
  kind: 'fundamental',
  why: 'No child below fourteen years may be employed to work in a factory or mine or engaged in any other hazardous employment.',
  limits: 'Article 24 is about factories, mines and hazardous employment. Other child labour rules are in separate Acts, which a labour officer or lawyer can identify.',
};

const ART_39 = {
  ref: 'Article 39(e) and 39(f)',
  kind: 'directive',
  why: 'The State is to direct its policy so that the health and strength of workers and the tender age of children are not abused, and so that children have opportunities to develop in a healthy manner and in conditions of freedom and dignity, and are protected against exploitation.',
  limits: 'A Directive Principle guides the State and is not directly enforceable. Enforceable duties come from Acts and from Fundamental Rights.',
};

const ART_21A = {
  ref: 'Article 21A and the Right of Children to Free and Compulsory Education Act, 2009',
  kind: 'statutory',
  why: 'Elementary education for children from six to fourteen years is a Fundamental Right as the State decides by law. A child working instead of attending school may be a sign that school support is needed.',
  limits: 'State rules set the details. Other ages are covered by other provisions and schemes.',
};

const JJ_ACT = {
  ref: 'Juvenile Justice (Care and Protection of Children) Act, 2015',
  kind: 'statutory',
  why: 'The Act deals with children in need of care and protection and sets up Child Welfare Committees and other child protection bodies in districts. A Child Welfare Committee can decide on the care, protection and treatment of a child brought before it.',
  limits: 'Which body acts, and how, depends on the facts and on State rules and arrangements in the district. Check the current text and the district contact details.',
};

const CHILD_LABOUR_ACT = {
  ref: 'Child and Adolescent Labour (Prohibition and Regulation) Act, 1986',
  kind: 'statutory',
  why: 'The Act, as amended, prohibits the employment of children in occupations and processes and restricts the work of adolescents in hazardous work. The district labour office and the police have a role in enforcing it.',
  limits: 'Which age limits and exceptions apply is for the current text of the Act and State rules. Do not rely on a summary. A labour officer or lawyer can say which rule fits.',
};

const POCSO = {
  ref: 'Protection of Children from Sexual Offences Act, 2012',
  kind: 'statutory',
  why: 'A special Act on sexual offences against children, with child-friendly procedures. It exists to protect children and works with the child protection bodies.',
  limits: 'Reporting duties and procedures under this Act need legal review and should be checked on the official text. This guide does not state them.',
};

const ITPA = {
  ref: 'Immoral Traffic (Prevention) Act, 1956, and current criminal law on trafficking',
  kind: 'statutory',
  why: 'Laws on trafficking and the exploitation of persons, which work alongside Article 23.',
  limits: 'Criminal law was recently reformed. Which provision applies depends on the facts. Check the current official text and let the authorities decide.',
};

const MANDATORY = 'Some laws place a duty to report on certain people or in certain settings. Those duties need legal review before this guide can state them, so ask the Child Welfare Committee, the police or a lawyer whether a duty applies to you, and do not wait to find out before getting a child to safety.';

const CHILD_CENTRED_EVIDENCE = [
  'Do not question the child about what happened and do not ask them to repeat or describe it. Listen if the child chooses to speak, stay calm, and tell them they are not at fault. Avoid promising to keep a secret you may not be able to keep.',
  'Write down only what you saw or were told, with dates, in a few neutral words, and keep that note private. Do not photograph or record the child, and do not collect proof by taking risks.',
  'Do not confront or warn anyone who may be causing harm, and do not investigate yourself. Leave that to the authorities.',
  'Never post a child\'s name, photograph, address, school or any detail of the case in public, in a group chat or on social media. Share details only with the authority you are reporting to.',
];

const URGENT_ESCALATION = [
  'Call 112 if a child is in immediate danger. Call Childline 1098 for a child who needs care or protection. Numbers can change, so check ncpcr.gov.in or the official site of the child helpline.',
  'Contact the Child Welfare Committee for the district, through the child helpline, the District Child Protection Unit or the district administration, and ask them to confirm they have the report.',
  'Ask the District Legal Services Authority about free legal aid and legal support. The national legal services helpline is 15100, but numbers can change, so check nalsa.gov.in.',
  'The State or National Commission for Protection of Child Rights can also receive concerns about child rights, and a High Court (Article 226) or the Supreme Court (Article 32) may be approached by a lawyer if it fits the case.',
];

export default {
  slug: 'child-protection-referral-journey',
  issue: 2966,
  title: 'Child Protection Constitutional Safeguards and Authority Referral Journey',
  summary:
    'For trusted adults and frontline helpers. Choose the situation that is closest. The guide explains Articles 21, 23 and 24 in plain, non-graphic words, shows which statutory routes may be relevant, and lists who to contact and how to prepare a safe referral. A child is never asked to describe what happened, and nothing you choose is stored or sent.',
  jurisdiction:
    'India (Constitution of India and central law). Child protection and labour enforcement are carried out through State and district bodies, so the right office, the form of the Child Welfare Committee and local arrangements differ by State and district.',
  urgentNote:
    'If a child is in immediate danger, call 112 (the national emergency number) now, or take the child to a safe place with a trusted adult. Childline 1098 can also help for a child who needs care or protection. This guide can wait.',
  reviewNote:
    'The articles below were written from the published text, but a qualified legal reviewer has NOT yet checked this guide. It needs that review before anyone relies on it, and in particular mandatory-reporting duties are not stated here because they need legal review. It cannot verify current district contact details, translate, run a safeguarding protocol for moderators, or confirm that the numbers shown are still correct: check each on the official site.',
  sources: SOURCES,
  start: 'topic',
  nodes: {
    topic: {
      type: 'question',
      prompt: 'Which of these is closest to the situation?',
      help: 'Pick the nearest one. You do not need to give any detail about what happened to a child. You can go back and try another.',
      options: [
        { id: 'danger', label: 'A child is in danger right now', next: 'immediate' },
        { id: 'work', label: 'A child is working', next: 'work-q' },
        { id: 'trafficking', label: 'A child may have been taken, moved, sold or is being held against their will', next: 'trafficking' },
        { id: 'harm', label: 'A child may have been harmed or is not safe with someone', next: 'harm-who' },
        { id: 'care', label: 'A child seems alone, lost, without care, or out of reach of any caregiver', next: 'care-protection' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },
    'work-q': {
      type: 'question',
      prompt: 'Which is closest about the child\'s work?',
      options: [
        { id: 'free', label: 'The child works for money or a family business and can go home, but the work may not suit their age', next: 'work-child-labour' },
        { id: 'forced', label: 'The child is not free to leave, is not paid, or is working to pay back a debt', next: 'work-forced' },
        { id: 'unsure', label: 'I am not sure', next: 'general' },
      ],
    },
    'harm-who': {
      type: 'question',
      prompt: 'Where might the harm be coming from?',
      help: 'You do not need to be sure and you do not need to name anyone.',
      options: [
        { id: 'home', label: 'Someone the child lives with or depends on', next: 'harm-home' },
        { id: 'outside', label: 'Someone outside the home, such as at school, in the neighbourhood, or online', next: 'harm-outside' },
        { id: 'unsure', label: 'I am not sure', next: 'care-protection' },
      ],
    },
    immediate: {
      type: 'result',
      title: 'A child is in danger right now',
      summary:
        'Safety comes first. Get the child to a safe place with a trusted adult if you can do so without putting yourself or the child at more risk, and call for help. Questions about rights, papers and which office to approach can wait.',
      provisions: [
        ART_21,
        JJ_ACT,
        { ref: 'Emergency response and child helpline', kind: 'policy', why: 'The national emergency number 112 connects to emergency services, and Childline 1098 is the national helpline for children in need of care or protection.', limits: 'Services and numbers can change, so check the official sites. Response times and local arrangements differ.' },
      ],
      unknowns: [
        'Whether the child is safe at this moment, and who is with them.',
        'Which district the child is in, so that the right local bodies can be reached.',
        'Whether a trusted adult is available.',
      ],
      steps: [
        { who: 'Any adult', what: 'Call 112. Say where the child is and that the child is in danger. Stay on the line if you can and follow the instructions you are given.' },
        { who: 'Any adult', what: 'If you can do so safely, move the child to a safe place with a trusted adult. Do not confront anyone who may be a danger.' },
        { who: 'A trusted adult with the child', what: 'Call Childline 1098 so that the child protection system can help with care, medical needs and the Child Welfare Committee.' },
        { who: 'A trusted adult', what: 'Ask the person who attends for the name, number and any reference for the report, and keep it.' },
      ],
      evidence: CHILD_CENTRED_EVIDENCE,
      escalation: URGENT_ESCALATION,
      uncertainty:
        'This guide cannot assess danger and cannot send help. It only points to emergency numbers, which can change. ' + MANDATORY,
    },
    'work-child-labour': {
      type: 'result',
      title: 'A child is working in a way that may not suit their age',
      summary:
        'Article 24 forbids employing a child below fourteen in a factory, a mine or other hazardous employment, and separate Acts deal with other work by children and adolescents. A report is meant to open a route to support for the child, for example with school, and the child is not the one being blamed.',
      provisions: [ART_24, CHILD_LABOUR_ACT, ART_21A, JJ_ACT, ART_39],
      unknowns: [
        'The child\'s age, as far as you know it.',
        'The kind of work and whether it may be hazardous.',
        'Whether the child is going to school.',
        'The district, and which labour or child protection officers are responsible.',
      ],
      steps: [
        { who: 'A trusted adult or helper', what: 'Contact Childline 1098 or the district labour office and say what you know in a few neutral words: the place, the kind of work and the approximate age. You can ask how to report without giving your own name.', documents: ['The address or place of work', 'Dates or times, if you know them'] },
        { who: 'The district Child Welfare Committee or Child Protection Unit', what: 'Ask whether they will assess the child\'s needs, including schooling and the support the family may need.' },
        { who: 'The block or district education officer', what: 'Ask how the child can be supported to enrol or return to school.' },
      ],
      evidence: CHILD_CENTRED_EVIDENCE,
      escalation: URGENT_ESCALATION,
      uncertainty:
        'Whether the work is lawful depends on the age, the kind of work and the current text of the Acts and State rules. This guide does not decide that, and it cannot promise any outcome for the child or the family.',
    },
    'work-forced': {
      type: 'result',
      title: 'A child who is not free to leave, not paid, or working to repay a debt',
      summary:
        'Article 23 forbids forced labour and trafficking, and Article 24 covers hazardous work by a child. Forced labour linked to a debt may also come under the Bonded Labour System (Abolition) Act, 1976. Treat this as a protection matter first. Do not confront the employer.',
      provisions: [
        ART_23,
        ART_24,
        { ref: 'Bonded Labour System (Abolition) Act, 1976', kind: 'statutory', why: 'The Act abolishes the bonded labour system and sets out the role of the District Magistrate and authorities in enforcing it. It may be relevant if forced work is linked to a debt or advance.', limits: 'Whether a situation is bonded labour in law depends on detailed facts, and the process has separate stages. Check the current text and State rules.' },
        CHILD_LABOUR_ACT,
        ITPA,
        JJ_ACT,
      ],
      unknowns: [
        'The child\'s age as far as you know it.',
        'Whether the child can leave or contact their family.',
        'Whether a debt or advance is involved.',
        'The district and the responsible officers.',
      ],
      steps: [
        { who: 'A trusted adult or helper', what: 'Call Childline 1098, or 112 if the child is in danger now, and say that a child may be held or forced to work. Give the place and what you know in a few neutral words.', documents: ['The address or place', 'Dates and times, if you know them'] },
        { who: 'The district authorities, through Childline or the police', what: 'Ask for the matter to be taken up by the district child protection system, the district labour office and the police. Ask for a reference number.' },
        { who: 'The District Legal Services Authority', what: 'Ask about legal aid for the child and family. The national legal services helpline is 15100, but numbers can change.' },
      ],
      evidence: CHILD_CENTRED_EVIDENCE.concat(['Do not try to take the child away yourself, which could put the child and you at more risk.']),
      escalation: URGENT_ESCALATION,
      uncertainty:
        'Whether a situation is forced labour, bonded labour or trafficking in law depends on detailed facts that only the authorities and the courts can decide. This guide cannot say, and it cannot promise any outcome, support or compensation for the child. ' + MANDATORY,
    },
    trafficking: {
      type: 'result',
      title: 'A child who may have been taken, moved, sold or held against their will',
      summary:
        'Article 23 forbids trafficking in human beings. If a child may be in this situation, the first step is to contact the police and the child protection system, not to look for the child or the people involved yourself.',
      provisions: [ART_23, ART_21, ITPA, JJ_ACT],
      unknowns: [
        'Whether the child is safe and where they are now.',
        'The child\'s age as far as you know it.',
        'Where the child was last known to be, and the district.',
        'Whether a family member has already reported the matter.',
      ],
      steps: [
        { who: 'Any adult', what: 'Call 112 if the child may be in danger now. Otherwise call Childline 1098 and say that a child may have been trafficked or held. Give the place and what you know in a few neutral words.', documents: ['Last known place and time', 'A recent description or the child\'s age group, shared only with the police or the helpline'] },
        { who: 'The family, if involved', what: 'Ask the police station or the district anti-trafficking arrangements to record the report and ask for a receipt or reference number.' },
        { who: 'The district Child Welfare Committee', what: 'Ask, through Childline or the district child protection unit, how they will take up the child\'s care once the child is found.' },
        { who: 'The District Legal Services Authority', what: 'Ask about free legal services for the family or the child.' },
      ],
      evidence: CHILD_CENTRED_EVIDENCE.concat(['Do not try to find or approach people who may be involved, and do not post a missing child\'s details publicly unless the police advise you to.']),
      escalation: URGENT_ESCALATION,
      uncertainty:
        'This guide cannot tell whether a child was trafficked, and cannot promise a search or an outcome. Who acts in your district, and how, differs. ' + MANDATORY,
    },
    'harm-home': {
      type: 'result',
      title: 'A child may be harmed by someone they live with or depend on',
      summary:
        'Children have a right to safety and dignity. Child protection bodies exist so that a child who may not be safe at home can be assessed and supported, and a Child Welfare Committee can decide on care and protection. A trusted adult does not need to be sure before asking for help.',
      provisions: [ART_21, JJ_ACT, POCSO, ART_39],
      unknowns: [
        'Whether the child is safe now, and whether a safe adult is nearby.',
        'The child\'s age as far as you know it.',
        'The district, and which child protection bodies serve it.',
      ],
      steps: [
        { who: 'A trusted adult', what: 'Call 112 if the child is in danger now. Otherwise call Childline 1098 and say you are worried about a child\'s safety. You can ask how to give the information without giving more detail than needed.' },
        { who: 'The district Child Protection Unit or the Child Welfare Committee', what: 'Ask how a concern about a child at home is assessed and how the child\'s safety is kept in mind. Ask for a reference number.' },
        { who: 'A doctor or school counsellor the child already trusts', what: 'If appropriate, ask for support for the child that does not require the child to retell what happened.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether a reporting duty applies to you, and about legal support for the child.' },
      ],
      evidence: CHILD_CENTRED_EVIDENCE,
      escalation: URGENT_ESCALATION,
      letter: {
        title: 'Short note for a helpline or the Child Welfare Committee (your own copy; fill in the blanks; keep it private)',
        paragraphs: [
          'To: [CHILDLINE, THE CHILD WELFARE COMMITTEE OR THE DISTRICT CHILD PROTECTION UNIT]',
          'Date: [DATE]',
          'I am a [RELATIONSHIP TO THE CHILD, FOR EXAMPLE TEACHER, NEIGHBOUR, RELATIVE] and I am concerned about the safety of a child in the age group [AGE GROUP] in [DISTRICT AND AREA].',
          'What I have seen or been told, in a few neutral words: [SHORT DESCRIPTION WITHOUT GRAPHIC DETAIL]. I have not questioned the child about it.',
          'I would like to know what happens next, who is responsible, and whether there is anything more I should do or avoid doing. Please give me a reference number. I am available at [YOUR CONTACT DETAILS], and [I WOULD LIKE / I WOULD NOT LIKE] my name to be kept confidential as far as the law allows.',
        ],
      },
      uncertainty:
        'This guide cannot assess a child\'s safety and does not judge any adult. Who acts, how fast, and what happens next differ by district and by case. ' + MANDATORY,
    },
    'harm-outside': {
      type: 'result',
      title: 'A child may be harmed by someone outside the home, including online',
      summary:
        'If a child may have been harmed by someone at school, in the neighbourhood or online, the priority is the child\'s safety and calm support. Child protection bodies and the police can act, and a special Act deals with sexual offences against children in a child-friendly way.',
      provisions: [ART_21, POCSO, JJ_ACT, ART_39],
      unknowns: [
        'Whether the child is safe now and is in contact with the person.',
        'The child\'s age as far as you know it.',
        'Whether a school or institution is involved, and whether it has a child protection process.',
        'The district, and which bodies serve it.',
      ],
      steps: [
        { who: 'A trusted adult', what: 'Call 112 if the child is in danger now. Otherwise call Childline 1098 for advice on reporting and support. You can ask how to give the information without more detail than needed.' },
        { who: 'The school or institution, if involved', what: 'Ask in writing how it handles child protection concerns and who is responsible. Do not name the child outside the people who need to know.' },
        { who: 'The police or the district Child Protection Unit', what: 'Ask how a report is made in a child-friendly way and ask for a receipt or reference number.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether a reporting duty applies to you and what support the child can get.' },
      ],
      evidence: CHILD_CENTRED_EVIDENCE.concat(['If the harm may involve online content, do not forward, copy or share it. Note only where and when you came across it, and ask the police or Childline how to report it.']),
      escalation: URGENT_ESCALATION,
      uncertainty:
        'This guide cannot assess whether a child was harmed and does not judge anyone. Procedures differ by case and district. ' + MANDATORY,
    },
    'care-protection': {
      type: 'result',
      title: 'A child who seems alone, without care, or whose safety is uncertain',
      summary:
        'The Juvenile Justice Act provides for children in need of care and protection and for Child Welfare Committees. A child who seems alone or without a safe caregiver is best helped by Childline 1098 or the police, who can connect the child with the Committee. A note for your own copy is below.',
      provisions: [JJ_ACT, ART_21, ART_39],
      unknowns: [
        'Whether the child is safe now and whether they are hungry, unwell or in need of medical help.',
        'The child\'s age as far as you know it.',
        'Whether anyone is looking for the child.',
        'The district, and which bodies serve it.',
      ],
      steps: [
        { who: 'A trusted adult', what: 'Stay with the child in a safe public place if you can, and call 112 if the child is in danger or unwell. Otherwise call Childline 1098.' },
        { who: 'Childline, the police or the district Child Protection Unit', what: 'Say where the child is and what you know in a few neutral words. Ask for the child to be taken to the Child Welfare Committee or a child protection arrangement and for a reference number.' },
        { who: 'A trusted adult', what: 'Do not take the child home with you without telling the authorities. Ask the authority what you should do while you wait.' },
      ],
      evidence: CHILD_CENTRED_EVIDENCE,
      escalation: URGENT_ESCALATION,
      letter: {
        title: 'Short note for Childline, the police or the Child Welfare Committee (your own copy; fill in the blanks; keep it private)',
        paragraphs: [
          'To: [CHILDLINE, THE POLICE STATION OR THE CHILD WELFARE COMMITTEE]',
          'Date: [DATE] Time: [TIME]',
          'I am reporting a child who appears to be in the age group [AGE GROUP], found at [PLACE AND DISTRICT]. The child appears [WITHOUT A CAREGIVER / UNWELL / OTHER, IN FEW WORDS].',
          'I have not questioned the child about their experiences. I am staying with the child until [AN OFFICER / A HELPLINE REPRESENTATIVE] arrives, or until you tell me what to do.',
          'Please give me a reference number and tell me what happens next. I can be reached at [YOUR CONTACT DETAILS].',
        ],
      },
      uncertainty:
        'This guide cannot say what the Committee will decide, and it cannot promise a placement, schooling or any other support. ' + MANDATORY,
    },
    general: {
      type: 'result',
      title: 'Where to start when you are not sure',
      summary:
        'If you are worried about a child but do not know what to call it, you can still ask for help. A trusted adult does not need to be sure, to have proof, or to name anyone before calling a helpline.',
      provisions: [
        ART_21,
        JJ_ACT,
        { ref: 'Articles 21, 23 and 24 together', kind: 'fundamental', why: 'Article 21 protects life and personal liberty, Article 23 forbids trafficking and forced labour, and Article 24 forbids employing a child below fourteen in a factory, a mine or other hazardous employment. They cover different things, so which one is relevant depends on the facts.', limits: 'Fundamental Rights are mainly claimed against the State. The Acts named in the other routes carry the day-to-day work of protection.' },
      ],
      unknowns: [
        'Whether the child is safe at this moment.',
        'The child\'s age as far as you know it.',
        'The district and the bodies that serve it.',
      ],
      steps: [
        { who: 'A trusted adult', what: 'If the child is in danger, call 112. Otherwise call Childline 1098 and say you are worried and not sure what to call it.' },
        { who: 'The district Child Protection Unit or the Child Welfare Committee', what: 'Ask what they would need from you and how to share it safely. Ask for a reference number.' },
        { who: 'The District Legal Services Authority', what: 'Ask for free legal advice about your options. The national legal services helpline is 15100, but numbers can change.' },
      ],
      evidence: CHILD_CENTRED_EVIDENCE,
      escalation: URGENT_ESCALATION,
      uncertainty:
        'Without knowing the situation, this guide cannot say which route fits. A call to Childline can often settle that. ' + MANDATORY,
    },
  },
};
