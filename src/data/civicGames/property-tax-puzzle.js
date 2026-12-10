// Property Tax Puzzle: Understand Your Assessment and Rebate (#2991).
// There is no universal formula for property tax. The invented town "Orchard Bay" below uses
// MADE-UP rates, categories, rebate windows and dates purely to practise reading a bill. Your own
// local body (municipality or panchayat) sets the real ones, and they change. Every calculation
// states its assumptions.
export default {
  slug: 'property-tax-puzzle',
  issue: 2991,
  title: 'Property Tax Puzzle: read your bill, check the pieces, know the objection route',
  summary:
    'Piece together an invented property tax bill from the town of Orchard Bay: assessment basis, usage category, arrears and rebate window. See how an invented calculation works with every assumption shown, and learn the steps for asking for a correction or filing an objection. All rates are made up.',
  jurisdiction:
    'India. Property tax is set by each municipality or panchayat under its State law. There is no one formula for the whole country. All rates, rebates and dates here are invented for practice. Read your own local body\'s rules and the effective dates.',
  fictional:
    'Ritu, Salim, Tara and Umesh are invented people, and Orchard Bay is an invented town. Every rate, rebate and date in this game is made up and effective only inside the game. Do not use them to plan your own tax.',
  sources: [
    {
      label: 'Ministry of Housing and Urban Affairs (urban local bodies and urban governance)',
      url: 'https://mohua.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'Ministry of Rural Development (rural local bodies and schemes)',
      url: 'https://rural.gov.in/',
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
      type: 'match',
      prompt:
        'Here is the invented Orchard Bay property tax bill for the made-up "House 12, Lane 3". Put each line of the bill under the question it answers.',
      scenario: 'Practice case 1: the pieces of a bill. Everything on it is invented.',
      bins: [
        { id: 'basis', label: 'How was the tax worked out?' },
        { id: 'category', label: 'How is the property classed?' },
        { id: 'due', label: 'What do I owe, and by when?' },
      ],
      items: [
        { id: 'area', text: 'Built-up area of the property in square metres', bin: 'basis', explain: 'Many local bodies use the size of the property as part of the assessment. Yours may use a different measure.' },
        { id: 'zone', text: 'The zone or locality factor used by the town', bin: 'basis', explain: 'Some local bodies set a factor by area. Whether yours does, and how, is in its own rules.' },
        { id: 'use', text: 'Usage: residential, commercial or mixed', bin: 'category', explain: 'The same house can be taxed differently depending on how it is used.' },
        { id: 'arrears', text: 'Arrears: unpaid amount from earlier years', bin: 'due', explain: 'Arrears are carried on the bill so you can see what remains unpaid from before.' },
        { id: 'last', text: 'Last date for payment with the rebate', bin: 'due', explain: 'A rebate window has an end date. Read it on the bill and in the local rules.' },
      ],
      why: 'A bill has parts: how it was worked out, how the property is classed, and what is due and when. Knowing the parts helps you spot which one looks wrong.',
    },
    {
      type: 'choose',
      prompt:
        'Ritu lives in a house that she uses only as her home. Her invented Orchard Bay bill shows the usage category as "commercial". What should she do?',
      scenario: 'Practice case 2: a wrong category.',
      options: [
        {
          id: 'correct',
          text: 'Check the usage on the bill against how she actually uses the house, then ask the local body, in writing, to correct the category, with the bill number and any proof that supports her case.',
          explain: 'Right. A wrong category changes the amount, so it is worth raising early, in writing and with the bill number.',
        },
        {
          id: 'pay',
          text: 'Pay and forget it, because the office knows best.',
          explain: 'Offices can make mistakes, and a wrong category may continue in future years. Raise it.',
        },
        {
          id: 'ignore',
          text: 'Ignore the bill until the office notices.',
          explain: 'Ignoring a bill can lead to arrears and penalties. Raise the query and keep the proof.',
        },
        {
          id: 'change',
          text: 'Change the category on the printed bill herself.',
          explain: 'Altering a bill is wrong. The local body is the one to correct its own record.',
        },
      ],
      answer: 'correct',
      why: 'If a detail on the bill is wrong, ask the local body in writing to fix it, with the bill number, and keep a receipt for your request.',
    },
    {
      type: 'choose',
      prompt:
        'Invented Orchard Bay rule for this game only: a 5% rebate applies if the whole amount is paid before 30 June. Salim\'s invented bill shows Rs 10,000 before the rebate. What is his amount if he pays on 15 June, and what assumption does that rely on?',
      scenario: 'Practice case 3: a made-up calculation. These numbers exist only in this game.',
      options: [
        {
          id: 'tenthousand',
          text: 'Rs 10,000, because rebates are never given.',
          explain: 'In this made-up town the rebate is given, and in the real world many local bodies have one. Check yours.',
        },
        {
          id: 'ninefive',
          text: 'Rs 9,500, assuming the made-up 5% rebate applies to the whole amount and nothing else is added.',
          explain: 'Right. 5% of 10,000 is 500, so 9,500. The answer depends on the assumption, and a real rebate depends on your own local body\'s rules.',
        },
        {
          id: 'nine',
          text: 'Rs 9,000, because rebates are always 10%.',
          explain: 'There is no one rebate. The made-up rule here says 5%, and real ones differ by town and year.',
        },
        {
          id: 'fivehundred',
          text: 'Rs 500, because that is the rebate amount.',
          explain: 'Rs 500 is the rebate, the amount saved. He still pays the rest.',
        },
      ],
      answer: 'ninefive',
      why: 'Every tax calculation hides assumptions: the rate, the date and what is included. Look for them on your own bill and in your local rules, since none of these numbers are real.',
    },
    {
      type: 'match',
      prompt:
        'Tara\'s invented Orchard Bay bill is made of the amounts below (all made up). Sort each into whether it adds to the amount due or reduces it, using the assumptions in the labels.',
      scenario: 'Practice case 4: arrears, rebate and the current tax. All amounts are invented.',
      bins: [
        { id: 'add', label: 'Adds to what I owe' },
        { id: 'reduce', label: 'Reduces what I owe' },
        { id: 'info', label: 'Information only: explains but does not change the amount' },
      ],
      items: [
        { id: 'current', text: 'Current year tax: Rs 8,000 (made up)', bin: 'add', explain: 'This is the main amount for the year.' },
        { id: 'arr', text: 'Arrears from last year: Rs 1,200 (made up)', bin: 'add', explain: 'Unpaid amounts from before are added to the amount due.' },
        { id: 'reb', text: 'Early payment rebate: Rs 400 (made up)', bin: 'reduce', explain: 'A rebate lowers the total if you pay inside the window.' },
        { id: 'ward', text: 'Ward number and property identification number', bin: 'info', explain: 'They identify the property. Check that they match your property, since a wrong one can mean a wrong bill.' },
        { id: 'date', text: 'Date the bill was printed', bin: 'info', explain: 'It tells you which period the bill covers, and when time limits may start.' },
      ],
      why: 'The total on a bill is the sum of parts that add and parts that reduce. Reading the parts one by one is how you find an error.',
    },
    {
      type: 'order',
      prompt:
        'Umesh believes the assessment on his invented Orchard Bay bill is too high. Put the steps for raising an objection in a sensible order.',
      scenario: 'Practice case 5: asking for a correction or filing an objection.',
      steps: [
        { id: 'read', text: 'Read the bill and the local body\'s notice for how and by when an objection can be made' },
        { id: 'gather', text: 'Gather your papers: the bill, your property documents, and any proof of the facts you dispute' },
        { id: 'write', text: 'Write the objection clearly, in the form or way the local body asks for, giving the bill number' },
        { id: 'submit', text: 'Submit it by the stated date at the official counter or portal, and keep the receipt or acknowledgement' },
        { id: 'next', text: 'If you are not satisfied with the decision, find out from the local body the appeal route and the time allowed' },
      ],
      orderNote:
        'The objection form, the time limits and the appeal authority differ by local body and State. Reading the notice first and getting a receipt are useful anywhere.',
      why: 'Objections have time limits. Reading the notice first and keeping a receipt protects your right to be heard.',
    },
    {
      type: 'choose',
      prompt:
        'A stranger phones Salim and says, "Your property tax is overdue. Give me your card number and OTP now to clear it and get a rebate." What is the safest response?',
      scenario: 'Practice case 6: a suspicious call. The caller is invented.',
      options: [
        {
          id: 'share',
          text: 'Share the details to avoid trouble.',
          explain: 'Sharing a card number and OTP lets the caller take money from your account.',
        },
        {
          id: 'partial',
          text: 'Give only the card number.',
          explain: 'That is still private financial information. Keep it to yourself.',
        },
        {
          id: 'official',
          text: 'Do not share anything. Hang up, then look up the dues on the local body\'s official website or counter and pay only there.',
          explain: 'Right. Official dues are checked and paid through the local body\'s own channel, and no one needs your OTP to give you a rebate.',
        },
        {
          id: 'argue',
          text: 'Stay on the line and argue for ten minutes.',
          explain: 'It is better to end the call. Staying gives the caller more chances to pressure you.',
        },
      ],
      answer: 'official',
      why: 'Use only the official channel to check and pay dues. Never share an OTP or card details with someone who contacts you.',
    },
    {
      type: 'order',
      prompt:
        'Put the steps in order for a yearly habit that keeps property tax simple. The town is invented, and the habit works anywhere.',
      scenario: 'Practice case 7: a yearly routine.',
      steps: [
        { id: 'find', text: 'When the new bill or notice arrives, check that your name, address and property number are right' },
        { id: 'compare', text: 'Compare the category and amounts with last year\'s bill and note any change' },
        { id: 'window', text: 'Find the rebate window and the last date from the local body\'s notice, and note them on a calendar' },
        { id: 'pay', text: 'Pay through the official channel by the date you chose, and save the receipt' },
        { id: 'file', text: 'Keep the receipt with the bill, so next year you can show what was paid' },
      ],
      orderNote:
        'Notice timings, rebate windows and payment channels differ by local body and change over time. Checking the notice every year is the habit that matters.',
      why: 'A short yearly routine means you catch mistakes early, and you do not miss a rebate window because you did not know when it ended.',
    },
  ],
};
