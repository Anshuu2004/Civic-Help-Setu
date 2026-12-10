// Pension Pathways (#2981).
// Profiles, schemes and offices below are INVENTED. Real pension schemes (central, State and
// local) have their own eligibility, amounts and yearly steps, so the lesson is to match a
// situation to the right KIND of pension and to read the current rules of YOUR State.
export default {
  slug: 'pension-pathways',
  issue: 2981,
  title: 'Pension Pathways: match the situation to the right kind of pension',
  summary:
    'Six invented cases help older adults and their families tell apart the kinds of pension (from an employer, from a central or State social scheme, or from a local body), spot when a yearly proof of being alive is needed, and report a payment that has stopped.',
  jurisdiction:
    'India. Pension schemes differ between the central government, each State and local bodies, and each one sets its own eligibility, amounts and renewal steps, which can change. Nothing here says anyone qualifies for anything. Read the current rules of your own scheme and State.',
  fictional:
    'Kamla, Bashir, Thomas, Parvati and Iqbal are invented people. The schemes and offices named in the cases are made up for practice.',
  sources: [
    {
      label: 'Department of Rural Development, Government of India (national social assistance schemes are listed here; pensions differ by State)',
      url: 'https://rural.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'Department of Social Justice and Empowerment, Government of India (welfare schemes for senior citizens and others)',
      url: 'https://socialjustice.gov.in/',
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
        'Match each invented person to the kind of pension information they should look for first. This is a way to know where to read, not a decision about who qualifies.',
      scenario: 'Practice case 1: profiles. Each pension kind has its own rules, which differ by State.',
      bins: [
        { id: 'employer', label: 'Pension from a former employer or service' },
        { id: 'social', label: 'A social assistance or welfare pension run by a central or State scheme' },
        { id: 'local', label: 'Support offered by a local body or local office' },
      ],
      items: [
        { id: 'kamla', text: 'Kamla worked for many years in a government department and has retired', bin: 'employer', explain: 'A pension linked to a job is usually handled through the office she retired from, so she should read that office\'s pension papers.' },
        { id: 'bashir', text: 'Bashir is an older man with a small income and no job pension, and wants to know what social schemes exist in his State', bin: 'social', explain: 'Welfare pensions for older people are set by scheme and State. He should read his State social welfare department notice. Whether he qualifies depends on that scheme.' },
        { id: 'thomas', text: 'Thomas hears that his village panchayat has a small support programme for senior residents', bin: 'local', explain: 'Local programmes are set by the local body, so he should ask the panchayat office what exists and what it requires.' },
        { id: 'parvati', text: 'Parvati is a widow and wants to know whether a widow pension exists in her State', bin: 'social', explain: 'Some States have such schemes, but each sets its own conditions. She should ask her State social welfare office. Qualifying depends on the scheme.' },
      ],
      why: 'Pension is not one thing. Knowing whether yours comes from a past job, a State or central scheme, or a local body tells you whose notice to read and whose office to ask.',
    },
    {
      type: 'choose',
      prompt:
        'Iqbal wants to apply for a pension. A man at the market says, "Pay me and I will make sure you qualify." What is the best response?',
      scenario: 'Practice case 2: eligibility.',
      options: [
        { id: 'pay', text: 'Pay him, since he says he can arrange it.', explain: 'Nobody outside the scheme can decide eligibility, and a payment may be lost or lead to false papers.' },
        { id: 'skip', text: 'Decide he cannot qualify and not apply at all.', explain: 'He cannot know until he reads the rules and asks. Do not rule yourself out without checking.' },
        { id: 'fake', text: 'Ask the man to prepare a paper that shows an older age so Iqbal fits.', explain: 'A false paper is a serious wrong act and can lead to the pension being refused or stopped.' },
        { id: 'read', text: 'Read the official notice for the scheme, or ask the scheme office, and apply through the official channel. The scheme decides who qualifies.', explain: 'Right. Eligibility is decided by the scheme\'s rules and office, not by a middleman, and applying is free to ask about.' },
      ],
      answer: 'read',
      why: 'No one can promise a pension, and eligibility is decided by the scheme\'s own rules. Use the official notice and office, and never use false papers.',
    },
    {
      type: 'choose',
      prompt:
        'Kamla receives a monthly pension from the invented "Hillview Pension Office". She hears that pensioners must "prove they are alive" each year. What is a sensible way to find out whether and how this applies to her?',
      scenario: 'Practice case 3: a yearly proof of being alive, often called a life certificate.',
      options: [
        { id: 'friend', text: 'Do what her neighbour did, because it worked for them.', explain: 'Her neighbour may be on a different scheme with a different method and date.' },
        { id: 'official', text: 'Ask the office or bank that pays her pension, or read its notice, for whether a yearly proof is needed, by what date and in what ways she can give it.', explain: 'Right. Each scheme or paying office sets this, including any options for people who cannot travel.' },
        { id: 'ignore', text: 'Ignore it. If it matters, someone will fix it.', explain: 'If a yearly step is missed, a payment can be held up. Find out in good time.' },
        { id: 'share-otp', text: 'Give her bank code and details to a caller who says he will complete it for her.', explain: 'Do not share codes or bank details with a caller. Use the paying office directly.' },
      ],
      answer: 'official',
      why: 'Whether a yearly proof is needed, the date and how to give it depend on the scheme and the paying office. Ask them directly, and ask what help exists if you cannot travel.',
    },
    {
      type: 'choose',
      prompt:
        'Thomas\'s invented pension has not arrived for two months. He is worried but does not know what to do first. What is a good first step?',
      scenario: 'Practice case 4: a payment that has stopped.',
      options: [
        { id: 'wait', text: 'Wait a few more months in case it resumes.', explain: 'Waiting can make a small problem larger. A missed payment is usually something to ask about.' },
        { id: 'tell-all', text: 'Give his bank code to anyone who offers to restart the payment.', explain: 'A code is a key to the account. Never hand it over.' },
        { id: 'crowd', text: 'Gather a crowd and shout outside the office.', explain: 'Calm, documented requests work better, and a written complaint leaves a record.' },
        { id: 'check-first', text: 'Check his own bank passbook or account, then ask the pension office or paying bank why it stopped, and note the date, the name of the person and any reference given.', explain: 'Right. Many stops have a simple cause such as a missing yearly step or a change in bank details, and asking finds it.' },
      ],
      answer: 'check-first',
      why: 'Find out why before assuming the worst. Keep a note of what you were told and when, which is useful if you need to complain further.',
    },
    {
      type: 'order',
      prompt:
        'Thomas\'s pension office could not explain the stopped payment. Put the steps for reporting non-payment in a sensible order.',
      scenario: 'Practice case 5: reporting non-payment, step by step.',
      steps: [
        { id: 'collect', text: 'Write down the pension reference, the months missed and the dates and names of earlier conversations' },
        { id: 'office', text: 'Ask the paying office or bank for a written reason and an acknowledgement' },
        { id: 'senior', text: 'If there is no answer, write to the next higher office named on the scheme notice' },
        { id: 'portal', text: 'If the issue still remains, use the government grievance portal or the State grievance system and note the complaint number' },
        { id: 'follow', text: 'Follow up using that number, and ask a family member or a local helper to go with him if travelling is hard' },
      ],
      orderNote:
        'Escalation levels, forms and time limits differ by scheme and State. Use the route your scheme names, and keep a copy of every letter.',
      why: 'Writing facts down, asking in writing and moving up a level at a time gives the system a record to act on.',
    },
    {
      type: 'choose',
      prompt:
        'Parvati\'s granddaughter helps her apply online. A website asks for her bank PIN to "verify the pension". What should they do?',
      scenario: 'Practice case 6: protecting an older person\'s details.',
      options: [
        { id: 'stop', text: 'Stop, close the page, and use the scheme\'s own government site or office. Do not share a PIN or code with anyone.', explain: 'Right. A request for a PIN is a warning sign. Use the official channel only.' },
        { id: 'enter', text: 'Enter the PIN. It looks official.', explain: 'A bank PIN is for the bank alone. No genuine scheme form needs it.' },
        { id: 'half', text: 'Enter only half the PIN.', explain: 'Any part of a PIN can help someone misuse it.' },
        { id: 'sms', text: 'Send the PIN by message to the helper so she can enter it.', explain: 'A PIN should stay with its owner.' },
      ],
      answer: 'stop',
      why: 'Older adults are often targeted by fake pension calls and sites. Keep PINs and one-time codes private, and use only official government sites.',
    },
  ],
};
