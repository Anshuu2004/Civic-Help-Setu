// Choose-Your-Own-Path Civic Rights Comic Panels (#3016). The engine has no pictures, so each comic is told
// panel by panel in words, written like a short transcript that a screen reader can read from top to bottom.
// Every story is invented. The game teaches a habit: ask politely in writing, keep copies, ask for the reason
// in writing, use the official grievance route, and ask a legal aid or help desk when stuck. It gives no legal
// advice and it names no time limits, since those depend on the service and the State.
export default {
  slug: 'choose-your-path-rights-comic',
  issue: 3016,
  title: 'Choose-Your-Own-Path Civic Rights Comic: what would you do next?',
  summary:
    'Eight short comics told panel by panel in words. Each one stops at a choice: a service that was denied, an electricity or water bill that looks wrong, a benefit that did not arrive, a building without a ramp, a request for records, and a moment when you are stuck. Pick a path and read what happens, with the consequence of each choice explained.',
  jurisdiction:
    'India. Offices, forms, portals and time limits differ by State and department. These stories show a general habit and do not say what is right in your own case.',
  fictional:
    'Every person, office, bill and place in these comics is invented. The game files nothing, sends nothing anywhere and gives no legal advice. For a real problem, read the official page of the office or ask a local help desk.',
  sources: [
    { label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
    { label: 'RTI Online: central RTI portal', url: 'https://rtionline.gov.in/', checkedOn: '2026-12-10' },
    { label: 'National Legal Services Authority (NALSA)', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Department of Empowerment of Persons with Disabilities', url: 'https://disabilityaffairs.gov.in/', checkedOn: '2026-12-10' },
    { label: 'National Consumer Helpline', url: 'https://consumerhelpline.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'choose',
      prompt: 'Comic 1, a denied service. The clerk refuses to accept Ravi\'s application and gives no reason. What should Ravi do next?',
      scenario:
        'Panel 1: Ravi stands at a counter in an invented town office with a folder in his hand. Panel 2: The clerk looks at the folder and says, "We cannot take this." Panel 3: Ravi asks why, and the clerk waves toward the queue behind him. Panel 4: Ravi steps aside and takes out a pen and a sheet of paper. Choose what Ravi does in Panel 5.',
      options: [
        { id: 'writeask', text: 'Politely write down the date, the counter and what was said, and ask the office to give the reason in writing. Keep a copy of the application.', explain: 'This is the best path. A polite written request for the reason gives a record, and a copy of the application shows what was submitted.' },
        { id: 'shout', text: 'Raise his voice until the clerk takes the folder.', explain: 'This can make things worse and leaves no record. A calm, written request is more likely to be read.' },
        { id: 'leave', text: 'Leave and not try again, since the clerk said no.', explain: 'A refusal without a reason is a reason to ask for the reason, not to stop. Many offices have a way to handle a complaint.' },
        { id: 'pay', text: 'Offer a small payment to the clerk to get it accepted.', explain: 'Paying for a service that should be free or fixed in fee is wrong and risky. Use the proper route instead.' },
      ],
      answer: 'writeask',
      why: 'Ask for the reason in writing, keep a copy of what you submitted, and note the date and the counter. A reason on paper tells you what to fix or where to complain.',
    },
    {
      type: 'choose',
      prompt: 'Comic 2, a bill that looks wrong. Sunita\'s electricity bill has a reading she thinks is too high. Where does the best path start?',
      scenario:
        'Panel 1: Sunita opens the bill at her kitchen table in an invented city. Panel 2: The units used are almost double the number of the month before. Panel 3: She checks the meter and sees a smaller number than the bill shows. Panel 4: She photographs the meter with the date visible. Choose what Sunita does in Panel 5.',
      options: [
        { id: 'complaint', text: 'Send the electricity company a written complaint with the bill number, the photo and the meter reading, ask for a check and a written reply, and keep a copy. If there is no reply, use the company grievance route.', explain: 'This is the best path. The company that sent the bill is the first place to ask. Many State electricity companies also have a consumer grievance forum, with a name that differs by State.' },
        { id: 'ignore', text: 'Ignore the bill until the next one arrives.', explain: 'An unpaid bill may bring notices from the company. Raise the question early and ask the company how disputed bills are handled.' },
        { id: 'neighbour', text: 'Ask a neighbour to complain for her.', explain: 'Her own bill and her own meter are the facts that matter, so the complaint should come from her.' },
        { id: 'tamper', text: 'Open the meter box to look inside.', explain: 'Do not touch the meter. It is unsafe and may break rules. Ask the company to inspect it.' },
      ],
      answer: 'complaint',
      why: 'A written complaint with a photo and the date shows the problem clearly. The same habit works for a water bill: write to the water office of the city, keep a copy and ask for a reply in writing.',
    },
    {
      type: 'choose',
      prompt: 'Comic 3, a missing benefit. Meera expected a monthly payment from a scheme, but nothing has reached her account. What is the best path?',
      scenario:
        'Panel 1: Meera sits on a step outside her house with a pass book. Panel 2: The pass book shows no entry for this month. Panel 3: A neighbour says the scheme paid her last week. Panel 4: Meera thinks of the application slip tucked in a cupboard. Choose what she does in Panel 5.',
      options: [
        { id: 'trace', text: 'Find the application slip, write down the number and dates, ask the scheme office or help desk in writing why the payment is not shown, and keep a copy. If the office does not reply, use the official grievance portal.', explain: 'This is the best path. The slip links her to the application, a written question gives a record, and the portal is the official next step.' },
        { id: 'wait', text: 'Wait a few months to see if it appears.', explain: 'Waiting with no record can leave a small problem unsolved. Ask the office early and note the date.' },
        { id: 'fake', text: 'Give her bank details to a caller who says he can release the money.', explain: 'Do not share bank details with a caller. Officials do not need a password, an OTP or a card number to release a payment.' },
        { id: 'blame', text: 'Post a complaint about the scheme online and do nothing else.', explain: 'A post may not reach the office. Use the office, the help desk or the official grievance portal so that the complaint is recorded.' },
      ],
      answer: 'trace',
      why: 'Quote your application number and dates, ask in writing and keep a copy. The official grievance portal is where an unresolved complaint can be recorded.',
    },
    {
      type: 'choose',
      prompt: 'Comic 4, an inaccessible building. Arjun uses a wheelchair and finds that the ward office has steps and no ramp. What is the best path?',
      scenario:
        'Panel 1: Arjun rolls up to a ward office in an invented town. Panel 2: There are four steps and no ramp at the front door. Panel 3: A guard says that the office cannot help him at the door. Panel 4: Arjun takes a photo of the entrance with the date, and notes the name of the office. Choose what he does in Panel 5.',
      options: [
        { id: 'writeoffice', text: 'Write politely to the head of the office, describe the problem with the photo, ask for a way to reach the service and for a written reply, and keep a copy. If the office does not act, use the official grievance portal or the office that looks after disability matters in the State.', explain: 'This is the best path. It states the problem, offers evidence and asks for action. A copy of the letter shows that the office was told.' },
        { id: 'carry', text: 'Ask strangers to carry him up the steps every time.', explain: 'This does not fix the access problem and may be unsafe. The office is the one that needs to act.' },
        { id: 'stay', text: 'Stop using the service.', explain: 'He should not have to lose the service. Ask the office for a way to reach it, and use the grievance route if it does not respond.' },
        { id: 'damage', text: 'Block the door until a ramp is built.', explain: 'This may cause harm and does not give a record. A written request is a better start.' },
      ],
      answer: 'writeoffice',
      why: 'Name the building, the problem and the help you need. Disability laws and rules on access differ in detail, so the Department of Empowerment of Persons with Disabilities site and the State office give the current rules.',
    },
    {
      type: 'choose',
      prompt: 'Comic 5, an information request. Leela wants to know why a road repair was delayed. How can she ask in a way that works?',
      scenario:
        'Panel 1: Leela stands beside a damaged road in an invented ward. Panel 2: A sign says "Repair work in progress", but nothing has happened for months. Panel 3: She writes a note at home. Panel 4: She reads two ways to ask. Choose the one she sends in Panel 5.',
      options: [
        { id: 'records', text: 'Write to the right public office, asking for copies of the work order, the inspection notes and the payment records for this road, for a stated period, and keep the receipt.', explain: 'This is the best path. It asks for records, names a road and a period, and keeps proof of sending. The RTI portal and the rules of the State explain how to file and what it costs.' },
        { id: 'why', text: 'Write one line, "Why has nothing been done?"', explain: 'A question that asks for a reason may get a short reply or none. Asking for records is usually clearer.' },
        { id: 'everything', text: 'Ask for every record of every road in the city.', explain: 'A very wide request is slow and may be refused as too broad. A narrow request is easier to answer.' },
        { id: 'social', text: 'Post a photo of the road and wait for a reply.', explain: 'A post is not a request to the office. Send a written request to the proper office.' },
      ],
      answer: 'records',
      why: 'Ask for records that exist, name a place and a period, and keep the receipt. Fees, forms and time limits differ between the Centre and each State, so check the portal that applies to the office.',
    },
    {
      type: 'order',
      prompt: 'Put the steps of a polite complaint in the usual order, from noticing the problem to asking for help if you are still stuck.',
      scenario:
        'Comic 6 in six panels. Panel 1: A resident notices a problem with a service. Panel 2: The resident writes down the facts with dates. Panel 3: The resident sends a polite written request to the office and keeps a copy. Panel 4: The office replies or does not. Panel 5: The resident uses the official grievance route. Panel 6: If still stuck, the resident asks a legal aid office or a local help desk.',
      steps: [
        { id: 'facts', text: 'Write down the facts, the dates and the papers involved' },
        { id: 'request', text: 'Send a polite written request to the office, ask for the reason or the fix in writing, and keep a copy' },
        { id: 'reply', text: 'Read the reply and note the date, or note that there was none' },
        { id: 'grievance', text: 'Use the official grievance route, for example the portal of the department or the central grievance portal' },
        { id: 'help', text: 'If still stuck, ask a legal aid office or a local help desk what options exist' },
      ],
      orderNote:
        'The order can differ by service, office and State, and some matters have their own appeal route or time limit. Read the rules of the office you are writing to.',
      why: 'The path goes from the office closest to the problem outward. Start with the office, then the official grievance route, then free help for what remains.',
    },
    {
      type: 'match',
      prompt: 'Sort each action in the comics: is it part of a good path, or does it make things harder?',
      scenario:
        'Comic 7 in four panels. Panel 1: Four characters stand at four different offices. Panel 2: Each does one thing. Panel 3: A narrator box says the good path leaves a record and stays polite. Panel 4: Sort the four actions.',
      bins: [
        { id: 'good', label: 'Part of a good path' },
        { id: 'hard', label: 'Makes things harder' },
      ],
      items: [
        { id: 'copy', text: 'Keeps a copy of the application and the date of submission', bin: 'good', explain: 'A copy and a date show what was sent and when.' },
        { id: 'insult', text: 'Insults the clerk and refuses to leave', bin: 'hard', explain: 'This can lead to a conflict and leaves no useful record.' },
        { id: 'reason', text: 'Asks the office to give the reason for a refusal in writing', bin: 'good', explain: 'A written reason tells you what to correct or where to complain.' },
        { id: 'otp', text: 'Shares a one-time password with a caller who offers to fix the case', bin: 'hard', explain: 'Do not share an OTP, a password or a card number. This is a common trick and can empty an account.' },
      ],
      why: 'Calm, written and recorded actions keep options open. Giving out private codes or paying for a free service closes them.',
    },
    {
      type: 'choose',
      prompt: 'Comic 8, still stuck. Imran has written to the office and used the grievance portal, but the problem is still not solved. Who can help next?',
      scenario:
        'Panel 1: Imran sits at a desk with a folder of copies. Panel 2: The folder holds his letter, the reply, the portal receipt and photos. Panel 3: A poster on the wall says "Free legal aid, ask here". Panel 4: He sees a desk with a small sign that says "Help desk". Choose what he does in Panel 5.',
      options: [
        { id: 'legalaid', text: 'Take the folder to a legal aid office or a local help desk and ask what options exist for his case. Free legal services exist for people who meet the conditions, which differ by State.', explain: 'This is the best path. Legal aid offices and help desks can explain options and next steps. They can say whether he qualifies for free help. The National Legal Services Authority site explains how legal aid is organised.' },
        { id: 'discard', text: 'Throw away the folder and start again from nothing.', explain: 'The folder is his record. Keep it, because anyone who helps him will want to see it.' },
        { id: 'agentpay', text: 'Pay a stranger who promises to fix the case for a large fee.', explain: 'Be careful with anyone who promises a result. Ask a legal aid office or a help desk first.' },
        { id: 'stop', text: 'Decide that nothing more can be done.', explain: 'There may be other routes. A legal aid office or help desk can explain them.' },
      ],
      answer: 'legalaid',
      why: 'When the office route and the grievance route do not work, ask for help. This game does not give legal advice. It points to the places that can.',
    },
  ],
};
