// Know Your Local Government: Panchayat, Municipality or District? (#3021).
// All people, villages, cities and offices are invented. The game teaches the usual pattern: villages have
// Gram Panchayats, cities and towns have municipalities, a district has a district administration, and States
// and the Union run their own departments. The 73rd and 74th Constitution Amendments created the panchayat and
// municipality framework, but State laws decide the details, so who does what differs between States. Where a
// case could belong to more than one body, the right answer is to ask the nearest office to point you to the right
// one in writing.
export default {
  slug: 'know-your-local-government',
  issue: 3021,
  title: 'Know Your Local Government: Panchayat, Municipality or District?',
  summary:
    'Seven cases, from a broken handpump to a central scheme query, help you work out which body usually looks after what. They explain honestly where duties overlap, why the split differs by State, and what to do when a case could belong to more than one office.',
  jurisdiction:
    'India. The 73rd and 74th Constitution Amendments set up panchayats and municipalities, but State laws decide their powers and details. The usual pattern in this game can differ in your State, district or town.',
  fictional:
    'Latha, Faizal, Anita, Bosco and Hari, and the villages, wards, districts and offices here are invented. This game files no complaint and gives no legal advice. Check which body looks after a service in your own State before you approach one.',
  sources: [
    { label: 'Constitution of India (Part IX on panchayats and Part IXA on municipalities)', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Rural Development (rural schemes and the Panchayati Raj context)', url: 'https://rural.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Housing and Urban Affairs (urban local bodies and schemes)', url: 'https://mohua.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Centralized Public Grievance Redress and Monitoring System', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'match',
      prompt: 'Match each invented case to the body that usually looks after it.',
      scenario:
        'Case 1: five problems. The match shows the usual pattern. In your State the same case may go to a different body, so the explanations also say what to check.',
      bins: [
        { id: 'panchayat', label: 'Gram Panchayat (village)' },
        { id: 'municipality', label: 'Municipality or municipal corporation (city or town)' },
        { id: 'district', label: 'District administration' },
        { id: 'state', label: 'State government department' },
        { id: 'union', label: 'Union ministry (central government)' },
      ],
      items: [
        { id: 'a', text: 'The village handpump in Latha\'s hamlet has stopped working', bin: 'panchayat', explain: 'In many States the Gram Panchayat looks after village water points, sometimes with a State water department. Ask the panchayat office first.' },
        { id: 'b', text: 'A street light on Faizal\'s lane in a city ward has been dark for a week', bin: 'municipality', explain: 'Street lighting in cities and towns is usually handled by the municipality, often through its ward office or helpline.' },
        { id: 'c', text: 'Anita holds a ration card and says the shop in her area gave her less than the amount she is due, and the shop owner will not listen', bin: 'district', explain: 'Ration complaints often go to the district supply or food officer under the district administration, working under the State food department. Offices differ by State.' },
        { id: 'd', text: 'A State highway that passes through a village has a dangerous pothole', bin: 'state', explain: 'A State highway is usually looked after by the State public works or roads department, not the village panchayat. A national highway belongs to a different body.' },
        { id: 'e', text: 'Hari wants to know the eligibility rules of a scheme run by a central ministry', bin: 'union', explain: 'The ministry that runs a central scheme publishes its guidelines on its official site. Local offices carry out the scheme, so you may also be directed to a block or district office.' },
      ],
      why: 'There is a usual pattern: village to Gram Panchayat, city to municipality, a district matter to the district administration, a State road or service to the State, a central scheme to the ministry that runs it. It is a starting point, not a rule that every State follows.',
    },
    {
      type: 'choose',
      prompt: 'Bosco\'s baby was born two weeks ago. Which office should he go to for the birth registration?',
      scenario: 'Case 2: birth registration. Births and deaths are recorded by a registrar appointed under the rules of each State. In a village this may be a panchayat official, and in a city it may be an official in the municipal office or health department.',
      options: [
        { id: 'ask', text: 'Ask the nearest panchayat or municipal office, or the hospital where the baby was born, which registrar covers his area, and ask them to point him to the right one in writing if it is not their office.', explain: 'Right. The registrar for an area differs by State and by place. Asking the nearest office and asking for the answer in writing saves him a wasted trip.' },
        { id: 'ministry', text: 'Go to the Union ministry in the capital.', explain: 'The central government sets the framework, but the local registrar does the registering.' },
        { id: 'court', text: 'Go to a court first.', explain: 'A court is not the first step for an ordinary registration.' },
        { id: 'agent', text: 'Pay an agent who says he can get a certificate without registration.', explain: 'A genuine certificate comes from the registrar. Be careful with anyone who asks for payment as a shortcut.' },
      ],
      answer: 'ask',
      why: 'For some services, the office differs between a village, a town and different States. Ask the nearest office which one covers you, and ask them to write it down.',
    },
    {
      type: 'choose',
      prompt: 'A student asks: "What do the 73rd and 74th Constitution Amendments do?" Which answer is most accurate?',
      scenario: 'Case 3: the Constitution\'s role. The amendments are in the Constitution, which you can read on the official legislative site listed in the sources.',
      options: [
        { id: 'framework', text: 'The 73rd Amendment set up a framework for panchayats in villages and the 74th for municipalities in towns and cities. State laws then decide the powers and details, so the split of duties differs by State.', explain: 'Right. The amendments created the framework, and each State law fills in the details.' },
        { id: 'same', text: 'They decide in the same way for every State exactly which service belongs to which local body.', explain: 'The details are left to State laws, so they differ.' },
        { id: 'central', text: 'They moved all village and city services to the central government.', explain: 'They did the opposite. They strengthened local government.' },
        { id: 'abolish', text: 'They abolished the district administration.', explain: 'District administration remains.' },
      ],
      answer: 'framework',
      why: 'The Constitution gives the framework for panchayats and municipalities. The detailed split of duties comes from State law, so check your own State.',
    },
    {
      type: 'choose',
      prompt: 'Anita\'s village is part of a "block". A scheme worker tells her to "go to the block office". What is a block office likely to be?',
      scenario: 'Case 4: the level between the village and the district.',
      options: [
        { id: 'block', text: 'An office that covers a group of villages, often handling or coordinating rural schemes and linking the panchayats with the district. Its name and powers differ by State.', explain: 'Right. Block-level offices often sit between the Gram Panchayat and the district, but the names and powers differ by State.' },
        { id: 'city', text: 'A municipal office for a city ward.', explain: 'Municipalities serve towns and cities. A block usually covers rural areas.' },
        { id: 'ministry', text: 'A branch of a Union ministry.', explain: 'Block offices are usually part of the State and district structure.' },
        { id: 'court', text: 'A court office.', explain: 'A block office is not a court.' },
      ],
      answer: 'block',
      why: 'Between a village and its district there is often a block-level office. Its name is different in different States, so ask what it is called and what it does where you live.',
    },
    {
      type: 'choose',
      prompt: 'A drain overflows on a road that marks the edge between a municipality and a village area. Faizal does not know which body looks after it. What is the best move?',
      scenario: 'Case 5: a case that could belong to more than one body. Boundary roads, drains, water pipes and schemes shared between bodies can fall in a grey area.',
      options: [
        { id: 'ask', text: 'Ask the nearest office, such as the panchayat office or the ward office, to point him to the right one in writing, and keep that note.', explain: 'Right. The nearest office can tell him which body covers that stretch. A written answer helps if he is sent from office to office.' },
        { id: 'guess', text: 'Pick one office, complain, and give up if they say it is not theirs.', explain: 'Being sent away is common in boundary cases. Ask where to go next, in writing.' },
        { id: 'fix', text: 'Repair the drain himself and send the bill.', explain: 'A resident cannot send a bill to a body for work it did not order.' },
        { id: 'social', text: 'Post about it online and wait.', explain: 'A post may bring attention, but it does not tell him which office is responsible.' },
      ],
      answer: 'ask',
      why: 'When a case could belong to more than one body, ask the nearest office to point you to the right one in writing. It turns "not our job" into a next step.',
    },
    {
      type: 'order',
      prompt: 'Put the steps for finding the right office for a local problem in a sensible order.',
      scenario: 'Case 6: the habit. Latha\'s problem is described in one line, and she does not know which body to approach.',
      steps: [
        { id: 'describe', text: 'Describe the problem in one line, with the place, such as the village, ward or road' },
        { id: 'guess', text: 'Think of the body that usually looks after it: Gram Panchayat, municipality, district office, State department or Union ministry' },
        { id: 'ask', text: 'Go or write to the nearest office and ask whether it is theirs, and if not, ask them to point you to the right one in writing' },
        { id: 'submit', text: 'Submit the complaint to the right office and keep the receipt, acknowledgement or complaint number' },
        { id: 'wait', text: 'Wait for the time the office states, then follow up with your acknowledgement' },
        { id: 'escalate', text: 'If there is still no reply, use the next step that the office or its department lists, such as a higher office or a public grievance portal' },
      ],
      orderNote:
        'Offices, complaint routes and time limits differ by State and by service. A State or district may have its own portal, and the central public grievance portal in the sources is one more route that is available for some cases.',
      why: 'The habit matters more than knowing every office. Start close, ask in writing, keep your acknowledgement and move up one step at a time.',
    },
    {
      type: 'choose',
      prompt: 'Hari wants to know whether his family can use a central rural scheme. How should he find out?',
      scenario: 'Case 7: a central scheme query. Central schemes are designed by a Union ministry, but a local body and the State often carry them out.',
      options: [
        { id: 'both', text: 'Read the scheme\'s official guidelines on the ministry\'s site (for example the rural development ministry for a rural scheme), and then ask the Gram Panchayat or block office how the scheme runs in his area.', explain: 'Right. The ministry sets the framework, and the local office can say how it works in his State and block.' },
        { id: 'friend', text: 'Rely on what a neighbour says, because they may have applied last year.', explain: 'Rules and lists change. Use the official source.' },
        { id: 'paid', text: 'Pay a middleman who says he can get him on the list.', explain: 'Official application and information routes are free of such agents. Be careful with anyone who charges for a place on a list.' },
        { id: 'skip', text: 'Assume the scheme does not apply to him and stop.', explain: 'Eligibility is set out in the scheme\'s guidelines, so check them.' },
      ],
      answer: 'both',
      why: 'For a central scheme, read the official guidelines and then ask the local office how it is run in your area. State and local rules can add details.',
    },
  ],
};
