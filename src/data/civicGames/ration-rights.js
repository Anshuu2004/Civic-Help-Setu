// Know Your Ration Rights (#2980).
// Quantities, shop rules and offices below are INVENTED illustrations. Real entitlements and
// the way a fair price shop works are set by each State food department, so the lesson is the
// habit of reading YOUR State's current list and keeping proof, not any real number.
export default {
  slug: 'ration-rights',
  issue: 2980,
  title: 'Know Your Ration Rights: a fair price shop practice game',
  summary:
    'Six invented monthly-distribution cases teach you to compare what you are entitled to with what you received, check the receipt, handle a machine or fingerprint problem, and take a complaint to the right place, without ever sharing a card number.',
  jurisdiction:
    'India. Ration cards and fair price shops are run by State food departments under a national food security law, so entitlements, rates, shop rules and complaint contacts differ by State. All quantities here are invented illustrations, not current rules.',
  fictional:
    'Savitri, Rafiq, Gurmeet, Deepa and Anand are invented people. The Lakeside Fair Price Shop and the State of Sundarpur are made up. The quantities are examples only: read your own State list for the real ones.',
  sources: [
    {
      label: 'National Food Security Portal, Department of Food and Public Distribution (the national food security law and State links)',
      url: 'https://nfsa.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'CPGRAMS, the Government of India public grievance portal',
      url: 'https://pgportal.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'India Code, the official database of central laws (for the text of the food security law)',
      url: 'https://www.indiacode.nic.in/',
      checkedOn: '2026-12-10',
    },
  ],
  rounds: [
    {
      type: 'choose',
      prompt:
        'Savitri has a ration card in the invented State of Sundarpur. A neighbour tells her, "Our family gets 5 kg of grain a person, so you must too." Where should Savitri look for her own entitlement?',
      scenario: 'Practice case 1: finding out your own entitlement. The numbers here are invented.',
      options: [
        { id: 'state-list', text: 'On her own State food department notice or website, or by asking the food office, for the entitlement of her type of card.', explain: 'Right. Her State publishes what each type of card is entitled to, and the notice board at the shop usually shows it too.' },
        { id: 'neighbour', text: 'The neighbour is right, since they live on the same street.', explain: 'Entitlements depend on the type of card and the State list, so a neighbour may be in a different category.' },
        { id: 'shopkeeper-only', text: 'Only what the shopkeeper tells her on the day, since the shop knows best.', explain: 'The shopkeeper hands out stock, but the entitlement is set by the State. Compare what you hear with the official list.' },
        { id: 'social', text: 'A message forwarded on social media about the new quantity.', explain: 'Forwarded messages are often old, wrong or about another State. Use the official source.' },
      ],
      answer: 'state-list',
      why: 'Entitlements are State-aware and can change. Read the current official list for your card type, and treat any number from a neighbour or a message as a reason to check, not a fact.',
    },
    {
      type: 'match',
      prompt:
        'Rafiq returns from the invented Lakeside Fair Price Shop with grain and a slip. Sort each thing he can compare into what it tells him. The numbers in the example are invented.',
      scenario: 'Practice case 2: receipt and stock checks. Invented: the list says 5 measures a person, a family of three should get 15, the slip says 12 and the sack he saw weighed was marked 12.',
      bins: [
        { id: 'entitled', label: 'What he is entitled to' },
        { id: 'received', label: 'What he actually got' },
        { id: 'gap', label: 'A difference to raise politely' },
      ],
      items: [
        { id: 'list', text: 'The notice-board list for his card type shows 15 measures for three people', bin: 'entitled', explain: 'The official list is the starting point for what he should receive.' },
        { id: 'slip', text: 'The slip he was handed says 12 measures were issued', bin: 'received', explain: 'The slip records what the shop says it gave him.' },
        { id: 'weigh', text: 'The bag he carried home weighs about 12 measures when he weighs it at home', bin: 'received', explain: 'Checking at home is a good way to confirm what actually came out of the shop.' },
        { id: 'short', text: 'The list says 15, the slip and the bag say 12', bin: 'gap', explain: 'A shortfall between the list and what was issued is something to raise with the shop and then the food office if it is not corrected.' },
      ],
      why: 'Comparing three things, the official list, the receipt and the actual quantity, turns a feeling of being cheated into facts you can calmly report. Do not accuse anyone: describe the numbers.',
    },
    {
      type: 'choose',
      prompt:
        'Gurmeet\'s invented shop says, "The machine did not read your fingerprint, so no grain today." What is a sensible response?',
      scenario: 'Practice case 3: a machine or fingerprint failure.',
      options: [
        { id: 'leave', text: 'Leave and assume the month\'s ration is lost.', explain: 'Giving up silently can mean losing a month. Ask what the State allows when a machine fails.' },
        { id: 'argue', text: 'Argue loudly and try to take the stock yourself.', explain: 'This could cause trouble for you. Stay calm and use the proper route.' },
        { id: 'pay', text: 'Offer an extra payment so the shop will skip the machine.', explain: 'Paying extra is not the answer and may be a wrong act in itself. Ask the official route instead.' },
        { id: 'alternatives', text: 'Ask politely whether the State allows another way to verify when the machine fails, try again or another day, and ask the shop to note the failed attempt. If he is still refused, report it to the food office.', explain: 'Right. States set their own alternatives. Asking, noting the attempt and escalating keeps his entitlement on record.' },
      ],
      answer: 'alternatives',
      why: 'The rules for a failed fingerprint or network differ by State, so ask what your State allows. Note the date and time of the failed visit, because that note helps any complaint.',
    },
    {
      type: 'order',
      prompt:
        'Deepa found that her invented shop issued less than the list shows, and the shopkeeper did not fix it. Put her steps in a sensible order.',
      scenario: 'Practice case 4: taking a quantity problem forward.',
      steps: [
        { id: 'note', text: 'Write down the date, the quantity on the list, the quantity on the slip and what she received' },
        { id: 'ask-shop', text: 'Politely ask the shop to correct the shortfall and say what the notice board shows' },
        { id: 'office', text: 'If it is not fixed, take the note to the local food office or the grievance contact shown on the notice board or the State site' },
        { id: 'ack', text: 'Ask for an acknowledgement or complaint number and keep it safe' },
        { id: 'escalate', text: 'If there is no reply in the time the office states, use the next level the State names, and the national grievance portal if it fits' },
      ],
      orderNote:
        'The food law provides for grievance officers and State-level bodies, but names, contacts and timelines differ by State. Follow the order your State publishes.',
      why: 'Start with facts, try the simple fix, then move up one level at a time with something in writing. That keeps the complaint calm and easy to follow.',
    },
    {
      type: 'match',
      prompt:
        'Anand reads advice about the ration shop. Sort each action into whether it is a sound habit or one to avoid.',
      scenario: 'Practice case 5: keeping your own information safe. No card number is asked in this game.',
      bins: [
        { id: 'good', label: 'Sound habit' },
        { id: 'avoid', label: 'Avoid' },
      ],
      items: [
        { id: 'keep-slip', text: 'Keep each month\'s slip for a few months in a safe place', bin: 'good', explain: 'Slips are your proof of what was issued if a dispute comes later.' },
        { id: 'share-number', text: 'Post a photo of the ration card with the number on a group chat to ask for help', bin: 'avoid', explain: 'A card number and family details can be misused. Share them only with the official office.' },
        { id: 'notice', text: 'Read the entitlement notice on the shop board each month', bin: 'good', explain: 'Notices can change. Reading them yourself keeps you informed.' },
        { id: 'agent-otp', text: 'Tell a helper the code that arrives by message so he can fix the card', bin: 'avoid', explain: 'A one-time code is a key to your account. Do not share it with anyone.' },
        { id: 'ask-receipt', text: 'Ask politely for a receipt every time', bin: 'good', explain: 'A receipt is evidence and also makes the shop record the issue properly.' },
      ],
      why: 'Protect your card details and one-time codes, and keep your own paper trail. Both help if you ever need to complain.',
    },
    {
      type: 'choose',
      prompt:
        'A man says he is from "the ration department" and asks Savitri to pay 200 rupees to "update" her card so it does not get cancelled. What should she do?',
      scenario: 'Practice case 6: a possible scam. The amount is invented.',
      options: [
        { id: 'pay', text: 'Pay quickly so the card is safe.', explain: 'Pressure and a threat of cancellation is a common scam pattern. Do not pay.' },
        { id: 'verify', text: 'Do not pay or share details. Check with the local food office or the State food department site, and report the approach if it looks like a scam.', explain: 'Right. Real updates are announced through official channels, and you can confirm them directly with the office.' },
        { id: 'photo', text: 'Send a photo of the card so he can check it.', explain: 'This would hand over her card details to a stranger.' },
        { id: 'ignore-all', text: 'Stop using the ration shop altogether.', explain: 'Her entitlement is still hers. Only ignore the stranger, not the real service.' },
      ],
      answer: 'verify',
      why: 'Be careful with any request for money or details that comes with pressure or a threat. Verify any message or visit with the official office before paying or sharing anything.',
    },
  ],
};
