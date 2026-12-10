// Road Safety and Traffic Challan Appeal Learning Simulator (#2988).
// Every vehicle, person, challan and amount below is invented. No real fine, section or deadline
// is stated: the lesson is how to read a challan, check it on the official channel, and pay or
// contest it through the official route. Nothing here helps anyone avoid a lawful penalty.
export default {
  slug: 'road-safety-challan',
  issue: 2988,
  title: 'Road Safety Challan Check: read it, verify it, pay or contest it the proper way',
  summary:
    'Seven invented cases show how to read a challan card, check the details against your own vehicle and the day, verify it on the official e-challan site, and pay or contest it through the official route while keeping proof. No real fines are stated.',
  jurisdiction:
    'India. Traffic rules, fine amounts and the way to contest a challan differ by State and by the law in force, so the challan cards here are invented examples. Check the official channel for the current position.',
  fictional:
    'Anil, Bhavna, Chandan, Dolly and Esha are invented people. The vehicle numbers, challan numbers and amounts in this game are made up for practice and do not belong to anyone. Never type or share your own vehicle details in a practice game.',
  sources: [
    {
      label: 'e-Challan: official portal of the Ministry of Road Transport and Highways for traffic challans',
      url: 'https://echallan.parivahan.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'Parivahan: transport services portal of the Ministry of Road Transport and Highways',
      url: 'https://parivahan.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'Ministry of Road Transport and Highways',
      url: 'https://morth.nic.in/',
      checkedOn: '2026-12-10',
    },
  ],
  rounds: [
    {
      type: 'match',
      prompt:
        'Below is an invented challan card for the made-up vehicle "XX 00 YY 0000" issued by the invented "Hillside Traffic Cell". Put each part of the card under what it helps you check.',
      scenario: 'Practice case 1: reading a challan card. All values on it are made up.',
      bins: [
        { id: 'who', label: 'Is this my vehicle?' },
        { id: 'what', label: 'What am I accused of?' },
        { id: 'when', label: 'When, where and how was it recorded?' },
      ],
      items: [
        { id: 'plate', text: 'Vehicle registration number on the card', bin: 'who', explain: 'Compare every character with your own registration certificate. A single wrong digit can mean it is not yours.' },
        { id: 'type', text: 'Vehicle type written on the card (two-wheeler or car)', bin: 'who', explain: 'If the card says a car and yours is a scooter, the details do not fit and you should query it.' },
        { id: 'violation', text: 'Violation description and the legal provision named on the card', bin: 'what', explain: 'This says what you are being asked to answer for. Read it and note it down, so you can look it up on the official source.' },
        { id: 'place', text: 'Place and time of the offence', bin: 'when', explain: 'Check whether you or your vehicle could have been there at that time.' },
        { id: 'evidence', text: 'Whether a photograph, camera or an officer\'s note is shown as evidence', bin: 'when', explain: 'It tells you how it was recorded, and what you can ask to see.' },
      ],
      why: 'A challan is a record that can contain mistakes. Reading each part calmly tells you whether it is yours and what you are being asked to do.',
    },
    {
      type: 'choose',
      prompt:
        'Anil gets an SMS saying "Your vehicle has a pending challan. Pay now at this link to avoid a penalty". The link is not a gov.in address. What should he do?',
      scenario: 'Practice case 2: a message with a payment link. The sender and link are invented.',
      options: [
        {
          id: 'tap',
          text: 'Tap the link and pay quickly in case it is real.',
          explain: 'A rushed payment to the wrong site loses money and may leak card details.',
        },
        {
          id: 'official',
          text: 'Not tap the link. Type the official e-challan site address himself, or use the State transport department\'s own site, and look up the challan with his own vehicle details there.',
          explain: 'Right. Scammers copy challan messages. Going to the official site yourself is the safe way to check.',
        },
        {
          id: 'forward',
          text: 'Forward the link to family so they can warn each other, without checking it.',
          explain: 'Warning others is kind, but sharing an unchecked link can spread it. Check first, then share the warning.',
        },
        {
          id: 'otp',
          text: 'Reply with the OTP the page asks for, to prove it is him.',
          explain: 'An OTP is for you alone. Never share one with anyone who contacts you.',
        },
      ],
      answer: 'official',
      why: 'Use only the official channel. Reach it by typing the address yourself, never through a link in an unexpected message.',
    },
    {
      type: 'order',
      prompt:
        'Bhavna is sure the invented challan on her phone is for her own vehicle and the offence is correct. Put the steps for dealing with it in a sensible order.',
      scenario: 'Practice case 3: a genuine challan. The steps are a general pattern, not a legal procedure.',
      steps: [
        { id: 'read', text: 'Read the challan details and compare each one with your own papers' },
        { id: 'verify', text: 'Look the challan up on the official e-challan site or the State transport department site' },
        { id: 'pay', text: 'Pay through the official site or the office it names, by the date it states' },
        { id: 'receipt', text: 'Save the payment receipt and a screenshot of the status showing it as paid' },
        { id: 'recheck', text: 'Look the challan up again a little later and check that it shows as settled' },
      ],
      orderNote:
        'The way to pay, the time allowed and what happens if you miss it differ by State and by the law in force, so use the official channel for your challan. Verifying before you pay and keeping the receipt works anywhere.',
      why: 'Paying only after checking on the official site protects you from fake links, and the receipt is your proof if the record is slow to update.',
    },
    {
      type: 'choose',
      prompt:
        'Chandan looks at an invented challan for "XX 00 ZZ 1111", which is the number of his friend\'s car, not his. He owns a different vehicle. What is the sensible step?',
      scenario: 'Practice case 4: details that do not match.',
      options: [
        {
          id: 'pay-anyway',
          text: 'Pay it anyway to avoid the trouble.',
          explain: 'Paying for something that is not yours is a loss, and may mean the real mistake is never fixed.',
        },
        {
          id: 'ignore',
          text: 'Ignore it, since it is clearly a mistake.',
          explain: 'An unanswered challan can grow into a bigger problem. Use the official route to say it is not yours.',
        },
        {
          id: 'query',
          text: 'Check the details again on the official site, then use the contest or query route named there, with a copy of his own registration paper, and keep a record of what he submitted.',
          explain: 'Right. A mismatch is the kind of thing the official dispute route exists for, and a paper trail helps.',
        },
        {
          id: 'friend',
          text: 'Ask his friend to quietly pay it.',
          explain: 'It is not Chandan\'s challan to settle, and the friend may or may not be the one concerned. Use the official route instead of side arrangements.',
        },
      ],
      answer: 'query',
      why: 'If the details are wrong, say so through the official channel rather than ignoring or paying blindly, and keep what you sent.',
    },
    {
      type: 'match',
      prompt:
        'Dolly thinks the invented challan is unfair. Sort each item into what it is for. She will use the official contest route and does not want to evade anything.',
      scenario: 'Practice case 5: contesting properly.',
      bins: [
        { id: 'evidence', label: 'Evidence that supports her case' },
        { id: 'route', label: 'The proper route to contest' },
        { id: 'avoid', label: 'Not a proper way to deal with it' },
      ],
      items: [
        { id: 'photo', text: 'A time-stamped photograph showing her vehicle elsewhere at the time on the card', bin: 'evidence', explain: 'A record that shows it could not be her vehicle is useful evidence when you contest.' },
        { id: 'portal', text: 'Using the contest or grievance option shown on the official e-challan site or the office named on the card', bin: 'route', explain: 'This is the official way for the matter to be looked at fairly, and it gives you a reference to quote.' },
        { id: 'official', text: 'Writing to the office named on the card with copies of her papers, and keeping a receipt of the letter', bin: 'route', explain: 'A written, receipted request is a clear official step, and the receipt is your proof.' },
        { id: 'bribe', text: 'Offering money to a person at the roadside to make the challan go away', bin: 'avoid', explain: 'Bribing is an offence and never a route. It can add to your trouble. Use the official one.' },
        { id: 'edit', text: 'Changing the number on a photograph to fit her case', bin: 'avoid', explain: 'Altering evidence is a serious wrong. Only honest records belong in a dispute.' },
      ],
      why: 'Contesting is a right you can use, but only through the official route and with honest evidence. A fair process needs both.',
    },
    {
      type: 'choose',
      prompt:
        'Esha pays a challan on the official site and sees "payment successful". A week later, a friend says the challan still shows as pending on another website. What should she do?',
      scenario: 'Practice case 6: the record does not match the payment.',
      options: [
        {
          id: 'pay-again',
          text: 'Pay again on the other website.',
          explain: 'You could end up paying twice, and the other website may not be official.',
        },
        {
          id: 'delete',
          text: 'Delete the receipt to save phone space, since it was paid.',
          explain: 'Keep the proof until the record is clear. Deleting it removes your best evidence.',
        },
        {
          id: 'quiet',
          text: 'Do nothing and hope it corrects itself forever.',
          explain: 'Records sometimes lag. Check again, and follow up through the official channel if needed.',
        },
        {
          id: 'proof',
          text: 'Check the status on the official site, keep the receipt and the transaction details, and if it still shows pending, write to the office or use the official helpdesk or grievance option, quoting the receipt.',
          explain: 'Right. The official site is the main record, and the receipt is your proof.',
        },
      ],
      answer: 'proof',
      why: 'Keep your receipt and transaction details. If the record and your payment do not match, the official channel is where to take it.',
    },
    {
      type: 'order',
      prompt:
        'Put these ideas about road safety in the order of a short habit that keeps challans and accidents away.',
      scenario: 'Practice case 7: prevention. This is about habit, not about any particular rule.',
      steps: [
        { id: 'learn', text: 'Learn the current road rules for your State from the official transport department' },
        { id: 'docs', text: 'Keep your vehicle papers and licence in order and renewed before they lapse' },
        { id: 'drive', text: 'Follow the signals, speed limits and lane rules each time you drive or ride' },
        { id: 'safety', text: 'Use the safety gear the rules require, such as helmets and seat belts, for everyone in the vehicle' },
        { id: 'check', text: 'If you do receive a challan, verify it on the official channel before you act' },
      ],
      orderNote:
        'Rules and penalties differ by State and change over time. This order is only a habit loop, so check the official source for what applies to you.',
      why: 'The best way to avoid a challan is to follow the rules, and the real aim of those rules is safety for everyone on the road.',
    },
  ],
};
