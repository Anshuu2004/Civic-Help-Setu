// Civic Service Quest Builder (#2974, duplicate #2994). Scenario cards ask the player to pick the authority.
// Scoring is only right or wrong per item, with no timer, and ambiguous cases explain the uncertainty.
export default {
  slug: 'civic-service-quest-builder',
  issue: 2974,
  title: 'Civic Service Quest Builder: choose the correct department',
  summary:
    'Seven scenario cards across roads, water, sanitation, certificates, pensions and public safety. You pick which level of government or office usually deals with the problem, read the jurisdiction clue, and see where the answer is genuinely uncertain. There is no timer: reasoning counts, not speed.',
  jurisdiction: 'India. Which body handles a service differs by State, city and village. These cards give usual patterns, not rules for your own area.',
  fictional: 'Every place and person here is invented. Check your own area\'s official pages for the real office.',
  sources: [
    { label: 'Ministry of Housing and Urban Affairs (urban local bodies and services)', url: 'https://mohua.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Jal Jeevan Mission (rural drinking water supply)', url: 'https://jaljeevanmission.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Road Transport and Highways', url: 'https://morth.nic.in/', checkedOn: '2026-12-10' },
    { label: 'Swachh Bharat Mission', url: 'https://sbm.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Department of Rural Development', url: 'https://rural.gov.in/', checkedOn: '2026-12-10' },
    { label: 'CPGRAMS: central public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'choose',
      prompt: 'A pothole has appeared on a small lane inside a city ward. Who usually looks after it?',
      scenario: 'Card 1 (roads). Jurisdiction clue: it is a city lane, not a highway.',
      options: [
        { id: 'city', text: 'The municipal body of the city, often through its ward office or roads department.', explain: 'Right. Roads inside a city are usually looked after by the municipal body.' },
        { id: 'nh', text: 'The national highways authority.', explain: 'National highways are a central responsibility, but this is a lane inside a ward.' },
        { id: 'ministry', text: 'The Ministry of Road Transport and Highways in Delhi.', explain: 'A ministry sets policy, and does not mend a ward lane.' },
        { id: 'police', text: 'The local police station.', explain: 'Police handle traffic and law and order, not road repair.' },
      ],
      answer: 'city',
      why: 'City roads are usually local. Highways have separate owners, which is why the clue matters.',
    },
    {
      type: 'choose',
      prompt: 'A road runs through a village and is also marked as part of a State highway on the map. Who deals with its repair?',
      scenario: 'Card 2 (roads). Jurisdiction clue: it is a village stretch of a State highway.',
      options: [
        { id: 'unsure', text: 'It is not certain from this alone. It may be the State roads department, the village body or another agency, depending on how the stretch is classified and handed over.', explain: 'Right. This is an ambiguous case. The honest next step is to ask the nearest roads office which body owns the stretch, and to ask for the answer in writing.' },
        { id: 'village', text: 'Definitely the village panchayat.', explain: 'A State highway is usually a State department\'s responsibility, so "definitely the village" goes too far.' },
        { id: 'centre', text: 'Definitely the central government.', explain: 'A State highway is not a central road.' },
        { id: 'nobody', text: 'Nobody, because it crosses a village.', explain: 'Someone owns it. You just have to find out who.' },
      ],
      answer: 'unsure',
      why: 'Some cases are genuinely unclear. A careful player says so, and then knows what to ask.',
    },
    {
      type: 'match',
      prompt: 'Match each service problem to the level that usually handles it.',
      scenario: 'Card 3 (water, sanitation and public safety).',
      bins: [
        { id: 'local', label: 'Municipal body or village panchayat' },
        { id: 'state', label: 'State department' },
        { id: 'police', label: 'Police and emergency services' },
      ],
      items: [
        { id: 'tap', text: 'No water from the city tap for two days', bin: 'local', explain: 'In cities, the municipal body or its water board usually supplies water. In villages, it is usually the panchayat or the rural water supply scheme.' },
        { id: 'drain', text: 'A blocked drain at a street corner', bin: 'local', explain: 'Local drains and sanitation are mainly local responsibility.' },
        { id: 'fire', text: 'Smoke and flames from a building', bin: 'police', explain: 'It is an emergency: call 112 first, not an office.' },
        { id: 'cert', text: 'A caste or income certificate is delayed', bin: 'state', explain: 'These certificates are usually issued by State revenue offices, such as the tehsil.' },
      ],
      why: 'Emergencies come first. Everything else follows the usual pattern, though your State may differ.',
    },
    {
      type: 'choose',
      prompt: 'Kamla, 70, applied for an old-age pension and heard nothing. Who is the first office to ask?',
      scenario: 'Card 4 (pensions). Jurisdiction clue: the application went to a district office.',
      options: [
        { id: 'district', text: 'The district office that took the application, by asking for the status in writing. If the scheme is a State scheme, the State social welfare department is above it.', explain: 'Right. Start with where you applied, and look at which scheme it is.' },
        { id: 'pm', text: 'The Prime Minister\'s office first.', explain: 'Go to the office that holds the file before escalating far up.' },
        { id: 'municipal', text: 'The nearest garbage collection office.', explain: 'It has nothing to do with pensions.' },
        { id: 'court', text: 'A court, immediately.', explain: 'Ask the office and use a grievance portal first.' },
      ],
      answer: 'district',
      why: 'Pension schemes can be central or State schemes. The scheme\'s own page says who runs it.',
    },
    {
      type: 'order',
      prompt: 'Put these steps in order for working out who handles a problem.',
      scenario: 'Card 5: a way of finding the office.',
      steps: [
        { id: 'where', text: 'Note exactly where the problem is (ward, village, road name)' },
        { id: 'what', text: 'Name the service (road, water, certificate, pension, safety)' },
        { id: 'look', text: 'Look at the official page of your city, panchayat or State for that service' },
        { id: 'ask', text: 'If still unclear, ask the nearest office to tell you in writing which body is responsible' },
      ],
      orderNote: 'The order can change if the matter is an emergency. Call 112 first when anyone is in danger.',
      why: 'Place, service, official page, then ask. Most wrong-office errors come from skipping the first two.',
    },
    {
      type: 'choose',
      prompt: 'A central scheme\'s benefit has not reached Kamla\'s account, and the district office says to ask the Centre. Where could she register this?',
      scenario: 'Card 6 (central variation).',
      options: [
        { id: 'cpgrams', text: 'On the central public grievance portal, CPGRAMS, giving the scheme name and the application details.', explain: 'Right. CPGRAMS takes grievances about central departments and schemes.' },
        { id: 'ward', text: 'At the ward office, because it is the nearest.', explain: 'A ward office does not handle central schemes.' },
        { id: 'shop', text: 'With the consumer helpline.', explain: 'That is for goods and services bought from sellers.' },
        { id: 'none', text: 'There is no place. Wait.', explain: 'A grievance portal exists for exactly this.' },
      ],
      answer: 'cpgrams',
      why: 'Municipal, State and central problems have different doors, and the scheme name tells you which one.',
    },
    {
      type: 'match',
      prompt: 'Sort each clue by what it tells you about who is responsible.',
      scenario: 'Card 7: reading the clues.',
      bins: [
        { id: 'local', label: 'Points to a local body' },
        { id: 'state', label: 'Points to a State department' },
        { id: 'centre', label: 'Points to the Centre' },
      ],
      items: [
        { id: 'a', text: 'The signboard names the city\'s municipal corporation', bin: 'local', explain: 'Boards usually name the body that owns the work.' },
        { id: 'b', text: 'The letter is on a State revenue department letterhead', bin: 'state', explain: 'The letterhead names the department that issued it.' },
        { id: 'c', text: 'The scheme guideline is published by a central ministry and names a national portal', bin: 'centre', explain: 'The publisher and the portal tell you who runs the scheme.' },
      ],
      why: 'Signboards, letterheads and scheme pages are jurisdiction clues. When they conflict, ask in writing.',
    },
  ],
};
