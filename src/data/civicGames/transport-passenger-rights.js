// Public Transport Passenger Rights and Complaint Route Game (#2992).
// The operator "Rivermead City Bus Service", the authority "Rivermead Transport Authority" and
// every route, person and incident are invented. The game gives no helpline numbers and promises
// no compensation: real complaint routes and any remedies are set by each operator and
// jurisdiction, so the lesson is how to collect evidence and find the right official channel.
export default {
  slug: 'transport-passenger-rights',
  issue: 2992,
  title: 'Passenger Complaint Routes: gather evidence, find the right office',
  summary:
    'Six branching-style cases about a missed trip, an accessibility barrier, an unsafe facility, lost property and an emergency show how a passenger works out who runs the service, what evidence helps, and which official channel to use. No helpline numbers or compensation are promised.',
  jurisdiction:
    'India. Bus, metro, rail and other transport are run by different operators under different authorities, and each has its own complaint channel and rules. The invented Rivermead operator here is only an example. Find the real channel for your own service.',
  fictional:
    'Anjali, Basheer, Chitra, Devendra and the Rivermead operator and authority are invented. No phone number, fee or compensation in this game is real, and the game does not give any. Look up your own operator\'s official complaint channel.',
  sources: [
    {
      label: 'Ministry of Road Transport and Highways',
      url: 'https://morth.nic.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'Parivahan: transport services portal of the Ministry of Road Transport and Highways',
      url: 'https://parivahan.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'CPGRAMS: central public grievance portal',
      url: 'https://pgportal.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'National Consumer Helpline: consumer grievance portal of the Government of India',
      url: 'https://consumerhelpline.gov.in/',
      checkedOn: '2026-12-10',
    },
  ],
  rounds: [
    {
      type: 'match',
      prompt:
        'Anjali waited 50 minutes for the invented "Route 14" bus of the Rivermead City Bus Service, and the trip never came. Sort the useful records she can gather under what each one helps to show.',
      scenario: 'Practice case 1: a missed trip. The route and times are invented.',
      bins: [
        { id: 'who', label: 'Which service and trip it was' },
        { id: 'when', label: 'When and where it happened' },
        { id: 'impact', label: 'What difference it made' },
      ],
      items: [
        { id: 'ticket', text: 'A ticket, pass or digital receipt for the route', bin: 'who', explain: 'It shows she was a passenger on that service. If she had no ticket yet, a note of the route number and stop works too.' },
        { id: 'stop', text: 'A note of the bus stop name and the scheduled time from the timetable', bin: 'when', explain: 'A named stop and a timetable time let the operator check its own records.' },
        { id: 'photo', text: 'A phone photo of the empty stop and the timetable board, with the time', bin: 'when', explain: 'A dated photograph supports your note, but photograph the board and the place, not other people\'s faces.' },
        { id: 'late', text: 'A short note that she arrived late for her appointment because of it', bin: 'impact', explain: 'It explains why the missed trip mattered. Do not expect any particular remedy, since that depends on the operator and the rules.' },
      ],
      why: 'A good complaint says which service, when and where, and what happened. Quiet, factual evidence is easier for an operator to check.',
    },
    {
      type: 'order',
      prompt:
        'Anjali wants to complain about the missed Route 14 trip. Put the steps in a sensible order.',
      scenario: 'Practice case 2: making a complaint. The steps are a general pattern. Your own operator will have its own process.',
      steps: [
        { id: 'record', text: 'Write down the route, stop, date, time and what happened while it is fresh' },
        { id: 'find', text: 'Find the operator\'s official complaint channel on its own website, its notice at the stop or on the ticket' },
        { id: 'file', text: 'Send the complaint through that channel with your facts and evidence, and ask for a complaint number' },
        { id: 'wait', text: 'Wait for the reply time the operator states, and keep the complaint number safe' },
        { id: 'esc', text: 'If there is no reply or the answer does not help, go to the next level: the operator\'s senior grievance officer, then the transport authority, then a grievance portal' },
      ],
      orderNote:
        'Operators, complaint channels, reply times and the next level up differ by place and mode of transport. Using the operator\'s own official channel first and then escalating is a common pattern.',
      why: 'The operator is usually the first place to complain. Escalation is a normal part of the process, and the complaint number is what ties each step together.',
    },
    {
      type: 'choose',
      prompt:
        'Basheer uses a wheelchair. At the invented Central Square stop, the bus ramp was broken, and the driver left without helping him board. Which is the best first step?',
      scenario: 'Practice case 3: an accessibility barrier.',
      options: [
        {
          id: 'silent',
          text: 'Say nothing, because nothing will change.',
          explain: 'A complaint is often how a problem gets fixed, and it helps the next passenger too.',
        },
        {
          id: 'report',
          text: 'Note the route, bus number, stop and time, then report it through the operator\'s official complaint channel, describing what was needed and what was missing. If there is no response, escalate to the transport authority.',
          explain: 'Right. A specific report lets the operator fix the ramp and review the case, and the authority is the next step if needed.',
        },
        {
          id: 'social',
          text: 'Only post online, and do not tell the operator.',
          explain: 'A post can raise attention, but the operator can only act on a complaint it receives through its own channel.',
        },
        {
          id: 'shout',
          text: 'Argue loudly with the other passengers at the stop.',
          explain: 'Other passengers cannot fix a ramp. Direct the complaint to the operator.',
        },
      ],
      answer: 'report',
      why: 'Accessibility problems are best reported with exact details through the operator\'s channel, and then escalated if nothing changes.',
    },
    {
      type: 'choose',
      prompt:
        'Chitra left a bag on the invented Route 14 bus. She has her ticket receipt. What should she do?',
      scenario: 'Practice case 4: lost property.',
      options: [
        {
          id: 'wait-week',
          text: 'Wait a week in case it turns up at her door.',
          explain: 'Things are most likely to be found early. Contact the operator now.',
        },
        {
          id: 'stranger',
          text: 'Pay a stranger at the stop who says he can get the bag back.',
          explain: 'A stranger asking for money may be a scam. Use the operator\'s official channel.',
        },
        {
          id: 'lost',
          text: 'Contact the operator\'s official lost property channel or the depot named by the operator as soon as possible. Give the route, the time, the seat area and a clear description of the bag, and ask for a reference.',
          explain: 'Right. Speed and a clear description help, and the operator holds found items.',
        },
        {
          id: 'neighbour',
          text: 'Go only to a neighbour and ask them to call.',
          explain: 'A neighbour cannot search the operator\'s records. Contact the operator, and the police if the item is valuable or identity papers are lost.',
        },
      ],
      answer: 'lost',
      why: 'Report quickly to the operator\'s official lost property channel with a clear description, and keep the reference number.',
    },
    {
      type: 'match',
      prompt:
        'Devendra waits at the invented "Lakeside Interchange" and notices several problems. Sort each into who the report should go to first. The offices are general, and you should find the real ones for your own town.',
      scenario: 'Practice case 5: unsafe facilities.',
      bins: [
        { id: 'operator', label: 'The operator of the service' },
        { id: 'authority', label: 'The transport authority or the local body that owns the facility' },
        { id: 'emergency', label: 'Emergency services right away' },
      ],
      items: [
        { id: 'light', text: 'A street light near the stop has not worked for weeks', bin: 'authority', explain: 'Street lighting and the stop structure are usually the local body\'s job, though it depends on the town. Check who owns it.' },
        { id: 'driver', text: 'A bus driver is using a phone while driving, and the bus number is visible', bin: 'operator', explain: 'The operator employs and trains the driver. Give the bus number, route, date and time.' },
        { id: 'fire', text: 'Smoke is coming from a parked bus and people are standing nearby', bin: 'emergency', explain: 'Danger to life comes first. Move away and contact the emergency services at once, then tell the operator afterwards.' },
        { id: 'broken', text: 'The bench at the stop has a broken, sharp edge', bin: 'authority', explain: 'The stop structure may belong to the local body or authority, or to the operator. Report to whichever you can identify, and ask them to pass it on.' },
      ],
      why: 'Match the report to the body that can act, and put danger to life first. If you are unsure who owns something, tell one office and ask them to pass it on.',
    },
    {
      type: 'choose',
      prompt:
        'After her complaint, Anjali gets a reply that just says, "Your issue is noted," with no answer and no number to quote. What should she do?',
      scenario: 'Practice case 6: a reply that does not help.',
      options: [
        {
          id: 'drop',
          text: 'Drop it, because the operator has replied.',
          explain: 'A reply is not an answer. You can ask what action was taken.',
        },
        {
          id: 'threat',
          text: 'Send an angry message with threats.',
          explain: 'Threats weaken your case. Stay factual and polite.',
        },
        {
          id: 'refund-demand',
          text: 'Demand a large sum of money in compensation straight away.',
          explain: 'Any remedy depends on the operator\'s rules and the law for your place. Ask what applies instead of demanding a figure.',
        },
        {
          id: 'esc',
          text: 'Reply politely quoting her earlier complaint number and date, ask what action was taken, and if that gets no answer, escalate to the senior grievance officer, then the transport authority, then a grievance portal.',
          explain: 'Right. A polite, dated follow-up and then a move up the ladder is the usual path.',
        },
      ],
      answer: 'esc',
      why: 'Keep the trail: quote the earlier complaint, ask a clear question, and escalate step by step through the official ladder.',
    },
    {
      type: 'order',
      prompt:
        'Put these steps in order for what a passenger can do at the moment of a problem on a journey, and straight after it.',
      scenario: 'Practice case 7: on the journey.',
      steps: [
        { id: 'safe', text: 'Make sure you and others are safe first, and call emergency services if there is danger' },
        { id: 'note', text: 'Note the vehicle number, route, time and place' },
        { id: 'evidence', text: 'Take photos or notes of the problem, without putting yourself or others at risk' },
        { id: 'keep', text: 'Keep your ticket, pass or receipt' },
        { id: 'report', text: 'Report it through the operator\'s official complaint channel as soon as you can' },
      ],
      orderNote:
        'Emergency numbers, complaint channels and rules differ by place and operator. Safety first, evidence next and the official channel last is a sensible order anywhere.',
      why: 'Safety always comes before evidence. After that, facts noted while fresh make a complaint easy to check.',
    },
  ],
};
