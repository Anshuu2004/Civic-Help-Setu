// School Admission Rights: Parent and Guardian Scenario Game (#2987).
// Every family, school and office below is invented. The game teaches habits (prepare early, ask
// for the school's written reason, keep receipts, use the grievance route). It does not give legal
// conclusions: admission rules are made by each State and differ.
export default {
  slug: 'school-admission-rights',
  issue: 2987,
  title: 'School Admission Rights: prepare, ask, keep proof, escalate',
  summary:
    'Six invented family cases show how to prepare papers for a school admission, what to do when a school says no or asks for something that worries you, why receipts matter, and which grievance route to use. It is practice, not legal advice.',
  jurisdiction:
    'India. The Right to Education law covers free and compulsory education for children aged 6 to 14, and each State makes its own rules on how admission works, so the cases here are invented examples. This is not legal advice.',
  fictional:
    'Rekha, Farhan, Gurpreet, Lalitha, Mohan and the schools in these cases are invented, and the offices and forms are made up for practice. No child details are asked for in this game. Read your own State rules before you act.',
  sources: [
    {
      label: 'Department of School Education and Literacy, Ministry of Education',
      url: 'https://www.education.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'India Code: central laws in full text (look for the Right of Children to Free and Compulsory Education Act)',
      url: 'https://www.indiacode.nic.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'National Commission for Protection of Child Rights',
      url: 'https://ncpcr.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'CPGRAMS: central public grievance portal',
      url: 'https://pgportal.gov.in/',
      checkedOn: '2026-12-10',
    },
  ],
  rounds: [
    {
      type: 'order',
      prompt:
        'Rekha wants to admit her son to Class 1 at the invented "Maple Grove Primary School" next session. Put her preparation steps in a sensible order.',
      scenario: 'Practice case 1: preparing early. The school and the steps are invented.',
      steps: [
        { id: 'read', text: 'Find the admission notice from the school or the State education department and read the dates and the list of papers' },
        { id: 'list', text: 'Tick off which papers you already have and which are missing' },
        { id: 'fix', text: 'For a missing paper, ask the issuing office how to get it, and ask the school what it accepts instead' },
        { id: 'copy', text: 'Make photocopies and keep the originals safe at home' },
        { id: 'submit', text: 'Apply before the last date and keep the receipt or acknowledgement' },
      ],
      orderNote:
        'Admission dates, forms and the way places are given differ by State and by school type, so follow your own State notice. Reading the notice first and keeping the receipt last is a safe habit anywhere.',
      why: 'Most admission trouble starts with a missed date or a missing paper. Starting from the official notice gives you time to fix things.',
    },
    {
      type: 'choose',
      prompt:
        'Farhan\'s daughter is six. The family has no birth certificate yet, and the invented "Sunrise Public School" clerk says "no certificate, no form". What is a sensible first move?',
      scenario: 'Practice case 2: a missing age paper at the school counter.',
      options: [
        {
          id: 'ask-alt',
          text: 'Ask the school in writing which other age papers it accepts under the State rules, and start the birth certificate application with the registrar at the same time.',
          explain: 'Right. States usually name other age papers, and the registrar can issue the certificate. Doing both saves time.',
        },
        {
          id: 'leave',
          text: 'Go home and wait a year until the certificate arrives.',
          explain: 'Waiting costs the child a year. Ask what else is accepted and apply for the certificate at once.',
        },
        {
          id: 'fake',
          text: 'Get a certificate made by a stranger who offers "same day, no questions".',
          explain: 'A made-up paper is a fraud and could harm the child\'s record for years. Only the registrar issues the real one.',
        },
        {
          id: 'change-age',
          text: 'Tell the school the child is a different age so the papers match.',
          explain: 'Giving a wrong age creates a bigger problem later. Use the real date of birth.',
        },
      ],
      answer: 'ask-alt',
      why: 'Do not stop at the first "no". Ask for the school\'s rule on alternatives, and work on the missing paper at the same time. Never invent or alter papers.',
    },
    {
      type: 'match',
      prompt:
        'Gurpreet hears many things at the school gate. Sort each statement into what a parent should do with it. The pointers here are general; your State rules decide the details.',
      scenario: 'Practice case 3: gate-side talk about admission.',
      bins: [
        { id: 'verify', label: 'Check on the official channel before acting' },
        { id: 'raise', label: 'A possible barrier: ask for the reason in writing and use the grievance route' },
        { id: 'fine', label: 'A normal part of admission' },
      ],
      items: [
        {
          id: 'date',
          text: 'A neighbour says the application window closes next week',
          bin: 'verify',
          explain: 'Dates are set in the official admission notice. Check it rather than relying on word of mouth.',
        },
        {
          id: 'form',
          text: 'The school asks you to fill an application form and attach copies of the papers listed in its notice',
          bin: 'fine',
          explain: 'A form and a listed set of papers are an ordinary part of applying.',
        },
        {
          id: 'refuse',
          text: 'The office refuses to give you any receipt or reason when it turns your form away',
          bin: 'raise',
          explain: 'You can ask politely for the reason in writing. If it is still refused, a grievance route exists. This is not a legal conclusion, only a reason to ask.',
        },
        {
          id: 'agent',
          text: 'A person outside the school says they can get a place if you pay them in cash',
          bin: 'verify',
          explain: 'Admission goes through the school and the education department. Check with them, and do not hand over cash to a stranger.',
        },
      ],
      why: 'Some things need checking, some are ordinary, and some deserve a polite written question and a complaint route if the answer is no.',
    },
    {
      type: 'choose',
      prompt:
        'Lalitha reads that some private schools set aside a share of seats for children from weaker or disadvantaged groups under the Right to Education law. She wonders how that is different from the school\'s normal fee seats. What is the best way to find out what applies to her?',
      scenario: 'Practice case 4: reserved seats versus ordinary seats. The invented school is "Lotus Valley School".',
      options: [
        {
          id: 'school-only',
          text: 'Ask only the school clerk and accept whatever is said.',
          explain: 'A school may not know every State rule, or may explain it wrongly. Check the official notice too.',
        },
        {
          id: 'state',
          text: 'Read the State education department notice for the year and ask the department or the block education office how to apply and who is eligible.',
          explain: 'Right. The law sets the idea, and the State sets the process: who counts, which papers, how places are given, and the dates.',
        },
        {
          id: 'rumour',
          text: 'Follow a social media post that gives a list of papers.',
          explain: 'Posts can be old or from another State. Use the official notice for your State and year.',
        },
        {
          id: 'skip',
          text: 'Assume it does not apply and pay the ordinary fee.',
          explain: 'You might lose a place you are eligible for. Check before deciding.',
        },
      ],
      answer: 'state',
      why: 'A national law sets the idea, but each State decides the process and the dates. The State notice for the current year is the source to read.',
    },
    {
      type: 'choose',
      prompt:
        'A school asks six-year-old Mohan\'s family to bring him for an "interview and test" before it decides on admission to Class 1, and also asks for a large "donation" at the counter. The family is worried. What should they do?',
      scenario: 'Practice case 5: screening and payments. The invented school is "Crest Hill Academy".',
      options: [
        {
          id: 'pay',
          text: 'Pay in cash quickly so the place is not lost.',
          explain: 'Paying without a receipt leaves you with no proof. Ask for the demand in writing first.',
        },
        {
          id: 'argue',
          text: 'Shout at the clerk and leave without taking anything.',
          explain: 'Anger is understandable, but it leaves you without proof or a next step. Stay calm and ask in writing.',
        },
        {
          id: 'check',
          text: 'Read the State admission rules and the school\'s published notice on tests and fees, ask the school to put its demand in writing, and keep every paper. If it still seems wrong, raise it with the education department.',
          explain: 'Right. The Right to Education law restricts screening and certain payments for admission in the covered classes, but the details come from the State rules. Ask in writing and use the official route.',
        },
        {
          id: 'coach',
          text: 'Send the child to expensive coaching to prepare for the test.',
          explain: 'A young child should not be put under pressure before you know what is allowed. Check the rules first.',
        },
      ],
      answer: 'check',
      why: 'When something at the counter worries you, do not decide on the spot. Check the State rules, ask for the demand in writing, and use the official complaint route. This is not legal advice.',
    },
    {
      type: 'match',
      prompt:
        'Put each item from the invented "Maple Grove" admission folder under the right habit. This game never asks you to upload or type anything: these are habits for the real world.',
      scenario: 'Practice case 6: protecting a child\'s information and your proof.',
      bins: [
        { id: 'keep', label: 'Keep safe at home (originals)' },
        { id: 'give', label: 'Give a photocopy, and write the school name and date on it' },
        { id: 'proof', label: 'Ask for it and keep it as proof' },
      ],
      items: [
        {
          id: 'birth',
          text: 'The original birth certificate',
          bin: 'keep',
          explain: 'Show the original if the school needs to see it, but hand over a copy and take the original home.',
        },
        {
          id: 'copy-id',
          text: 'A photocopy of the parent\'s identity card',
          bin: 'give',
          explain: 'Writing "for admission, Maple Grove School, date" on a copy makes it harder to misuse elsewhere.',
        },
        {
          id: 'receipt',
          text: 'The receipt or acknowledgement for the application form',
          bin: 'proof',
          explain: 'It shows the date you applied and what you handed in, which helps if there is a dispute.',
        },
        {
          id: 'fee-slip',
          text: 'The receipt for any fee or payment you make to the school',
          bin: 'proof',
          explain: 'A payment without a receipt cannot be shown later. Ask for a receipt in every case.',
        },
        {
          id: 'photo',
          text: 'Extra photographs of the child',
          bin: 'give',
          explain: 'Give only what the notice asks for, and keep the rest. A child\'s photo and details are private.',
        },
      ],
      why: 'A child\'s details are private. Give copies, mark them, and keep receipts so you can show what happened.',
    },
    {
      type: 'order',
      prompt:
        'The invented "Crest Hill Academy" turned Gurpreet\'s application down and gave no reason. Put the steps in a sensible order for raising a concern.',
      scenario: 'Practice case 7: a refusal with no reason. The steps are a general pattern, not a legal procedure.',
      steps: [
        { id: 'ask', text: 'Ask the school politely for the reason in writing, and for a receipt of your application' },
        { id: 'rules', text: 'Read the State admission notice and rules for the point in question' },
        { id: 'write', text: 'If there is no satisfactory answer, write to the school head and the local education office, with copies of your papers attached' },
        { id: 'escalate', text: 'If it stays unresolved, use the State education department\'s grievance route, or the central grievance portal, and quote your earlier letters' },
        { id: 'notes', text: 'Keep a simple note of dates, names and what was said at each step' },
      ],
      orderNote:
        'Which office hears an admission complaint depends on your State and the type of school, so the exact route will differ. Asking for the reason in writing first, and keeping notes, helps everywhere.',
      why: 'A calm written trail turns a worry into something an official can act on. You can escalate if the first reply does not help.',
    },
  ],
};
