// Queue Smart (#2977).
// The office, the service and the checklist below are invented. The lesson is the habit of
// preparing a visit from YOUR service's own notice, not a claim about any real counter.
export default {
  slug: 'queue-smart',
  issue: 2977,
  title: 'Queue Smart: prepare for a government counter visit',
  summary:
    'Six invented cases show how to get ready for a counter visit so you do not need a second trip: read the notice, sort papers into originals and copies, check fees only from the official notice, plan for accessibility, and ask for a written acknowledgement.',
  jurisdiction:
    'India. Papers, fees, appointment rules and office hours are set by each service and each State, so every checklist here is invented. Read the notice of YOUR service.',
  fictional:
    'Latha, Farid, Mohan, Rekha and Chandran are invented people. The Riverside Service Centre and its checklist are made up for practice. No real fee, timing or form is stated here.',
  sources: [
    {
      label: 'Department of Administrative Reforms and Public Grievances, Government of India (citizen service and grievance reform)',
      url: 'https://darpg.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'CPGRAMS, the Government of India public grievance portal',
      url: 'https://pgportal.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'RTI Online, the portal for filing Right to Information requests to central public authorities',
      url: 'https://rtionline.gov.in/',
      checkedOn: '2026-12-10',
    },
  ],
  rounds: [
    {
      type: 'order',
      prompt:
        'Latha must visit the invented "Riverside Service Centre" to apply for a service. Put her preparation steps in a sensible order.',
      scenario: 'Practice case 1: getting ready before leaving home.',
      steps: [
        { id: 'notice', text: 'Read the official notice or website page for that exact service' },
        { id: 'list', text: 'Write a short list of the papers, copies and fee details the notice mentions' },
        { id: 'gather', text: 'Gather the papers and tick each one off the list' },
        { id: 'questions', text: 'Write down the questions you still have for the counter' },
        { id: 'go', text: 'Go to the office and keep the acknowledgement you are given' },
      ],
      orderNote:
        'Some services need an appointment or an online step first, and that differs by service and State. Reading the official notice first is a good habit everywhere.',
      why: 'A repeat trip usually happens because something on the notice was missed. Starting from the notice, and not from memory or a friend, prevents most of them.',
    },
    {
      type: 'match',
      prompt:
        'Farid has his invented Riverside checklist open. Sort each item into the kind of preparation it needs.',
      scenario: 'Practice case 2: originals, copies and things to check. The checklist is invented.',
      bins: [
        { id: 'original', label: 'Carry the original, kept safe, to be shown' },
        { id: 'copy', label: 'Carry a clear photocopy to hand over' },
        { id: 'check', label: 'Check on the notice before leaving home' },
      ],
      items: [
        { id: 'idcard', text: 'The photo identity card the checklist names, to be seen by the clerk', bin: 'original', explain: 'The clerk compares the card with your face and details, so the original is shown. It is handed back to you.' },
        { id: 'idcopy', text: 'A photocopy of that same card for the office file', bin: 'copy', explain: 'Offices usually keep a copy for the file. Handing over a copy keeps your original safe.' },
        { id: 'fee', text: 'Whether the service has a fee, how much, and how it is paid', bin: 'check', explain: 'Fee details belong to your service and State. Read them on the official notice instead of guessing.' },
        { id: 'hours', text: 'The counter days and hours for this service', bin: 'check', explain: 'Timings differ by office and can change. Check the notice or ask the office, then confirm again close to the day.' },
        { id: 'form', text: 'The application form the notice names, filled in clearly', bin: 'copy', explain: 'The office keeps the form. Make a copy for yourself before you hand the original form in, if the notice allows it.' },
      ],
      why: 'Originals are shown and kept by you, copies are handed over, and facts such as fees and timings come from the notice. Sorting papers this way saves a second trip.',
    },
    {
      type: 'choose',
      prompt:
        'Mohan reads that his invented service has a fee. A man outside the Riverside office says, "Give me the fee here, I will take it inside and save you the queue." What should Mohan do?',
      scenario: 'Practice case 3: paying a fee.',
      options: [
        { id: 'official', text: 'Pay only at the counter or payment method named on the official notice, and keep the receipt.', explain: 'Right. The notice tells you where and how to pay, and a receipt is your proof that you paid.' },
        { id: 'handover', text: 'Give him the cash. It saves time.', explain: 'Cash handed to a stranger is easy to lose, and you may never get a receipt. The time saved is not worth the risk.' },
        { id: 'friend', text: 'Ask a friend what they paid last year and carry that amount.', explain: 'Fees can change, and a friend may have used a different service or State. Read the current notice.' },
        { id: 'bargain', text: 'Offer a smaller amount and ask the man to arrange a discount.', explain: 'A real fee is not negotiated outside the office. This can also get you into trouble.' },
      ],
      answer: 'official',
      why: 'Pay only through the official channel and keep the receipt. If a charge is not on the notice, ask the office to show you where it is written.',
    },
    {
      type: 'choose',
      prompt:
        'Rekha uses a wheelchair and plans to visit the invented Riverside office. She is not sure she can reach the counter on the upper floor. What is the most useful step before travelling?',
      scenario: 'Practice case 4: accessibility.',
      options: [
        { id: 'just-go', text: 'Travel there and hope the staff will sort it out.', explain: 'Staff may be willing to help, but a surprise at the door can waste a whole trip and a day.' },
        { id: 'send-another', text: 'Send a neighbour with all her papers instead, without telling the office.', explain: 'Some services need the applicant present, and papers carried by someone else may not be accepted. Ask first.' },
        { id: 'skip', text: 'Decide that the service is closed to her and give up.', explain: 'Offices are expected to serve everyone. Not being sure is a reason to ask, not to give up.' },
        { id: 'ask-first', text: 'Contact the office or its helpline first, say what help she needs, and ask how to reach the counter or whether the visit can be arranged another way.', explain: 'Right. Asking ahead lets the office plan, and you can also ask whether someone else can attend for you and which papers they would need.' },
      ],
      answer: 'ask-first',
      why: 'Access needs are best raised before the visit. Ask about the route, assistance, a helper accompanying you, or another way to submit, and note the name of the person who answers.',
    },
    {
      type: 'choose',
      prompt:
        'Chandran reaches the counter and the clerk says one paper is missing and he should come back next week. He wants to avoid another wasted trip. What should he ask for?',
      scenario: 'Practice case 5: a missing paper at the counter.',
      options: [
        { id: 'just-leave', text: 'Nothing. He should leave quickly so the queue can move.', explain: 'He would go home with no record of the problem, and could repeat the same mistake next week.' },
        { id: 'argue', text: 'Argue loudly until the clerk accepts the application anyway.', explain: 'This rarely helps and can make staff less willing to help. Stay calm and ask clear questions.' },
        { id: 'written', text: 'Ask which paper is missing and why it is needed, ask for it in writing or marked on his checklist, and ask for an acknowledgement or token for the visit.', explain: 'Right. A named paper and a written note turn a vague no into a clear to-do list.' },
        { id: 'guess-agent', text: 'Go to a paid agent who says he can fix it with no questions.', explain: 'Official steps are free to ask about. A "no questions" shortcut can lead to altered or false papers.' },
      ],
      answer: 'written',
      why: 'Ask what is missing, why, and where to get it, and keep something in writing. If you feel you were wrongly turned away, you can ask for the reason in writing and use the office grievance route.',
    },
    {
      type: 'choose',
      prompt:
        'After submitting, Latha is given a slip with a number but no date and no stamp. The invented clerk is already calling the next person. What is the best next step?',
      scenario: 'Practice case 6: before leaving the counter.',
      options: [
        { id: 'accept', text: 'Put the slip in her bag and leave. A number is enough.', explain: 'Without a date or stamp the slip may be hard to use if she needs to follow up. Check it before you leave.' },
        { id: 'photo-only', text: 'Throw the slip away and trust that the office will remember her.', explain: 'The slip is her proof of submission. Keep it safe.' },
        { id: 'check-politely', text: 'Politely ask that the date and office stamp be added, read it back once, and take a photo or copy of it for herself.', explain: 'Right. A clear acknowledgement with a date, a number and the name of the service is what you use for any follow-up.' },
        { id: 'post-online', text: 'Post a photo of the slip, with her number visible, on social media.', explain: 'Slip numbers can be used to look up your case. Keep acknowledgement numbers private.' },
      ],
      answer: 'check-politely',
      why: 'Keep the acknowledgement safe and private, and use the number only with the official channel. If the service does not respond in the time it names, the grievance portals in the sources can be used to follow up.',
    },
  ],
};
