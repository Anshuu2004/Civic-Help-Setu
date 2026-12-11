// Water Connection Journey: From Application to Leak Complaint (#2990).
// The utility "Lakeshore Water Board", the town "Rivermead" and every fee, step and timeline are
// invented. Real fees, steps and timelines are set by your own water utility or local body, so the
// game teaches the stages and the habits (receipts, written estimates, escalation), not numbers.
export default {
  slug: 'water-connection-journey',
  issue: 2990,
  title: 'Water Connection Journey: from application to leak complaint',
  summary:
    'Follow the invented household of Jayanti through the typical stages of a new piped water connection: application, inspection, estimate, payment receipt, installation, billing and meter reading, and a leak complaint. Fees and timelines are location-specific, so none are stated.',
  jurisdiction:
    'India. Water is supplied by municipal bodies, State boards or panchayats, and each sets its own application steps, fees and timelines. The invented Lakeshore Water Board here is only an example. Check your own utility.',
  fictional:
    'Jayanti, Kabir, Maya and Naveen are invented people. The Lakeshore Water Board, the town of Rivermead and every stage name used here are made up for practice. No fee or number in this game belongs to a real utility.',
  sources: [
    {
      label: 'Jal Jeevan Mission: Government of India programme for tap water in rural homes',
      url: 'https://jaljeevanmission.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'Ministry of Housing and Urban Affairs (urban water supply and local bodies)',
      url: 'https://mohua.gov.in/',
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
        'Jayanti has built a small house in the invented town of Rivermead and wants a new piped water connection from the invented "Lakeshore Water Board". Put the stages of the journey in the order they usually happen.',
      scenario: 'Practice case 1: the stages of a new connection. The names of the stages are invented and general.',
      steps: [
        { id: 'apply', text: 'Apply on the utility\'s official form or portal, and keep the acknowledgement' },
        { id: 'inspect', text: 'A site inspection by the utility to see where and how the pipe can be laid' },
        { id: 'estimate', text: 'Receive a written estimate of charges, and read what it covers' },
        { id: 'pay', text: 'Pay the amount at the official counter or portal, and keep the receipt' },
        { id: 'install', text: 'Installation of the connection and meter by the utility\'s own staff or its authorised contractor' },
      ],
      orderNote:
        'The stages, their names and the time each takes differ by utility and by town, and some utilities combine steps. Applying with an acknowledgement first and paying only against a written estimate is a safe habit anywhere.',
      why: 'Knowing the stages lets you notice when a step is missing, for example someone asking for payment before any estimate or receipt.',
    },
    {
      type: 'match',
      prompt:
        'The Rivermead checklist (invented) lists the papers below. Sort each into what Jayanti must show the office, and what is only helpful. Your own utility\'s list will be different.',
      scenario: 'Practice case 2: the application checklist. It is invented.',
      bins: [
        { id: 'ownership', label: 'Shows you may use this property' },
        { id: 'identity', label: 'Shows who is applying' },
        { id: 'extra', label: 'Helpful only in some cases' },
      ],
      items: [
        { id: 'sale', text: 'A copy of the sale deed or allotment letter for the house', bin: 'ownership', explain: 'The utility wants to know that the person applying has a right to use the property.' },
        { id: 'tax', text: 'A copy of a recent property tax receipt', bin: 'ownership', explain: 'It supports the address and use of the property, if the checklist asks for it.' },
        { id: 'photoid', text: 'A copy of a photo identity card of the applicant', bin: 'identity', explain: 'The utility needs to know the applicant is who they say they are.' },
        { id: 'noc', text: 'A no-objection letter from the building society (only for flats in a society)', bin: 'extra', explain: 'It matters only if the property is in a shared building. A single house may not need it.' },
      ],
      why: 'Checklists name the jobs that papers do. When you read your own utility\'s list, ask what each paper proves and whether it applies to you.',
    },
    {
      type: 'choose',
      prompt:
        'A man at the Rivermead office tells Jayanti, "Pay me Rs 5,000 cash now, no receipt, and your connection will be done this week." The written estimate she was given is lower, and it is payable at the counter. What should she do?',
      scenario: 'Practice case 3: a payment request outside the official process. The amount is invented.',
      options: [
        {
          id: 'pay',
          text: 'Pay him, since he says it will be quick.',
          explain: 'Cash with no receipt cannot be proved later, and it may be a bribe or a scam. It also puts the real application at risk.',
        },
        {
          id: 'half',
          text: 'Pay half to him and half at the counter.',
          explain: 'Splitting does not make it right. Any unofficial payment has the same problem.',
        },
        {
          id: 'stop',
          text: 'Give up on the connection.',
          explain: 'You do not have to give up. The official process is open to you, and a complaint route exists.',
        },
        {
          id: 'official',
          text: 'Decline to pay him, pay only the amount in the written estimate at the official counter or portal, take a receipt, and report the request to a senior officer or the official complaint channel.',
          explain: 'Right. Payments go through the official channel with a receipt, and a request for cash with no receipt is worth reporting.',
        },
      ],
      answer: 'official',
      why: 'Pay only against a written estimate, through the official channel, and always take a receipt. Report anyone asking for payment outside it.',
    },
    {
      type: 'choose',
      prompt:
        'Months after installation, Kabir\'s first bill from the invented Lakeshore Water Board looks far higher than usual. What should he check first?',
      scenario: 'Practice case 4: a bill that looks wrong.',
      options: [
        {
          id: 'read',
          text: 'Compare the meter reading printed on the bill with the actual meter, note the date, and check whether the bill is based on a reading or an estimate.',
          explain: 'Right. A bill can be wrong because of a wrong reading, an estimate or arrears. Checking the facts first helps you explain the problem.',
        },
        {
          id: 'pay-all',
          text: 'Pay it without looking, because the utility cannot be wrong.',
          explain: 'Errors happen. Looking at the bill is not rude, and you can pay while you ask, if the utility says so.',
        },
        {
          id: 'refuse',
          text: 'Refuse to pay anything and stop using the connection.',
          explain: 'A blanket refusal can lead to a disconnection or extra charges. Raise the query through the proper route.',
        },
        {
          id: 'meter',
          text: 'Open the meter and adjust it.',
          explain: 'Tampering with a meter is a serious offence. Ask the utility to test it instead.',
        },
      ],
      answer: 'read',
      why: 'Read the bill and the meter first. Most queries are solved by comparing the two and then asking the utility in writing.',
    },
    {
      type: 'order',
      prompt:
        'Kabir sees that the reading on his bill does not match what his meter shows, so he thinks the bill is wrong. Put the steps for raising the dispute in a sensible order.',
      scenario: 'Practice case 5: disputing a bill.',
      steps: [
        { id: 'photo', text: 'Take a dated photograph of the meter and write down the reading' },
        { id: 'compare', text: 'Compare it with the reading and the period printed on the bill and with earlier bills' },
        { id: 'raise', text: 'Raise the query with the billing office or the utility\'s official complaint channel, in writing, and ask for a receipt or complaint number' },
        { id: 'follow', text: 'Follow up using the complaint number if there is no reply in the time the utility states' },
        { id: 'escalate', text: 'If the issue stays open, write to the senior officer, and then use the State or central grievance portal' },
      ],
      orderNote:
        'Dispute steps, forms and time limits differ by utility. Keeping a dated record and the complaint number helps wherever you live.',
      why: 'A dated photograph and a written complaint number turn "my bill looks wrong" into something the utility can check and answer.',
    },
    {
      type: 'choose',
      prompt:
        'Maya notices water leaking from the utility\'s main pipe at the corner of her lane and flowing into the road. The pipe is not inside her house. Who should she tell?',
      scenario: 'Practice case 6: a leak on the public network.',
      options: [
        {
          id: 'dig',
          text: 'Dig up the road and fix it herself.',
          explain: 'Digging public roads is unsafe, and it is the utility\'s job.',
        },
        {
          id: 'utility',
          text: 'The water utility\'s official complaint channel, giving the exact place, landmark and time, and noting the complaint number.',
          explain: 'Right. The utility owns and repairs its network, and a clear location helps a crew find it quickly.',
        },
        {
          id: 'neighbour',
          text: 'Tell one neighbour and expect it to be fixed.',
          explain: 'A neighbour cannot repair a main. The utility needs to be told.',
        },
        {
          id: 'wait',
          text: 'Wait, because someone else must have reported it.',
          explain: 'Often nobody has. A short report with a place and time is quick to give.',
        },
      ],
      answer: 'utility',
      why: 'When the leak is on the public network, report it to the utility with a clear location and keep the complaint number. If it is inside your own property, repair that part yourself.',
    },
    {
      type: 'match',
      prompt:
        'Naveen has a water problem. Sort each situation into who is the first place to take it. The offices here are general; use the names in your own town.',
      scenario: 'Practice case 7: choosing the right place.',
      bins: [
        { id: 'utility', label: 'The water utility (customer care or ward office)' },
        { id: 'senior', label: 'The utility\'s senior officer or grievance officer' },
        { id: 'portal', label: 'The State or central grievance portal' },
      ],
      items: [
        { id: 'first', text: 'A leak in the road in front of his house, reported for the first time', bin: 'utility', explain: 'The first stop is the body that runs the network.' },
        { id: 'no-reply', text: 'The same leak was reported two weeks ago, with a complaint number, and nothing has been done', bin: 'senior', explain: 'Quote the earlier number and write to the senior officer. They can chase the team.' },
        { id: 'stuck', text: 'The senior officer replied, but the problem still stays after several reminders', bin: 'portal', explain: 'A grievance portal exists for matters that stay open. Include the dates and reference numbers from earlier steps.' },
      ],
      why: 'Start with the body that runs the service, then move up one step at a time, keeping the reference numbers. A written trail makes each step stronger.',
    },
  ],
};
