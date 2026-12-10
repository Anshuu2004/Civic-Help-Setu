// RTI Detective (#2979). The game does not file anything. It teaches how to turn a vague question into a request
// for records. It states only what the RTI Act, 2005 itself sets out, and sends the player to the official RTI
// portal and rules for fees, which differ between the Centre and each State.
export default {
  slug: 'rti-detective',
  issue: 2979,
  title: 'RTI Detective: find the right public information request',
  summary:
    'Seven cases teach you to turn a vague complaint into a request for records, find the right public authority, pick an information period, avoid questions that only ask for opinions, and know what happens next if the request is transferred or refused. No request is filed.',
  jurisdiction: 'India. The Right to Information Act, 2005 applies across India, but fees, forms and portals differ between the Centre and each State.',
  fictional: 'Rani, Kabir, Tanvi and the offices here are invented. This game files nothing and gives no advice on a real request. Check the official RTI portal or your State\'s rules before you apply.',
  sources: [
    { label: 'RTI Online: central RTI portal', url: 'https://rtionline.gov.in/', checkedOn: '2026-12-10' },
    { label: 'India Code: the Right to Information Act, 2005', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
    { label: 'Department of Personnel and Training (nodal department for RTI)', url: 'https://dopt.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'choose',
      prompt: 'Rani wants to know why a drain near her home was never repaired. Which request is best framed for the RTI Act?',
      scenario: 'Case 1: turn a question into a request for records.',
      options: [
        { id: 'records', text: 'Please give copies of the complaint register entries, inspection notes and work orders for the drain at the named location, for the period from the first complaint date to the date of this request.', explain: 'Right. It asks for records that exist, names a place, and gives a period.' },
        { id: 'why', text: 'Why has no one repaired my drain?', explain: 'A "why" question asks for an explanation. The Act gives access to information held on record, and the officer is not required to explain or justify.' },
        { id: 'vague', text: 'Tell me everything about drains in my city.', explain: 'It is too broad and does not name a record, a place or a period.' },
        { id: 'opinion', text: 'Do you think the engineer was careless?', explain: 'It asks for an opinion. A request should ask for records, not views.' },
      ],
      answer: 'records',
      why: 'Ask for records that exist: registers, notes, orders, reports. Name the place and the period.',
    },
    {
      type: 'match',
      prompt: 'Sort each wording: is it a request for records, or is it something else?',
      scenario: 'Case 2: spot the opinion or explanation.',
      bins: [
        { id: 'records', label: 'Asks for records' },
        { id: 'other', label: 'Asks for an opinion, an explanation or a hypothetical' },
      ],
      items: [
        { id: 'a', text: 'Copy of the inspection report of the school building, dated within the last year', bin: 'records', explain: 'It names a record and a period.' },
        { id: 'b', text: 'Why was my application delayed?', bin: 'other', explain: 'It asks for a reason. You can ask for the file notings on your application instead.' },
        { id: 'c', text: 'What would happen if the road were widened?', bin: 'other', explain: 'A hypothetical is not held as a record.' },
        { id: 'd', text: 'Copy of the file notings on my application number 123 (an invented number)', bin: 'records', explain: 'File notings are records, so this asks for something held.' },
      ],
      why: 'RTI is about access to records held by a public authority. Turn "why" into "show me the records on".',
    },
    {
      type: 'match',
      prompt: 'Which public authority should each request go to?',
      scenario: 'Case 3: find the public authority.',
      bins: [
        { id: 'city', label: 'The municipal body of the city' },
        { id: 'state', label: 'A State government department' },
        { id: 'centre', label: 'A central government ministry or department' },
      ],
      items: [
        { id: 'a', text: 'Records of garbage contract payments for Rani\'s ward (invented city)', bin: 'city', explain: 'Local sanitation is run by the municipal body.' },
        { id: 'b', text: 'Records of a State social welfare pension list for a district', bin: 'state', explain: 'State pension schemes are handled by the State department. The scheme\'s own rules say who runs it.' },
        { id: 'c', text: 'Records of a central ministry\'s scheme guidelines', bin: 'centre', explain: 'Central schemes are handled by the central ministry that owns them.' },
      ],
      why: 'Send the request to the authority that holds the records. If you are unsure, the transfer rule below helps, but guessing well saves time.',
    },
    {
      type: 'choose',
      prompt: 'Kabir asks for "all road repair records". What can he do to make it a better request?',
      scenario: 'Case 4: choose the information period.',
      options: [
        { id: 'period', text: 'Name the road, name the type of record, and give a start and end date.', explain: 'Right. A defined scope is easier to answer and harder to refuse as too broad.' },
        { id: 'more', text: 'Ask for everything since the city began.', explain: 'Very wide requests are slow and may be refused as too broad or voluminous.' },
        { id: 'nothing', text: 'Leave the period blank, so it will cover everything.', explain: 'A blank period invites a vague reply.' },
        { id: 'one', text: 'Ask the officer to choose the period.', explain: 'The request is yours, and the officer is not there to complete it for you.' },
      ],
      answer: 'period',
      why: 'A place, a record type and a period make a strong request.',
    },
    {
      type: 'choose',
      prompt: 'Tanvi\'s request went to an office that does not hold the records. What does the Act provide for?',
      scenario: 'Case 5: transfer.',
      options: [
        { id: 'transfer', text: 'The Act provides for the request to be transferred to the authority that holds the records, and for the applicant to be told of the transfer.', explain: 'Right. Check the Act for the exact time limit, because the transfer is done in a short fixed time.' },
        { id: 'reject', text: 'The office can simply throw the request away.', explain: 'The Act sets out a transfer route.' },
        { id: 'fee', text: 'The applicant must pay again from scratch to the new office, with no explanation.', explain: 'This is not what the transfer provision describes. Check the rules on fees.' },
        { id: 'court', text: 'The applicant must go to court.', explain: 'Court is not the first step. The Act has its own route.' },
      ],
      answer: 'transfer',
      why: 'A transfer is a normal part of RTI. Keep the receipt and note the dates.',
    },
    {
      type: 'order',
      prompt: 'Put the usual steps of a request in order, from a vague complaint to a possible second appeal.',
      scenario: 'Case 6: the whole path.',
      steps: [
        { id: 'frame', text: 'Turn the complaint into a request for specific records, with a place and period' },
        { id: 'send', text: 'Send it to the Public Information Officer of the right authority and keep the receipt' },
        { id: 'reply', text: 'Read the reply, which may give the records, refuse some under an exemption, or transfer the request' },
        { id: 'first', text: 'If unsatisfied, file a first appeal with the First Appellate Authority' },
        { id: 'second', text: 'If still unsatisfied, file a second appeal with the Information Commission' },
      ],
      orderNote: 'Time limits for each step are set in the Act and the rules, and they and the fees differ between the Centre and States. Check the rules of the authority you are writing to.',
      why: 'Each step has its own time limit, so notes of dates matter more than anything else.',
    },
    {
      type: 'choose',
      prompt: 'Rani\'s reply refuses part of her request, citing an exemption. How should she read it?',
      scenario: 'Case 7: exemptions and uncertainty.',
      options: [
        { id: 'read', text: 'The Act does list exemptions, such as information whose disclosure would harm certain interests, and an officer has to give the reason. If she disagrees, she can use the appeal route.', explain: 'Right. Exemptions exist and so does the appeal. Whether a given exemption applies depends on the facts.' },
        { id: 'none', text: 'There are no exemptions, so the refusal is always wrong.', explain: 'The Act does have exemptions.' },
        { id: 'all', text: 'Any refusal is final.', explain: 'Refusals can be appealed.' },
        { id: 'fee', text: 'A refusal means she should pay a fee to get it reversed.', explain: 'The appeal route is set in the Act and the rules. Check them for any fee.' },
      ],
      answer: 'read',
      why: 'Neither "everything must be given" nor "nothing can be asked" is true. Read the reason, keep the dates and use the appeal if you disagree.',
    },
  ],
};
