// Disability Access Audit Learning Game for Public Spaces (#3025). Scenarios are described in words so they
// work with a screen reader. The game teaches how to note a barrier, report it in writing and ask for a
// reasonable accommodation. It states NO measurements: slopes, widths and heights are in the Harmonised
// Guidelines and the standards, which the player is sent to. Claims about complaint bodies say "check the
// official page" because the route differs by State and by office.
export default {
  slug: 'disability-access-audit-game',
  issue: 3025,
  title: 'Disability Access Audit Learning Game for Public Spaces',
  summary:
    'Nine rounds describe barriers that persons with disabilities may meet in a public building: a ramp without a handrail, a tactile path blocked by a stall, an inaccessible toilet, signage that is hard to read, a high service counter and a website that cannot be used with a keyboard or screen reader. You practise noting the barrier, reporting it in writing, asking for a reasonable accommodation and finding where to complain.',
  jurisdiction:
    'India. The Rights of Persons with Disabilities Act, 2016 is a central law, but offices, grievance routes and State Commissioners differ by State. Exact measurements are in the Harmonised Guidelines and standards, which this game does not state.',
  fictional:
    'The Riverside Civic Centre, Asha, Imran, Tara and the other places and people are invented. Nothing here is legal advice, the game stores nothing and files nothing. For a real barrier, check the official pages and the office concerned.',
  sources: [
    { label: 'India Code: the Rights of Persons with Disabilities Act, 2016', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
    { label: 'Department of Empowerment of Persons with Disabilities: Act, guidelines and notices', url: 'https://disabilityaffairs.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Centralised Public Grievance Redress and Monitoring System (for central government offices)', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'choose',
      prompt: 'Imagine a ramp at the entrance of the invented Riverside Civic Centre. It looks steep, it has no handrail on either side, and a wheelchair user, Asha, finds it hard to use. What is the best first response?',
      scenario: 'Scenario 1: a ramp that looks too steep and has no handrail.',
      options: [
        { id: 'note', text: 'Note what the barrier is, where it is and when you saw it, then report it in writing to the office or its accessibility contact and ask what will be done.', explain: 'Right. A clear note and a written report give the office something to act on. The exact slope and handrail requirements are in the Harmonised Guidelines and standards, so you do not need to measure it yourself.' },
        { id: 'measure', text: 'Measure the ramp yourself and state the exact figure it should have.', explain: 'The exact figures are in the Harmonised Guidelines and standards, which are the place to check. This game states no measurements, and a rough measure may be wrong.' },
        { id: 'avoid', text: 'Say nothing and use another entrance next time.', explain: 'Using another entrance may help for the day, but the office cannot fix a barrier it does not know about.' },
        { id: 'blame', text: 'Post a complaint about a named staff member online.', explain: 'Report the barrier to the office rather than blaming one person. A written report to the office is more useful, and the office\'s grievance route is the next step.' },
      ],
      answer: 'note',
      why: 'Describe what you saw, where and when, and send it in writing to the office. For exact measurements, read the Harmonised Guidelines and standards on the official page.',
    },
    {
      type: 'match',
      prompt: 'Sort each barrier by the kind of access problem it creates.',
      scenario: 'Scenario 2: seven barriers in and around the invented Riverside Civic Centre, described in words.',
      bins: [
        { id: 'moving', label: 'Getting in and moving around' },
        { id: 'reading', label: 'Finding information and reading signs' },
        { id: 'using', label: 'Using a service or a website' },
      ],
      items: [
        { id: 'ramp', text: 'A ramp at the entrance that has no handrail', bin: 'moving', explain: 'It affects people who use a wheelchair, a walking aid or who need support when moving. Check the Harmonised Guidelines for the exact requirements.' },
        { id: 'tactile', text: 'A tactile path on the floor that is blocked by a stall', bin: 'moving', explain: 'A tactile path helps a person who is blind or has low vision to find the way. Blocking it takes that route away. Check the standards for how it should look.' },
        { id: 'toilet', text: 'A toilet whose door does not open fully for a wheelchair and has no support rails', bin: 'moving', explain: 'It affects whether a person can use the facility. The exact layout is set out in the Harmonised Guidelines.' },
        { id: 'contrast', text: 'A sign with pale grey letters on a white wall', bin: 'reading', explain: 'Low contrast makes the sign hard to read for a person with low vision. The standards set what is acceptable.' },
        { id: 'braille', text: 'A room sign with no tactile or Braille element', bin: 'reading', explain: 'A person who is blind cannot find the room from the sign alone. The standards say how signs should be made.' },
        { id: 'counter', text: 'A service counter that is too high for a wheelchair user to see over or write on', bin: 'using', explain: 'It affects whether the person can use the service. A request for a reasonable accommodation, such as a lower counter or help at a table, is one way forward.' },
        { id: 'website', text: 'A website form that cannot be used with a keyboard or a screen reader', bin: 'using', explain: 'A person who cannot use a mouse, or who uses a screen reader, cannot complete the service. Report it to the department\'s web or accessibility contact.' },
      ],
      why: 'Sorting a barrier helps you describe it. Each kind has its own place in the Harmonised Guidelines and standards for the exact details.',
    },
    {
      type: 'choose',
      prompt: 'A flower seller has set up a stall on the tactile path at the entrance of the invented Riverside Civic Centre. Tara, who is blind, reaches the stall with her cane and has to ask for help. What is a good way to report it?',
      scenario: 'Scenario 3: a tactile path blocked by a stall.',
      options: [
        { id: 'write', text: 'Write to the office or its accessibility contact saying where the path is, what is blocking it and when it was seen, and ask for the path to be kept clear.', explain: 'Right. The office that manages the space is the one that can act. Keep a copy and any acknowledgement.' },
        { id: 'shout', text: 'Confront the seller and demand that they leave.', explain: 'A calm written report to the office is a better route than a confrontation, and the office can then look into it.' },
        { id: 'cane', text: 'Decide the path does not matter, because Tara has a cane.', explain: 'A cane and a tactile path do different jobs. The path guides the way, and it should not be treated as optional.' },
        { id: 'nothing', text: 'Wait for someone else to report it.', explain: 'The office may not know. A short written note helps it find the problem.' },
      ],
      answer: 'write',
      why: 'Describe the barrier, its place and the time, and send it to the office that manages the space. Keep a copy.',
    },
    {
      type: 'choose',
      prompt: 'The accessible toilet in the invented Riverside Civic Centre has a narrow door that does not open fully, and there are no support rails inside. Imran, who uses a wheelchair, asks what to do. Which is a good step?',
      scenario: 'Scenario 4: an inaccessible toilet.',
      options: [
        { id: 'report', text: 'Report it in writing to the facility manager or accessibility contact with the place and what is missing, and ask what interim arrangement is available.', explain: 'Right. The office needs to know about the barrier, and an interim arrangement may help in the meantime. The exact layout is in the Harmonised Guidelines.' },
        { id: 'invent', text: 'Tell the office the exact width and height it must have.', explain: 'The exact figures are in the Harmonised Guidelines and standards, and this game does not state them. Point the office to those instead.' },
        { id: 'leave', text: 'Stop visiting the centre.', explain: 'People should be able to use public spaces. A written report is the first step towards a fix.' },
        { id: 'photo', text: 'Take photos of other visitors using the toilet without asking them.', explain: 'Do not photograph people without their consent. Describe the barrier in words, or photograph only the fixture.' },
      ],
      answer: 'report',
      why: 'A written report with the place and the missing features is useful. Ask also what arrangement is available while the fix is pending.',
    },
    {
      type: 'choose',
      prompt: 'The invented Riverside Civic Centre website has a form that cannot be completed with the keyboard alone, and a screen reader does not read the buttons. Tara wants to apply for a service. What is a good response?',
      scenario: 'Scenario 5: a website that cannot be used with a keyboard or screen reader.',
      options: [
        { id: 'contact', text: 'Write to the department\'s web or accessibility contact with the page, what did not work and the tool used, and ask for another way to apply while it is fixed.', explain: 'Right. Concrete details help the web team fix it, and an alternative way to apply keeps the service open to her. Technical standards for accessible sites are on the official pages, so check them.' },
        { id: 'friend', text: 'Ask a friend to do everything and never mention the problem.', explain: 'A friend can help in the meantime, but the department cannot fix a problem it has not heard about.' },
        { id: 'nothing', text: 'Accept that the service is not meant for her.', explain: 'Public services are meant to be usable by persons with disabilities. Ask for a way to apply and report the problem.' },
        { id: 'password', text: 'Share her login details with a stranger to finish the form.', explain: 'Do not share login details or personal information with a stranger. Ask the office for an alternative way to apply.' },
      ],
      answer: 'contact',
      why: 'A good report names the page, what failed and the tool used. Ask for another way to use the service while the page is fixed.',
    },
    {
      type: 'choose',
      prompt: 'At the invented Riverside Civic Centre the service counter is too high for Asha. What should she ask for?',
      scenario: 'Scenario 6: a request for reasonable accommodation.',
      options: [
        { id: 'accommodate', text: 'Ask the office, in person and then in writing, for a reasonable accommodation so she can use the service, such as being served at a lower table or with help, and keep a copy of the request.', explain: 'Right. The Rights of Persons with Disabilities Act, 2016 speaks of reasonable accommodation. What is reasonable depends on the office and the case, so say clearly what would help.' },
        { id: 'wait', text: 'Wait until the counter is replaced and come back next year.', explain: 'A reasonable accommodation can often be arranged while a longer fix is planned. Ask for it.' },
        { id: 'pay', text: 'Pay extra for someone to help.', explain: 'Ask the office for the accommodation first, and check the official page if you are asked for a payment.' },
        { id: 'demand', text: 'Demand the whole building be rebuilt immediately.', explain: 'A request for what would help her now is clearer and easier to act on. Larger changes can be raised separately.' },
      ],
      answer: 'accommodate',
      why: 'A request for a reasonable accommodation says what would help and by when, and is kept in writing. Check the Act on India Code for the exact wording.',
    },
    {
      type: 'order',
      prompt: 'Put the usual steps for reporting a barrier in order.',
      scenario: 'Scenario 7: from noticing a barrier to a complaint.',
      steps: [
        { id: 'note', text: 'Note the barrier: what it is, where it is and when you saw it' },
        { id: 'report', text: 'Report it in writing to the office or its accessibility contact and ask for a reasonable accommodation if you need one' },
        { id: 'ack', text: 'Keep a copy of the report and any acknowledgement' },
        { id: 'grievance', text: 'If there is no reply, use the office\'s grievance route' },
        { id: 'commissioner', text: 'If it is still not resolved, check the official page for the State Commissioner for Persons with Disabilities' },
      ],
      orderNote: 'Offices and grievance routes differ by State and by department. Check the official page for the right body, and follow the order on the office\'s own page where it differs.',
      why: 'Writing down and keeping a copy matters at every step. If the first office does not answer, you can move to the next route.',
    },
    {
      type: 'choose',
      prompt: 'Imran reported a barrier and got no reply. Which statement about where to complain is the most careful?',
      scenario: 'Scenario 8: where to complain.',
      options: [
        { id: 'routes', text: 'Use the office\'s own grievance route first, then check the official page for the State Commissioner for Persons with Disabilities. The right body differs by State and by office, so check the official page.', explain: 'Right. The Act provides for Commissioners, and the right route depends on the office and the State. Check the official page before you write.' },
        { id: 'one', text: 'Every complaint of this kind goes to one single body in the same way.', explain: 'The route differs by office and State, so check the official page.' },
        { id: 'social', text: 'Only a post on social media can get the barrier fixed.', explain: 'A written report and the grievance routes come first. A post is not a complaint route.' },
        { id: 'game', text: 'This game files the complaint for him.', explain: 'This game files nothing and stores nothing.' },
      ],
      answer: 'routes',
      why: 'The route depends on the office and the State. Check the official page for the right body, and keep copies of what you send.',
    },
    {
      type: 'choose',
      prompt: 'Where should a person look for the exact measurements for a ramp, a toilet or a sign?',
      scenario: 'Scenario 9: the place for exact measurements.',
      options: [
        { id: 'guidelines', text: 'In the Harmonised Guidelines and the standards, which are on the official pages. This game does not state measurements.', explain: 'Right. The guidelines and standards are the place for exact measurements, and they are updated, so read the current official version.' },
        { id: 'memory', text: 'In someone\'s memory of a number.', explain: 'Numbers recalled from memory can be wrong. Use the official document.' },
        { id: 'game', text: 'In this game.', explain: 'This game does not state any measurements.' },
        { id: 'any', text: 'Any website that lists numbers.', explain: 'Use the official pages. Other sites may be out of date.' },
      ],
      answer: 'guidelines',
      why: 'For exact numbers, always read the current official guidelines and standards, not a game or a memory.',
    },
  ],
};
