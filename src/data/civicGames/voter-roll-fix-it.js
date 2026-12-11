// Voter Roll Fix-It (#2983).
// People and cases below are INVENTED. This game teaches which KIND of electoral-roll action
// fits a situation. It does not name form numbers, dates or steps: the Election Commission
// publishes the current forms and processes, so read those. It is not an application.
export default {
  slug: 'voter-roll-fix-it',
  issue: 2983,
  title: 'Voter Roll Fix-It: new entry, correction, address shift or duplicate',
  summary:
    'Seven invented voters show how to pick the right electoral-roll action for a situation (adding a name, correcting a detail, moving to a new address, reporting a duplicate, or checking the status of an application) and how to stay safe while doing it.',
  jurisdiction:
    'India. The Election Commission of India and the State election offices publish the current forms, dates and steps for the electoral roll, and these can change. This game names no form numbers or deadlines, so check the official site for the current ones.',
  fictional:
    'Arjun, Fatima, Joel, Manju, Sandeep, Tara and Ravi are invented people in invented places. This game is not an application, collects no voter card details, and sends nothing anywhere.',
  sources: [
    {
      label: 'Election Commission of India (current forms and instructions for the electoral roll, and links to State election offices)',
      url: 'https://eci.gov.in/',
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
        'Match each invented voter to the kind of electoral-roll action their situation points to. Read the Election Commission site for the exact current form and steps.',
      scenario: 'Practice case 1: choosing the kind of action. This is a learning match, not an application.',
      bins: [
        { id: 'new', label: 'Add a new name to the roll' },
        { id: 'correct', label: 'Correct a detail on an existing entry' },
        { id: 'shift', label: 'Move an existing entry to a new address' },
        { id: 'delete', label: 'Report an entry that should not be there (for example a duplicate)' },
      ],
      items: [
        { id: 'arjun', text: 'Arjun recently became old enough to vote and is not on any roll', bin: 'new', explain: 'He is not yet listed, so he asks to be added. The age rules and the date used are on the official site.' },
        { id: 'fatima', text: 'Fatima is on the roll but her surname is misspelled', bin: 'correct', explain: 'She is already listed, so the detail is corrected on her existing entry.' },
        { id: 'joel', text: 'Joel moved to another town and is still listed at his old address', bin: 'shift', explain: 'He already has an entry, so he asks for it to move to his new address, not to be added again.' },
        { id: 'manju', text: 'Manju finds her name listed twice in the same area', bin: 'delete', explain: 'A person should be on the roll once. She reports the extra entry as the official process directs, so the correct entry stays.' },
      ],
      why: 'The first step is picking the right kind of action. Adding someone who is already listed, or correcting when you meant to move, creates new problems.',
    },
    {
      type: 'choose',
      prompt:
        'Sandeep wants to check whether his application to move his entry has been accepted. A page asks him to type his voter card number AND the one-time code sent to his phone to "see the status". The page address does not end in gov.in. What should he do?',
      scenario: 'Practice case 2: checking status. No card number or code is asked in this game.',
      options: [
        { id: 'type', text: 'Type both. The page looks like the real one.', explain: 'Looks can be copied easily. A fake page can steal a card number and a code.' },
        { id: 'official', text: 'Close the page and check status only on the official Election Commission or State election office channel, using the reference he got when he applied.', explain: 'Right. Use the official channel and the reference you were given.' },
        { id: 'friend', text: 'Send both to a friend who says he knows how to check.', explain: 'A one-time code should not be shared with anyone, even a friend.' },
        { id: 'ignore', text: 'Stop checking and assume it was done.', explain: 'Not checking can mean a wrong or missing entry stays on the roll. Check on the official channel.' },
      ],
      answer: 'official',
      why: 'Only the official Election Commission sites and offices should see your voter details. Be wary of any page or caller who asks for a code, and keep your application reference safe.',
    },
    {
      type: 'order',
      prompt:
        'Fatima\'s surname is misspelled on the roll. Put the steps for fixing it in a sensible order.',
      scenario: 'Practice case 3: correcting a detail.',
      steps: [
        { id: 'check', text: 'Look up her own entry on the official roll search and note exactly what is wrong' },
        { id: 'read', text: 'Read the Election Commission page for the current correction form and what papers it asks for' },
        { id: 'prepare', text: 'Prepare the supporting paper that shows the correct spelling' },
        { id: 'submit', text: 'Submit the correction through the official online route or the local election office, and keep the reference' },
        { id: 'track', text: 'Check status with the reference and confirm the corrected entry when it appears' },
      ],
      orderNote:
        'Online and in-person routes, forms and papers can change, and local offices may also hold camps. Follow the current official instructions for your State.',
      why: 'Checking first, reading the current instructions second and keeping a reference last turns a vague worry into a trackable request.',
    },
    {
      type: 'choose',
      prompt:
        'Joel moved from one town to another. He thinks, "I will just add myself as a new voter at the new address." Is that a good idea?',
      scenario: 'Practice case 4: moving house.',
      options: [
        { id: 'both', text: 'Yes. Being on two rolls is safer than none.', explain: 'A person should be on the roll once. A second entry can become a duplicate that has to be removed.' },
        { id: 'do-nothing', text: 'It is better to do nothing, because he can vote from anywhere.', explain: 'Voting is generally linked to the roll of your place. Check the official rules.' },
        { id: 'shift', text: 'It is better to ask for his existing entry to be moved to the new address, using the shifting process on the official site, so he is not on two rolls.', explain: 'Right. A shift keeps one entry and updates where it is.' },
        { id: 'friend-vote', text: 'Ask a relative at the old address to vote for him.', explain: 'Voting for someone else is wrong. Each voter votes for themselves only.' },
      ],
      answer: 'shift',
      why: 'The roll should have one entry per person. When you move, use the process meant for moving, and check the official site for the current form and steps.',
    },
    {
      type: 'choose',
      prompt:
        'Tara finds her name missing from the roll just before an invented local election, and a man outside the office offers to "get it added today for a fee". What is the wisest step?',
      scenario: 'Practice case 5: a missing name and a paid shortcut.',
      options: [
        { id: 'fee', text: 'Pay the fee. It is quick.', explain: 'A person outside the office cannot decide what goes on the roll, and the money may be lost.' },
        { id: 'skip', text: 'Skip it. One vote does not matter.', explain: 'Every vote counts and a roll problem is easiest to fix early. Check, then act.' },
        { id: 'fake-name', text: 'Ask a friend to enter her details under a relative\'s card.', explain: 'This is false use of someone else\'s details and can cause harm.' },
        { id: 'office', text: 'Go to the official election office or channel, ask how to add a name or why hers is missing, and note the date she asked.', explain: 'Right. Only the electoral registration process can add a name, and it is free to ask. The cut-off dates before an election differ, so ask early.' },
      ],
      answer: 'office',
      why: 'Adding or changing a name is done only by the official process, and it is best to act early, before the dates for an election.',
    },
    {
      type: 'match',
      prompt:
        'Ravi is helping his neighbours. Sort each action into safe or one to avoid when dealing with the electoral roll.',
      scenario: 'Practice case 6: staying safe. No voter card number is asked in this game.',
      bins: [
        { id: 'safe', label: 'Safe habit' },
        { id: 'avoid', label: 'Avoid' },
      ],
      items: [
        { id: 'official-site', text: 'Use only the Election Commission or State election office site or office to apply', bin: 'safe', explain: 'Official channels are the only ones that can change the roll.' },
        { id: 'share-code', text: 'Read out the one-time code from the phone to a helper over a call', bin: 'avoid', explain: 'A one-time code is a key to your account. Do not read it out to anyone.' },
        { id: 'ref', text: 'Keep the reference number of your application private and safe', bin: 'safe', explain: 'You need it to check status and to follow up.' },
        { id: 'photo-card', text: 'Post a photo of the voter card online to ask for help', bin: 'avoid', explain: 'The card shows your details, and they can be misused. Share only with the official office.' },
      ],
      why: 'Your voter details and one-time codes are for the official channel only. A helper can show you where to go without ever seeing the code.',
    },
    {
      type: 'choose',
      prompt:
        'Arjun submitted his request and was given a reference number. Weeks later nothing has happened. What is a sensible next step?',
      scenario: 'Practice case 7: following up.',
      options: [
        { id: 'status-then-office', text: 'Check status on the official channel using his reference, then contact the local election office with the reference if it still shows no change, and use the grievance route if there is no reply.', explain: 'Right. The reference ties every step together, and there is an escalation route after the local office.' },
        { id: 'resubmit', text: 'Resubmit many times so one goes through.', explain: 'Repeated requests can create confusion. Check the status first.' },
        { id: 'give-up', text: 'Assume the request failed and stop trying.', explain: 'Do not guess. Check the status first.' },
        { id: 'pay', text: 'Pay someone to push the file.', explain: 'A paid push is not part of the process and may be a fraud.' },
      ],
      answer: 'status-then-office',
      why: 'Keep the reference, check status on the official channel and escalate step by step. The simulation here is not an application, so nothing you tried in this game was sent anywhere.',
    },
  ],
};
