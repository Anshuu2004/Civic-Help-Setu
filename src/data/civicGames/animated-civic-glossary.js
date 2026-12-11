// Animated Civic Glossary (#3017). There is no animation in the engine, so each term is explained as a short
// "first this, then this" text that takes about 20 seconds to read aloud, with a plain-letters
// pronunciation hint. The meanings here are plain-language aids, not legal definitions: they can differ by
// State and by department, so the game sends the player to the form or the official page of the office.
export default {
  slug: 'animated-civic-glossary',
  issue: 3017,
  title: 'Animated Civic Glossary: eight government terms in 20 seconds',
  summary:
    'Eight terms you meet on government forms: affidavit, domicile, gazette, grievance, appeal, attestation, mutation and acknowledgement. Each is explained in a short first-this-then-this text with a pronunciation hint, then you match terms to meanings, choose the right meaning in a sentence, and put the steps after submitting an application in order.',
  jurisdiction:
    'India. These are plain-language meanings for learning. A term can mean slightly different things in different States and departments, so read the form or the official page of the office you deal with.',
  fictional:
    'Tara, Kabir, Nisha, Omar and the offices in these examples are invented. The game files nothing and sends nothing anywhere. It does not give legal definitions or advice.',
  sources: [
    { label: 'India Code: central laws and rules', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
    { label: 'Legislative Department: Constitution of India', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
    { label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
    { label: 'Ministry of Housing and Urban Affairs', url: 'https://mohua.gov.in/', checkedOn: '2026-12-10' },
    { label: 'RTI Online: central RTI portal', url: 'https://rtionline.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'match',
      prompt: 'Terms 1 to 4. Match each term to its plain meaning.',
      scenario:
        'Four short clips, in words. Clip 1: a person signs a paper in front of an officer. Clip 2: a person shows a home in one State. Clip 3: a printed notice is released by the government. Clip 4: a person writes about a problem with a service. Match each clip to its term.',
      bins: [
        { id: 'oath', label: 'A written statement that the person signs and swears or affirms is true' },
        { id: 'home', label: 'The place a person treats as their permanent home for the purposes of a State' },
        { id: 'notice', label: 'An official publication where the government prints notices, rules and orders' },
        { id: 'complaint', label: 'A complaint about a service or an official' },
      ],
      items: [
        { id: 'affidavit', text: 'Affidavit (say af-i-DAY-vit)', bin: 'oath', explain: 'First a person writes down facts, then signs them in front of an authorised officer, such as a notary or a magistrate, saying that they are true. Which papers need one and which officer can take it differ by State and office.' },
        { id: 'domicile', text: 'Domicile (say DOM-i-sile)', bin: 'home', explain: 'First a person settles in a State, then an office may issue a certificate saying that the State is their home for the purposes of a rule such as admission or a job. The papers asked for and the length of stay differ by State.' },
        { id: 'gazette', text: 'Gazette (say guh-ZET)', bin: 'notice', explain: 'First a government decides a notice, a rule or an appointment, then it is printed in the official gazette so that anyone can read it. There are central and State gazettes, and they can be found on official sites.' },
        { id: 'grievance', text: 'Grievance (say GREE-vuns)', bin: 'complaint', explain: 'First a person faces a problem with a service, then they send a complaint to the office or to an official grievance portal, so that the matter is recorded. The portal and the process differ by department.' },
      ],
      why: 'Each term is a small habit: swear a statement, show a home, publish a notice, record a complaint. The details differ by State and department, so read the form.',
    },
    {
      type: 'match',
      prompt: 'Terms 5 to 8. Match each term to its plain meaning.',
      scenario:
        'Four short clips, in words. Clip 1: a person asks a higher office to look again at a decision. Clip 2: a person signs on a photocopy. Clip 3: a land record shows a new name after a sale. Clip 4: a slip with a number is handed back after a form is submitted. Match each clip to its term.',
      bins: [
        { id: 'again', label: 'Asking a higher authority to review a decision' },
        { id: 'copy', label: 'Confirming that a copy matches the original' },
        { id: 'record', label: 'Updating an official property or land record after a change of owner' },
        { id: 'receipt', label: 'A slip or message that shows an application was received' },
      ],
      items: [
        { id: 'appeal', text: 'Appeal (say uh-PEEL)', bin: 'again', explain: 'First a person receives a decision they disagree with, then they ask a higher authority to review it, within the route and time that the rules set. The route and time differ by law and State.' },
        { id: 'attestation', text: 'Attestation (say at-es-TAY-shun)', bin: 'copy', explain: 'First a person makes a photocopy, then someone confirms by signing that it matches the original. Some forms accept self-attestation, and some ask for an officer to attest. Read what your form says.' },
        { id: 'mutation', text: 'Mutation (say myoo-TAY-shun)', bin: 'record', explain: 'First a property changes hands, then the revenue or municipal record is updated to show the new owner. The process and the name of the office differ by State. It is separate from registering the sale.' },
        { id: 'acknowledgement', text: 'Acknowledgement (say ak-NOL-ij-ment)', bin: 'receipt', explain: 'First a person submits an application, then the office gives back a slip or message with a number to show it was received. Keep it. It is not a decision on the application.' },
      ],
      why: 'These four terms come up after the first step. Know which one you hold: a request to review, a signed copy, an updated record or a receipt.',
    },
    {
      type: 'choose',
      prompt: 'Tara gets a printed notice titled "Notification" that says it appeared in the official gazette. What does that tell her?',
      scenario:
        'Panel 1: Tara holds a paper at a library desk. Panel 2: The top of the paper names a ministry and a date. Panel 3: A line says "Published in the Gazette". Panel 4: She wonders what the gazette is. Choose what she concludes in Panel 5.',
      options: [
        { id: 'published', text: 'The notice was published in the official publication of the government, so she can look for it on the official gazette site to compare.', explain: 'Right. A gazette (guh-ZET) is where governments publish notices, rules and orders. She can compare her copy with the published one.' },
        { id: 'private', text: 'The notice is a private message that only she can read.', explain: 'A gazette notice is a public publication.' },
        { id: 'receipt', text: 'It is a receipt for her own application.', explain: 'A receipt is an acknowledgement. A gazette notice is a public announcement.' },
        { id: 'court', text: 'It is a court summons ordering her to appear.', explain: 'A gazette notice is not a summons to a person. It is a general publication.' },
      ],
      answer: 'published',
      why: 'The gazette is a public record of notices. If a paper looks doubtful, compare it with the one on the official site.',
    },
    {
      type: 'choose',
      prompt: 'Kabir was told his application was refused, and he disagrees. Which word best describes asking a higher authority to review the decision?',
      scenario:
        'Panel 1: Kabir reads a refusal letter at his door. Panel 2: The letter says the application is rejected. Panel 3: A line in the letter says where to write if he disagrees. Panel 4: He wonders what to call this step. Choose the term in Panel 5.',
      options: [
        { id: 'appeal', text: 'Appeal (say uh-PEEL)', explain: 'Right. An appeal goes to a higher authority to review the decision. The letter or the rules name the authority and the time to use.' },
        { id: 'affidavit', text: 'Affidavit (say af-i-DAY-vit)', explain: 'An affidavit is a signed statement of facts. It could be part of an appeal, but it is not the appeal.' },
        { id: 'acknowledgement', text: 'Acknowledgement (say ak-NOL-ij-ment)', explain: 'An acknowledgement shows that a paper was received. It does not review a decision.' },
        { id: 'domicile', text: 'Domicile (say DOM-i-sile)', explain: 'Domicile relates to a permanent home in a State, not to a review.' },
      ],
      answer: 'appeal',
      why: 'Read the refusal letter closely, since it usually says where an appeal goes. A grievance is a complaint about service. An appeal is a request to review a decision.',
    },
    {
      type: 'choose',
      prompt: 'Nisha bought a flat, and the sale deed is signed. A friend says that the municipal record still shows the old owner. What is the step called that updates the record?',
      scenario:
        'Panel 1: Nisha holds the sale papers outside a flat. Panel 2: A friend points out that the property tax bill still carries the earlier name. Panel 3: She asks at the local office. Panel 4: A clerk uses a word she has not heard. Choose the word in Panel 5.',
      options: [
        { id: 'mutation', text: 'Mutation (say myoo-TAY-shun)', explain: 'Right. Mutation means updating the revenue or municipal record to show the new owner. The office and the papers differ by State.' },
        { id: 'attestation', text: 'Attestation (say at-es-TAY-shun)', explain: 'Attestation means confirming that a copy matches an original. It does not change a record.' },
        { id: 'gazette', text: 'Gazette (say guh-ZET)', explain: 'A gazette is a publication of notices, not a step on a property record.' },
        { id: 'grievance', text: 'Grievance (say GREE-vuns)', explain: 'A grievance is a complaint. It is not the name of the record update.' },
      ],
      answer: 'mutation',
      why: 'Mutation is a record update that follows a change of owner. Registering a sale and updating the record can be two different steps, so ask the local office which papers it needs.',
    },
    {
      type: 'choose',
      prompt: 'Omar submits a form, and the clerk hands back a slip with a number and a date. What is the slip?',
      scenario:
        'Panel 1: Omar hands a form across a counter. Panel 2: The clerk stamps a slip and writes a number on it. Panel 3: The clerk gives it to him. Panel 4: Omar wonders whether this means the application is approved. Choose the best description in Panel 5.',
      options: [
        { id: 'ack', text: 'An acknowledgement (say ak-NOL-ij-ment). It shows the form was received, and it is not a decision. He should keep it and quote the number.', explain: 'Right. The slip is a receipt. A decision comes later. Quote the number when you follow up.' },
        { id: 'approval', text: 'An approval, so he can now use the service.', explain: 'A slip with a number shows receipt only. The office decides later.' },
        { id: 'attest', text: 'An attestation of his documents.', explain: 'An attestation confirms that a copy matches an original. This slip does not do that.' },
        { id: 'gazette', text: 'A gazette notice about his case.', explain: 'A gazette notice is a public publication. This slip is a private receipt.' },
      ],
      answer: 'ack',
      why: 'An acknowledgement proves that you submitted, and it is the number you quote later. It does not say what the decision will be.',
    },
    {
      type: 'order',
      prompt: 'Put the usual steps after you submit an application in order, from submitting to a possible appeal.',
      scenario:
        'First-this-then-this, in six frames. Frame 1: you submit the form and copies. Frame 2: you receive an acknowledgement with a number. Frame 3: the office checks the papers and may ask for attested copies or an affidavit. Frame 4: the office decides. Frame 5: you get the decision in writing. Frame 6: if you disagree, you may use an appeal or a grievance route.',
      steps: [
        { id: 'submit', text: 'Submit the form with the papers asked for' },
        { id: 'ack', text: 'Receive an acknowledgement with a number, and keep it' },
        { id: 'check', text: 'The office checks the papers, and may ask for attested copies or an affidavit' },
        { id: 'decide', text: 'The office decides and tells you in writing' },
        { id: 'review', text: 'If you disagree, use the appeal or grievance route named in the letter or the rules' },
      ],
      orderNote:
        'Steps, names and time limits differ by State, department and service. Some offices check papers before issuing a receipt, and some services have no appeal route. Read the official page of your service.',
      why: 'The slip comes early and the decision comes later. Keep the acknowledgement number and every letter, since they are what you quote if you need to follow up.',
    },
  ],
};
