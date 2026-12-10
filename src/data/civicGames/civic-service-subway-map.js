// Civic Service Subway Map (#3015). The engine is text only, so the "map" is described in words:
// a LINE is a chain of services where one leads to the next, a STATION is one document or service,
// and a TRANSFER is where one line meets another. Every station and owner here is an invented example of a
// broadly common pattern. The exact papers depend on the State and the scheme, so the game always
// sends the player to the official page of the scheme or office.
export default {
  slug: 'civic-service-subway-map',
  issue: 3015,
  title: 'Civic Service Subway Map: see which service leads to which',
  summary:
    'Read a subway map in words: lines are chains of services, stations are single documents or services, and transfers are the points where one chain meets another. Eight rounds follow a birth record through school admission and a scholarship, match each station to the office that usually owns it, plan a detour when a paper is missing, and end with a text-only route card you can copy out and print.',
  jurisdiction:
    'India. Which papers a service asks for, and which office issues them, differ by State, department and scheme. This map shows common patterns only, so read the official page of your own scheme.',
  fictional:
    'Asha, Dev, Meena and the offices, towns and schools here are invented. The game files nothing and sends nothing anywhere. It is not advice on a real application.',
  sources: [
    { label: 'Civil Registration System (births and deaths), Registrar General of India', url: 'https://crsorgi.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Department of Food and Public Distribution (ration cards are issued by State governments)', url: 'https://dfpd.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Education', url: 'https://education.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Department of Empowerment of Persons with Disabilities', url: 'https://disabilityaffairs.gov.in/', checkedOn: '2026-12-10' },
    { label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'choose',
      prompt: 'Panel 1: A wall map shows coloured lines joined by round dots. A small tag next to one dot reads "Birth certificate". What do the words line, station and transfer mean on this map?',
      scenario:
        'Panel 1: Asha stands in front of a big wall map in a ward office. Panel 2: The map has a blue line called the Identity line and a green line called the Education line. Panel 3: Each round dot is a station, which means one document or one service. Panel 4: Where the blue line and the green line cross there is a double dot.',
      options: [
        { id: 'meaning', text: 'A line is a chain of services in a usual order, a station is one document or service, and a transfer is the point where one chain connects to another.', explain: 'Right. Think of the line as the route, the station as one stop on it, and the transfer as the stop where you change to another route.' },
        { id: 'physical', text: 'A line is a queue at an office, a station is a railway stop, and a transfer is moving money between accounts.', explain: 'This is not the meaning used here. The map is a picture of how services relate, not a queue or a railway.' },
        { id: 'rank', text: 'A line is a list of officers by rank, a station is a police station, and a transfer is a posting to another town.', explain: 'This mixes up the words with other government meanings. On this map a station is a document or a service.' },
        { id: 'law', text: 'A line is a section of a law, a station is a court, and a transfer is a case moving to another court.', explain: 'The map is not about courts. It shows which paper or service often leads to the next one.' },
      ],
      answer: 'meaning',
      why: 'The picture is only a way to remember how services depend on each other. Each station has its own office, and the exact papers depend on the State and the scheme.',
    },
    {
      type: 'order',
      prompt: 'Put the stations of the Education line in the usual order for Dev, from the first stop to the last. Panel by panel: which stop comes first?',
      scenario:
        'Panel 1: Dev was born in an invented town, and his birth is recorded with the local registrar. Panel 2: His family gets a birth certificate from that office. Panel 3: A school asks for an age proof at admission. Panel 4: Later the school holds his enrolment record. Panel 5: A scholarship application on the scheme portal asks the school to confirm his enrolment. Panel 6: If the application is approved, money goes to a bank account named in the application.',
      steps: [
        { id: 'birth', text: 'Birth is registered with the local registrar and a birth certificate is issued' },
        { id: 'admission', text: 'School admission, where the school asks for an age proof such as the birth certificate' },
        { id: 'record', text: 'The school holds an enrolment record for the student' },
        { id: 'apply', text: 'Scholarship application on the official portal of the scheme' },
        { id: 'verify', text: 'The school confirms enrolment, and the scheme office decides on the application' },
      ],
      orderNote:
        'This is a common pattern, not a rule for every scheme. Some schemes ask for more stations, such as an income paper or a bank account, and some schools accept other age proofs. The order and the papers differ by State and scheme, so read the official page of the scheme.',
      why: 'The birth record is an early station because many later stations ask for an age proof. A scholarship usually depends on school enrolment, so the school is a transfer point between the Education line and the scheme.',
    },
    {
      type: 'match',
      prompt: 'Which office usually owns each station? Pick the owner for each one.',
      scenario: 'Panel 1: Meena stands at four stations on the map. Panel 2: Each station has a small sign with an owner. Panel 3: Three of the signs are blank, and she has to fill them in.',
      bins: [
        { id: 'registrar', label: 'The local registrar of births and deaths' },
        { id: 'food', label: 'The State food and civil supplies department' },
        { id: 'school', label: 'The school or the State education department' },
      ],
      items: [
        { id: 'birthcert', text: 'Station: birth certificate', bin: 'registrar', explain: 'Births are recorded and certificates are issued by the registrar of the area. Whether that is the municipal body or the panchayat depends on the State.' },
        { id: 'birthfix', text: 'Station: a spelling correction on a birth record', bin: 'registrar', explain: 'A change to a birth record goes back to the office that holds it. The papers and the process differ by State, so ask that office for its list.' },
        { id: 'ration', text: 'Station: ration card', bin: 'food', explain: 'Ration cards are issued by State governments, usually through the food and civil supplies department. Names of offices differ by State.' },
        { id: 'enrol', text: 'Station: school admission and the enrolment record', bin: 'school', explain: 'The school holds the admission and the enrolment record. Rules on what the school asks for sit with the school and the State education department.' },
      ],
      why: 'Knowing the owner tells you where to ask. A station owner can tell you what it asks for. Another office cannot decide for them.',
    },
    {
      type: 'choose',
      prompt: 'Asha has no birth certificate for her daughter, and the school office asks for one. What is the best detour on the map?',
      scenario:
        'Panel 1: Asha reaches the school admission station. Panel 2: The clerk says an age proof is needed. Panel 3: Asha has none, so a red sign shows a closed gate. Panel 4: A side track on the map, drawn as a dotted line, leads back to the registrar station.',
      options: [
        { id: 'detour', text: 'Ask the school in writing which age proofs it can consider, and ask the local registrar what the process is for getting a birth certificate. Keep copies of both replies.', explain: 'Right. The school decides what it can accept, and the registrar issues the certificate. Neither answer can be promised in advance, so ask both offices and keep their replies.' },
        { id: 'made', text: 'Get a certificate from anyone who offers a quick one for a fee.', explain: 'An unofficial certificate can cause trouble later. The issuing office is the registrar, so go there.' },
        { id: 'skip', text: 'Give up on admission, since the gate is closed.', explain: 'A missing paper is a reason to ask about another route, not a reason to stop. Many offices have a way to handle a missing paper.' },
        { id: 'promise', text: 'Tell the clerk the school must accept a plain paper with her signature, and wait.', explain: 'Whether a school accepts a particular paper is its decision under its own rules. Asking politely and in writing works better than a demand.' },
      ],
      answer: 'detour',
      why: 'A detour points to the issuing office for the missing paper. It does not promise that any office will accept a different one.',
    },
    {
      type: 'match',
      prompt: 'Each paper below is missing. Which office should the player go to first to ask about it?',
      scenario:
        'Panel 1: Four travellers stand at four closed gates on the map. Panel 2: Each has lost a different paper. Panel 3: A guide points each of them back along the line to the issuing station.',
      bins: [
        { id: 'registrar', label: 'The registrar who issued it' },
        { id: 'food', label: 'The food and civil supplies office of the State' },
        { id: 'school', label: 'The school office' },
        { id: 'scheme', label: 'The office or portal of the scheme' },
      ],
      items: [
        { id: 'lostbirth', text: 'A lost copy of a birth certificate', bin: 'registrar', explain: 'The registrar who holds the record is the place to ask about a copy. Fees and forms differ by State.' },
        { id: 'lostration', text: 'A lost ration card', bin: 'food', explain: 'Ask the State office that issues ration cards how a duplicate is handled. The process differs by State.' },
        { id: 'lostschool', text: 'A school record that has not been issued', bin: 'school', explain: 'The school that holds the student record is the starting point. If the school does not respond, the State education department can be asked.' },
        { id: 'schemeform', text: 'A scholarship form that asks for a paper the family cannot find', bin: 'scheme', explain: 'The scheme says which papers it asks for and what it does when one is missing. Read its official page or ask its help desk.' },
      ],
      why: 'When a station is blocked, go back along the line to the office that issued it. Nobody can promise in advance that a substitute paper will be accepted.',
    },
    {
      type: 'choose',
      prompt: 'Panel by panel: which statement about the direction of dependencies is the best reading of the map?',
      scenario:
        'Panel 1: Dev looks at the arrows drawn along the Education line. Panel 2: The arrows point from the birth station to the school station, and then to the scholarship station. Panel 3: A note in the corner says "Arrows show what is commonly asked for, not a legal order".',
      options: [
        { id: 'common', text: 'Arrows show a common pattern, where a later station often asks for an earlier paper. Whether a given office does so depends on its own rules.', explain: 'Right. Many services ask for an age proof or a school record, but each office decides what it asks for under its own rules.' },
        { id: 'fixed', text: 'Arrows show a fixed legal order that applies to every office in every State.', explain: 'This claims too much. The map shows common patterns, and the actual rules differ by State and scheme.' },
        { id: 'reverse', text: 'A scholarship comes before school admission, since it pays the fees.', explain: 'A scholarship usually depends on enrolment, so it sits later on the line.' },
        { id: 'none', text: 'There are no links between services at all.', explain: 'Many services do link. A school record or an age proof is often asked for by a later service.' },
      ],
      answer: 'common',
      why: 'Treat a subway map as a guide to where to ask next. The office in front of you has the last word on what it asks for.',
    },
    {
      type: 'choose',
      prompt: 'Meena wants to know exactly which papers her scholarship needs. What is the best next step?',
      scenario:
        'Panel 1: Meena has finished reading the map. Panel 2: The map has a small sign at the scholarship station that reads "Papers differ by scheme and State". Panel 3: She holds a phone and a notebook.',
      options: [
        { id: 'official', text: 'Open the official page of the scheme, or ask its help desk, and write down the list of papers it names for her State.', explain: 'Right. The official page of the scheme is the source for its list. Note the date you read it, since lists can change.' },
        { id: 'friend', text: 'Copy the list of a neighbour from another State.', explain: 'Lists differ by State and by scheme, so a list from another place may not fit.' },
        { id: 'agent', text: 'Pay a stranger who says that he knows the list.', explain: 'Apply directly through the official page or a help desk. Paying an unknown person for a list is not needed and can be risky.' },
        { id: 'guess', text: 'Use the map as the final list and send in only those papers.', explain: 'The map is a learning aid. The list on the official page decides what to prepare.' },
      ],
      answer: 'official',
      why: 'The map gets you started and the official page finishes the job. Check the page of your own scheme and State.',
    },
    {
      type: 'order',
      prompt: 'Route card: put the steps of making and using your own text route card in order. You can copy the finished list out and print it.',
      scenario:
        'Route card in words. Panel 1: Put the goal at the top, for example "Apply for a school scholarship". Panel 2: List each station you must pass through. Panel 3: Beside each station, write the office that owns it. Panel 4: Beside each station, write a backup, meaning the issuing office to ask if the paper is missing. Panel 5: Check the official page of the scheme and fix the list for your State. Panel 6: Keep a copy of every paper and note every reply with its date.',
      steps: [
        { id: 'goal', text: 'Write the goal at the top of the card' },
        { id: 'stations', text: 'List the stations on the route, one per line' },
        { id: 'owners', text: 'Write the owning office beside each station' },
        { id: 'backup', text: 'Write the backup beside each station, which is the issuing office to ask if a paper is missing' },
        { id: 'check', text: 'Check the official page of the scheme and correct the card for your State' },
        { id: 'copies', text: 'Keep copies of every paper and note each reply with its date' },
      ],
      orderNote:
        'There is no single correct card. Some people fill in owners before backups, or check the official page earlier. Whatever the order, the official page of the scheme and the State has the final say on papers.',
      why: 'A route card is a short plain-text list that reads well on paper and with a screen reader. Copy the list above into a note, and fill in the real offices and papers once you have checked the official page.',
    },
  ],
};
