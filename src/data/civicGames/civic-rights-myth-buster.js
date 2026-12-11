// Civic Rights Myth-Buster (#3023). Players sort short statements into True, False or It depends.
// Every explanation is general and points to an official page. Nothing here is legal advice, and no
// section numbers or amounts are stated: fees, forms and portals differ between the Centre and each State.
export default {
  slug: 'civic-rights-myth-buster',
  issue: 3023,
  title: 'Civic Rights Myth-Buster: True, False or It Depends?',
  summary:
    'Seven short rounds test common beliefs about the right to information, police safeguards, equality, legal aid, grievances, fees and documents. Some statements are true, some are false, and many depend on the service, the office or the State. Each answer points you to an official page.',
  jurisdiction:
    'India. The Constitution and central laws apply across India, but fees, forms, portals and office practice differ between the Centre and each State, so many answers here are "It depends".',
  fictional:
    'The people, helpers and offices in these rounds are invented. The game stores nothing, files nothing and gives no legal advice. For a real problem, read the official page for your service and State, or ask your District Legal Services Authority.',
  sources: [
    { label: 'RTI Online: central RTI portal', url: 'https://rtionline.gov.in/', checkedOn: '2026-12-10' },
    { label: 'India Code: central Acts, including the Right to Information Act, 2005', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
    { label: 'Legislative Department: the Constitution of India', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
    { label: 'National Legal Services Authority (NALSA): free legal aid', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Centralised Public Grievance Redress and Monitoring System (central government offices)', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
    { label: 'National Food Security Portal (ration cards are handled by State governments)', url: 'https://nfsa.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'match',
      prompt: 'Sort each statement into True, False or It depends.',
      scenario: 'Round 1: six statements about information, police safeguards and fees.',
      bins: [
        { id: 'true', label: 'True' },
        { id: 'false', label: 'False' },
        { id: 'depends', label: 'It depends' },
      ],
      items: [
        { id: 'rti-records', text: 'A request under the Right to Information Act asks for records that a public authority holds.', bin: 'true', explain: 'The Act is about access to information held on record. A request for an opinion or an explanation is a different matter. Read the Act on India Code and the rules of the authority you write to.' },
        { id: 'ask-why', text: 'A person who is detained by the police can ask why they are being detained.', bin: 'true', explain: 'Asking politely is a reasonable first step, and a person can also ask for a family member or friend to be informed. What the police must say, and when, depends on the situation and the law, so for a real case ask a lawyer or your District Legal Services Authority.' },
        { id: 'inform', text: 'A detained person has no right to ask that a family member or friend be told.', bin: 'false', explain: 'There are safeguards that include informing a family member or friend. The details depend on the law that applies. NALSA and the District Legal Services Authority can explain them in a real case.' },
        { id: 'rti-fee', text: 'RTI fees and forms are set by one rule that is the same for the Centre and every State.', bin: 'false', explain: 'The Act applies across India, but the fee, the mode of payment and the portal are set by the Centre and by each State. Check the rules of the authority you are writing to.' },
        { id: 'rti-refuse', text: 'A public authority may refuse part of an RTI request.', bin: 'depends', explain: 'The Act lists some exemptions, and an officer is expected to give a reason. Whether an exemption applies depends on the facts, and a person who disagrees can use the appeal route in the Act.' },
        { id: 'grievance-body', text: 'A complaint about a local office goes to the same grievance body in every State.', bin: 'depends', explain: 'Central offices use the central public grievance portal. State and local offices have their own grievance routes. Start with the office\'s own notice board or website, then use the route that page lists.' },
      ],
      why: 'Good sorting is slow sorting: some beliefs are plain facts, some are myths, and many depend on which office, which law and which State you mean.',
    },
    {
      type: 'choose',
      prompt: 'Statement: "Every RTI request must be filed on the central RTI Online portal." Is this True, False or It depends?',
      scenario: 'Round 2: Anita wants to ask her State\'s road department for records.',
      options: [
        { id: 't', text: 'True', explain: 'Not quite. The central portal serves central public authorities that are listed on it. It is not described as the only route for every authority in every State.' },
        { id: 'f', text: 'False', explain: 'A flat "False" is also too simple. For some central authorities the central portal is a route that exists. The answer depends on the authority.' },
        { id: 'd', text: 'It depends', explain: 'Right. The central RTI portal is for the central authorities it lists. States run their own portals or accept applications in other ways, and fees differ. Check the RTI page of the authority you want to write to.' },
      ],
      answer: 'd',
      why: 'The same Act applies across India, but the way to file and the fee differ by Centre and State. Look for the page of the authority itself.',
    },
    {
      type: 'choose',
      prompt: 'Statement: "The Constitution\'s equality article applies in the same way to every private choice, such as who a family invites to a wedding." Is this True, False or It depends?',
      scenario: 'Round 3: Salim and Devika argue about equality.',
      options: [
        { id: 't', text: 'True', explain: 'Not quite. The equality article is mainly a limit on what the State does, such as a government office, a public school or a law.' },
        { id: 'f', text: 'False', explain: 'Right. The equality article mainly applies to State action, not to every private choice. Other parts of the Constitution and other laws deal with some private settings, such as access to shops and public places, so the full picture is more detailed. Read the fundamental rights part of the Constitution on the Legislative Department page.' },
        { id: 'd', text: 'It depends', explain: 'There is nuance here, but for a private family choice such as a guest list the equality article does not work as a direct rule on the family. Other laws apply to certain public settings.' },
      ],
      answer: 'f',
      why: 'The equality article is mainly about State action. Whether a private act is covered depends on the setting and on other laws, so do not treat it as a rule for every private choice.',
    },
    {
      type: 'choose',
      prompt: 'Statement: "Free legal aid through a District Legal Services Authority is open to every person, whatever their circumstances." Is this True, False or It depends?',
      scenario: 'Round 4: Ravi hears about free legal aid at a community meeting.',
      options: [
        { id: 't', text: 'True', explain: 'Not quite. Legal aid is for those who qualify under the legal aid rules, and the categories are set out by law and by each State legal services authority.' },
        { id: 'f', text: 'False', explain: 'Not quite either. Free legal aid does exist, and many people can use it. A flat "False" would put off people who may qualify.' },
        { id: 'd', text: 'It depends', explain: 'Right. Free legal aid is available to people who qualify, and the categories can be checked with NALSA or the District Legal Services Authority. Do not assume you qualify or do not qualify: ask the authority.' },
      ],
      answer: 'd',
      why: 'Free legal aid is real, and it has qualifying rules. The authority, not a game or a helper, tells you whether you qualify.',
    },
    {
      type: 'choose',
      prompt: 'Statement: "A complaint on a public grievance portal forces the department to give the result the citizen asks for." Is this True, False or It depends?',
      scenario: 'Round 5: Meena has filed a complaint about a delayed service.',
      options: [
        { id: 't', text: 'True', explain: 'No. A grievance route sends the complaint to the office concerned and lets you follow it. It does not decide the result in advance.' },
        { id: 'f', text: 'False', explain: 'Right. A grievance portal is a way to be heard and to track the complaint. The department examines it under its own rules, and the result may differ from what the citizen hoped for. Keep the registration number and read the reply.' },
        { id: 'd', text: 'It depends', explain: 'The department\'s decision depends on the facts, but the portal itself does not force a particular result. The option that says the portal forces the result is false.' },
      ],
      answer: 'f',
      why: 'A grievance route gives you a record and a reply from the office. It is not a promise of the result you want. If you disagree with the reply, ask what the next step is.',
    },
    {
      type: 'choose',
      prompt: 'Statement: "A helper outside the office says the official fee is whatever he asks for to speed up your application." Is this True, False or It depends?',
      scenario: 'Round 6: Joseph is applying for a service at an invented ward office.',
      options: [
        { id: 't', text: 'True', explain: 'No. Fees for a government service are set by the department that runs it, and they are usually published on its notice board or portal.' },
        { id: 'f', text: 'False', explain: 'Right. A helper\'s demand is not the official fee. Ask the office or look at its notice board or portal for the fee, pay through the route it lists, and keep the receipt.' },
        { id: 'd', text: 'It depends', explain: 'The official fee depends on the service and the State, but the amount a helper names is not the same thing as the official fee.' },
      ],
      answer: 'f',
      why: 'Fees depend on the service and State, so check the office\'s own notice or portal. A helper\'s price is not the official fee.',
    },
    {
      type: 'match',
      prompt: 'Sort each statement about public services and documents into True, False or It depends.',
      scenario: 'Round 7: six statements about fees, cards and proofs.',
      bins: [
        { id: 'true', label: 'True' },
        { id: 'false', label: 'False' },
        { id: 'depends', label: 'It depends' },
      ],
      items: [
        { id: 'fee-state', text: 'The fee for a government service is set by the department or State that runs it, so it can differ between States.', bin: 'true', explain: 'Services run by different departments and States set their own fees. Check the department\'s notice board or portal.' },
        { id: 'ration-state', text: 'Ration cards are handled by State governments.', bin: 'true', explain: 'The National Food Security Portal explains that States handle the identification of households and the cards. Check your State\'s food and civil supplies department for local steps.' },
        { id: 'keep-receipt', text: 'Keeping the receipt or acknowledgement after you apply helps you follow up later.', bin: 'true', explain: 'The receipt or registration number is your record of what you submitted and when. Keep it with your application.' },
        { id: 'pay-agent', text: 'Paying a stranger outside the office without a receipt is as safe as paying at the official counter or portal.', bin: 'false', explain: 'Without a receipt you have no record of the payment, and the stranger is not the office. Use the payment route the office lists.' },
        { id: 'photo-id-address', text: 'Any government photo identity card can be used as proof of address.', bin: 'depends', explain: 'Which papers count as proof of address depends on the scheme, the department and the State. Read the service\'s own checklist.' },
        { id: 'same-papers', text: 'A scheme that runs in many States asks for the same papers in all of them.', bin: 'depends', explain: 'The central scheme guidelines may set a common base, but each State may add its own forms and papers. Check the State page of the scheme.' },
      ],
      why: 'A good habit: before you collect papers or pay anything, find the official page of the service in your own State, and keep every receipt.',
    },
  ],
};
