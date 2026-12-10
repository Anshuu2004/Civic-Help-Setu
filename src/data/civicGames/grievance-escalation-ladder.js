// Grievance Escalation Ladder (#2978). Not every grievance has the same ladder: each round names the forum.
// Invented offices, general steps. Time limits are given only where the Act itself sets them.
export default {
  slug: 'grievance-escalation-ladder',
  issue: 2978,
  title: 'Grievance Escalation Ladder: which route fits which problem?',
  summary:
    'Seven cases show that a municipal complaint, a central scheme delay, an RTI request and a shop complaint each follow a different ladder. You pick the next step from the acknowledgement, the reply and the dates.',
  jurisdiction: 'India. Municipal, State and central routes differ, and many States have their own portals and Acts.',
  fictional: 'Rita, Sameer, Dolly and the offices here are invented. Use your own State and city pages for the real route.',
  sources: [
    { label: 'CPGRAMS: central public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
    { label: 'RTI Online: the central RTI portal', url: 'https://rtionline.gov.in/', checkedOn: '2026-12-10' },
    { label: 'National Consumer Helpline', url: 'https://consumerhelpline.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Housing and Urban Affairs (municipal governance)', url: 'https://mohua.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'match',
      prompt: 'Match each problem to the forum that usually handles it first.',
      scenario: 'Round 1: different problems, different ladders.',
      bins: [
        { id: 'municipal', label: 'City or ward grievance cell' },
        { id: 'cpgrams', label: 'Central grievance portal (CPGRAMS)' },
        { id: 'rti', label: 'RTI first appeal' },
        { id: 'consumer', label: 'Consumer helpline, then a consumer commission' },
      ],
      items: [
        { id: 'garbage', text: 'Rubbish is not collected on Rita\'s street', bin: 'municipal', explain: 'Local services are run by the municipal body, so start with its grievance cell or ward office.' },
        { id: 'delay', text: 'A central government department has not answered an application for months', bin: 'cpgrams', explain: 'CPGRAMS takes grievances about central departments. States have their own portals for State departments.' },
        { id: 'rtinoreply', text: 'An RTI request got no answer from the public information officer in the time the Act sets', bin: 'rti', explain: 'The Act provides a first appeal to a senior officer in the same authority.' },
        { id: 'shop', text: 'A shop will not refund a faulty phone', bin: 'consumer', explain: 'Consumer problems have their own route, starting with the consumer helpline.' },
      ],
      why: 'There is no single ladder for all grievances. Naming the problem comes before climbing.',
    },
    {
      type: 'order',
      prompt: 'Rita\'s ward office ignored her complaint about uncollected rubbish. Put the usual municipal ladder in order.',
      scenario: 'Round 2: a municipal complaint.',
      steps: [
        { id: 'complain', text: 'Complain to the ward office or municipal helpline and note the complaint number' },
        { id: 'remind', text: 'Remind them in writing, quoting the complaint number and date' },
        { id: 'senior', text: 'Write to the senior municipal officer or the grievance officer' },
        { id: 'portal', text: 'Use the State or city public grievance portal' },
      ],
      orderNote: 'City rules differ, and some cities have a time-bound service law. Check your own municipal body\'s page for the real ladder.',
      why: 'Each step leaves a record. The complaint number is what lets you move up the ladder.',
    },
    {
      type: 'choose',
      prompt: 'Sameer sent an RTI request and got a reply refusing the information. He disagrees with the reason. What is the usual next step?',
      scenario: 'Round 3: RTI after a reply.',
      options: [
        { id: 'first', text: 'File a first appeal with the First Appellate Authority named in the RTI Act, within the time the Act sets.', explain: 'Right. The Act sets out an appeal to a senior officer in the same authority, with a time limit that you must check.' },
        { id: 'new', text: 'Send the same request again and again.', explain: 'A fresh request does not undo a refusal. The appeal is the route.' },
        { id: 'court', text: 'Go straight to the Supreme Court.', explain: 'The Act provides its own appeal ladder first.' },
        { id: 'drop', text: 'Give up because the reply was a refusal.', explain: 'A refusal can be appealed, and exemptions have to be justified.' },
      ],
      answer: 'first',
      why: 'The RTI Act has its own ladder: the first appeal, and then a second appeal to the Information Commission. Do not use another ladder for it.',
    },
    {
      type: 'order',
      prompt: 'Put the RTI ladder in order.',
      scenario: 'Round 4: the RTI ladder.',
      steps: [
        { id: 'pio', text: 'Send the request to the Public Information Officer of the right authority' },
        { id: 'reply', text: 'Read the reply, or note that the time to reply has passed' },
        { id: 'first', text: 'File the first appeal with the First Appellate Authority' },
        { id: 'second', text: 'If still unsatisfied, file a second appeal with the Information Commission' },
      ],
      orderNote: 'Time limits for each step are set in the Act and in the rules of the Centre and each State. Check them before the dates pass.',
      why: 'Each step has its own forum and its own time limit, which is why keeping dates matters.',
    },
    {
      type: 'choose',
      prompt: 'Dolly filed a complaint on CPGRAMS about a central department and got a reply that she thinks does not answer her point. What is a sensible step?',
      scenario: 'Round 5: a central grievance.',
      options: [
        { id: 'reply', text: 'Read the closure note, and if it does not address the grievance, say so through the portal\'s option to give feedback or appeal, and keep the registration number.', explain: 'Right. The portal has ways to respond to a closure. Check what it offers.' },
        { id: 'new', text: 'Complain to the municipal ward office.', explain: 'A central department is not under the ward office.' },
        { id: 'shop', text: 'Call the consumer helpline.', explain: 'That is for goods and services bought from sellers.' },
        { id: 'stop', text: 'Stop. A closed grievance cannot be reopened.', explain: 'Options for follow-up exist, so check the portal.' },
      ],
      answer: 'reply',
      why: 'Keep the registration number and read the reply carefully. Look for what the forum itself offers next.',
    },
    {
      type: 'choose',
      prompt: 'Sameer has a problem that does not clearly belong to a city, State or central office. What is the best first move?',
      scenario: 'Round 6: when the forum is unclear.',
      options: [
        { id: 'ask', text: 'Ask the nearest office or helpline which authority is responsible, ask for it in writing, and keep the answer.', explain: 'Right. The uncertainty is itself something to resolve in writing.' },
        { id: 'all', text: 'Send the same complaint to every office at once without saying so.', explain: 'This causes confusion. If you write to more than one office, say so.' },
        { id: 'wait', text: 'Wait until it gets worse.', explain: 'Delay rarely helps and you may miss a time limit.' },
        { id: 'post', text: 'Only post about it online.', explain: 'A post is not a complaint. Use the proper route too.' },
      ],
      answer: 'ask',
      why: 'When the ladder is unclear, finding the right forum is the first step.',
    },
    {
      type: 'match',
      prompt: 'Sort each fact: does it help you choose the next step, or not?',
      scenario: 'Round 7: reading the facts.',
      bins: [
        { id: 'helps', label: 'Helps choose the next step' },
        { id: 'noise', label: 'Does not change the route' },
      ],
      items: [
        { id: 'ack', text: 'Whether you got a complaint number', bin: 'helps', explain: 'Without it, it is hard to escalate or to prove you complained.' },
        { id: 'date', text: 'The date of the reply and the date on which a time limit started', bin: 'helps', explain: 'Time limits run from dates, so you must note them.' },
        { id: 'forum', text: 'Which office or body the problem is really about', bin: 'helps', explain: 'The forum decides the ladder.' },
        { id: 'anger', text: 'How angry the first officer sounded', bin: 'noise', explain: 'It may be upsetting, but it does not decide where to complain next.' },
      ],
      why: 'Acknowledgement, reply, dates and forum are the facts that decide the next step.',
    },
  ],
};
