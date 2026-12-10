// Birth Certificate Journey (#2982).
// The registrars, evidence lists and steps below are INVENTED. In real life the registrar, the
// time limit, the evidence and the approving authority for late registration differ by State
// and locality, so no single process is claimed. The lesson is to name which journey you are on
// and then read YOUR State's and registrar's current rules.
export default {
  slug: 'birth-certificate-journey',
  issue: 2982,
  title: 'Birth Certificate Journey: register, correct or get a copy',
  summary:
    'Seven invented family stories show four different journeys: registering a new birth, registering late, correcting a record, and asking for another copy. Each journey has its own local registrar route, its own kinds of evidence and its own follow-up.',
  jurisdiction:
    'India. Births are registered under a national law, but each State and local registrar sets its own forms, evidence, time limits, fees and who can approve late registration. Nothing here is a real checklist. Read the rules of your own State and registrar.',
  fictional:
    'Anita, Jabbar, Lucy, Vishal, Hema, Dev and Noor are invented people. The Riverside Registrar Office, the Northfield Hospital and every list are made up for practice.',
  sources: [
    {
      label: 'Civil Registration System, Registrar General of India (birth and death registration, with links by State)',
      url: 'https://crsorgi.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'India Code, the official database of central laws (for the text of the registration law)',
      url: 'https://www.indiacode.nic.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'CPGRAMS, the Government of India public grievance portal',
      url: 'https://pgportal.gov.in/',
      checkedOn: '2026-12-10',
    },
  ],
  rounds: [
    {
      type: 'match',
      prompt:
        'Four invented families come to the Riverside Registrar Office. Match each situation to the journey it needs.',
      scenario: 'Practice case 1: naming the journey. The names of the journeys are general; the steps for each differ by State.',
      bins: [
        { id: 'new', label: 'Registering a recent birth' },
        { id: 'late', label: 'Registering a birth after the usual time has passed (delayed registration)' },
        { id: 'correct', label: 'Correcting a mistake on an existing record' },
        { id: 'copy', label: 'Asking for another copy of a record that already exists' },
      ],
      items: [
        { id: 'anita', text: 'Anita\'s baby was born last week at Northfield Hospital and has no record yet', bin: 'new', explain: 'A new birth is usually reported to the registrar for the place of birth, often through the hospital. Ask which route your State uses.' },
        { id: 'jabbar', text: 'Jabbar\'s son is 9 years old and his birth was never registered', bin: 'late', explain: 'Registering after the usual time is called delayed registration. It often needs more evidence and a different approval, which differs by State.' },
        { id: 'lucy', text: 'Lucy found a spelling error in her daughter\'s name on the record', bin: 'correct', explain: 'A mistake on a record is fixed through the correction route. The evidence and the approving office depend on the State and the kind of error.' },
        { id: 'vishal', text: 'Vishal lost the certificate but knows the birth was registered', bin: 'copy', explain: 'The record exists, so he asks for another copy of it. He does not register again.' },
      ],
      why: 'Naming the journey first is half the work. A new birth, a delayed one, a correction and a copy each go to a different step and need different papers.',
    },
    {
      type: 'choose',
      prompt:
        'Hema\'s daughter was born at home in a village. Her family has no hospital papers. Which first step is most useful?',
      scenario: 'Practice case 2: a birth at home.',
      options: [
        { id: 'skip', text: 'Do nothing. A child without a certificate has no future problems.', explain: 'A birth record is often needed later for school, benefits and papers. It is easier to arrange early.' },
        { id: 'local', text: 'Ask the village or ward registrar, or the local office that handles registration, how a home birth is reported and which evidence they accept.', explain: 'Right. The local registrar is the authority, and the way a home birth is reported can differ by State and locality.' },
        { id: 'agent', text: 'Pay an agent who says he can issue a certificate quickly with no questions.', explain: 'A certificate that did not come from the registrar can be false and cause trouble. Use the registrar.' },
        { id: 'borrow', text: 'Use the hospital papers of a neighbour\'s child of the same age.', explain: 'Using another child\'s papers is false and can cause trouble for the family. Do not do it.' },
      ],
      answer: 'local',
      why: 'The registrar for your area is the one who decides the route and the evidence. Start by asking them, and note who you spoke to.',
    },
    {
      type: 'match',
      prompt:
        'Jabbar needs delayed registration for his son. The invented Riverside office tells him it wants evidence from a few different categories. Sort each paper into the category it supports.',
      scenario: 'Practice case 3: delayed registration. The categories are invented examples. Your State has its own list.',
      bins: [
        { id: 'event', label: 'Shows the birth happened (event)' },
        { id: 'parent', label: 'Shows who the parents are' },
        { id: 'place', label: 'Shows where it happened' },
      ],
      items: [
        { id: 'vaccine', text: 'An early vaccination card with the child\'s date of birth', bin: 'event', explain: 'An early record made by a third party supports the date of the birth.' },
        { id: 'parent-id', text: 'The parents\' own identity papers', bin: 'parent', explain: 'They link the applicants to the child as parents.' },
        { id: 'school', text: 'A school admission entry giving the date of birth', bin: 'event', explain: 'It is another independent record, though it may be less strong than one made at the time of birth.' },
        { id: 'midwife', text: 'A statement from the village health worker who attended the birth', bin: 'place', explain: 'A person who was present can support where and how the birth happened. How such statements are accepted depends on the State.' },
      ],
      why: 'Delayed registration usually asks for more evidence and a different approval than registering on time. What counts, who approves and the steps all differ by State, so ask the registrar for the written list.',
    },
    {
      type: 'order',
      prompt:
        'Lucy found a spelling error in her daughter\'s name. Put the steps for the correction journey in a sensible order.',
      scenario: 'Practice case 4: correcting a record.',
      steps: [
        { id: 'find', text: 'Check exactly what the record says and what it should say' },
        { id: 'ask', text: 'Ask the registrar which kind of correction it is and which papers and form the State asks for' },
        { id: 'evidence', text: 'Gather the evidence the registrar names, such as an older record with the correct spelling' },
        { id: 'apply', text: 'Apply as the registrar directs and get an acknowledgement' },
        { id: 'check-new', text: 'When the corrected record is issued, check every detail before leaving' },
      ],
      orderNote:
        'Small errors and bigger changes may go through different routes, and the approving authority differs by State. Follow what your registrar tells you.',
      why: 'A correction is its own journey. Knowing exactly what is wrong and what proves it makes the request simple to decide.',
    },
    {
      type: 'choose',
      prompt:
        'Dev needs another copy of his daughter\'s birth certificate and the invented Riverside office is far from where they now live. What is a sensible first step?',
      scenario: 'Practice case 5: asking for a copy after moving.',
      options: [
        { id: 'new-reg', text: 'Register the birth again where they now live.', explain: 'A birth is recorded where it was registered. A second registration can create a conflicting record.' },
        { id: 'ask-where', text: 'Ask the registrar of the original place, or the official civil registration site, whether copies can be requested online or by post, and what details they need.', explain: 'Right. Many States have ways to request copies without travelling, but the method depends on the State.' },
        { id: 'photoshop', text: 'Ask a shop to make a new certificate from a photo of the old one.', explain: 'A made-up certificate is false. Only the registrar can issue one.' },
        { id: 'give-up', text: 'Give up. A copy can only be had by going in person.', explain: 'That is not necessarily true. Ask about options before deciding.' },
      ],
      answer: 'ask-where',
      why: 'The record stays with the registrar who made it. Ask them, or the official site, about the route for copies.',
    },
    {
      type: 'choose',
      prompt:
        'Noor\'s daughter is a few days old and the family has not yet chosen a name. The hospital asks about registration. What should Noor do?',
      scenario: 'Practice case 6: a baby with no name yet.',
      options: [
        { id: 'wait-forever', text: 'Wait until a name is chosen, however long it takes.', explain: 'Delays can bring extra steps. Ask the registrar what to do about the name.' },
        { id: 'ask-name', text: 'Ask the hospital or registrar how to register now when the name is not decided, and whether the name can be added later and by what steps.', explain: 'Right. Many places allow the name to be added later, but how and until when differs by State.' },
        { id: 'any-name', text: 'Write any name now to finish quickly and change it whenever.', explain: 'Changing later can need a correction process. Ask the registrar first.' },
        { id: 'skip', text: 'Skip registration because there is no name.', explain: 'The birth should still be reported. Ask how.' },
      ],
      answer: 'ask-name',
      why: 'Do not let a missing detail stop you from registering the birth. Ask the registrar how the gap can be filled later.',
    },
    {
      type: 'choose',
      prompt:
        'Anita\'s application at the invented Riverside office has been pending for a long time, and the clerk says "come back later" each visit. What should she do next?',
      scenario: 'Practice case 7: a stuck application.',
      options: [
        { id: 'trail', text: 'Ask for the acknowledgement or reference, note the dates of each visit, ask in writing when it will be done, and if there is no reply use the next level or the grievance portal.', explain: 'Right. A paper trail and a calm escalation are the most effective tools.' },
        { id: 'paid', text: 'Pay a small amount to the clerk to speed things up.', explain: 'Paying to speed things up is wrong and can harm her case. Use the official route.' },
        { id: 'keep-going', text: 'Keep returning without any record of the visits.', explain: 'Without a record it is hard to show what has happened.' },
        { id: 'post', text: 'Post the clerk\'s name and photo online.', explain: 'This can create trouble for her and does not move the file. Use the official grievance route.' },
      ],
      answer: 'trail',
      why: 'A pending file is a matter for the registrar and, above them, the grievance system. Keep your acknowledgement number, ask in writing and escalate step by step.',
    },
  ],
};
