// Spot the Fake Government Website: Digital Safety Challenge (#3019).
// Every website, phone call and message below is invented and described in words, so the game works with a
// screen reader. No real site, bank or portal is shown, and the game never asks for a password, OTP or card detail.
// It teaches habits (check the ending of the address, type it yourself, do not share an OTP, ask through a
// helpline listed on the official site). It does not promise that any single check proves a site is genuine.
export default {
  slug: 'spot-the-fake-government-website',
  issue: 3019,
  title: 'Spot the Fake Government Website: Digital Safety Challenge',
  summary:
    'Seven invented cases, all described in words, teach you to read a web address, spot an impersonating call or message, notice a suspicious payment page, protect your OTP, and check a site through a route you already trust. Nothing is typed, uploaded or paid in this game.',
  jurisdiction:
    'India. Government websites and helplines differ by department and State, so the examples here show habits, not a rule that fits every service.',
  fictional:
    'Every website address, caller, officer and message in this game is invented and written as plain text. No real site, bank or portal is shown, and the game never asks for a password, OTP or card detail. Domains that end in .example are not real addresses.',
  sources: [
    { label: 'Ministry of Electronics and Information Technology (cyber safety and digital services)', url: 'https://www.meity.gov.in/', checkedOn: '2026-12-10' },
    { label: 'National Cyber Crime Reporting Portal (where cyber fraud can be reported)', url: 'https://cybercrime.gov.in/', checkedOn: '2026-12-10' },
    { label: 'National Consumer Helpline (consumer complaints, including online fraud)', url: 'https://consumerhelpline.gov.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'match',
      prompt: 'Read each invented web address as text, from the right-hand end to the left. Sort it as "ends the way official sites end" or "warning sign in the address".',
      scenario:
        'Case 1: five invented addresses, each read out letter by letter. A screen reader may read dots as "dot". Government sites in India commonly end in gov.in or nic.in, but a good ending is a starting point for checking, not proof.',
      bins: [
        { id: 'ending', label: 'Ends the way official sites end (still verify)' },
        { id: 'warning', label: 'Warning sign in the address' },
      ],
      items: [
        { id: 'a', text: 'services dot examplestate dot gov dot in (an invented address)', bin: 'ending', explain: 'It ends in gov.in, the ending used by government bodies. The last part before it names the State. Still verify it by typing the address yourself or finding it on a page you already trust.' },
        { id: 'b', text: 'stateservices-portal-help dot example', bin: 'warning', explain: 'It ends in .example, not gov.in or nic.in. The extra words "portal" and "help" are used to look official. This is an invented practice address and not a real one.' },
        { id: 'c', text: 'examplestate-gov dot in dot claim-refund dot example', bin: 'warning', explain: 'The words gov and in appear in the middle, but the real ending is .example. Read from the right-hand end: the last part decides who owns the address.' },
        { id: 'd', text: 'examplestate dot gov-in dot example', bin: 'warning', explain: 'A dash was put where a dot belongs, so "gov-in" is only part of a name and the address ends in .example. A misplaced dot or dash is a common trick.' },
        { id: 'e', text: 'portal dot examplestate dot nic dot in (an invented address)', bin: 'ending', explain: 'It ends in nic.in, which is also used for government bodies. As with every address, check it on a page you already trust before you use it.' },
      ],
      why: 'Read the address from the right-hand end. Watch for extra words, a dash in place of a dot, and gov.in or nic.in placed in the middle instead of at the end. Some genuine services also use other addresses, so a different ending is a reason to check, not proof by itself.',
    },
    {
      type: 'choose',
      prompt: 'A caller says he is "Officer Rao" (an invented name) from a State scholarship cell. He says your scholarship will be cancelled in ten minutes unless you read out the six-digit code that has just arrived on your phone. What is the safest move?',
      scenario: 'Case 2: impersonation by phone. The caller sounds calm and knows your name. The code he asks for is a one-time password, an OTP.',
      options: [
        { id: 'hangup', text: 'End the call. Do not read the code to anyone. Then contact the scholarship office through the helpline printed on its official website, which you find yourself.', explain: 'Right. An OTP is meant only for you. Official offices do not ask for it over the phone. A real office can be reached on its own listed helpline, so you can check calmly.' },
        { id: 'read', text: 'Read the code out quickly, so the scholarship is not cancelled.', explain: 'The code lets a stranger approve something in your name, such as a payment. Urgency is the pressure the caller uses.' },
        { id: 'half', text: 'Read out only the first three digits to be careful.', explain: 'A part of a code can still help a fraudster. Do not share any part of it.' },
        { id: 'callback', text: 'Call back on the number the caller gives you to confirm he is genuine.', explain: 'That number leads to the same person. Use a number you found yourself on the official site.' },
      ],
      answer: 'hangup',
      why: 'An OTP should not be shared with someone who calls you, whatever name or post they give. Pressure to hurry is a warning sign in itself.',
    },
    {
      type: 'choose',
      prompt: 'A text message says: "Your subsidy is on hold. Open stateservices-portal-help dot example today and pay a small fee to release it." The sender name looks like a government office. What should you do?',
      scenario: 'Case 3: impersonation by message. The address in the message is an invented practice domain, written as plain text.',
      options: [
        { id: 'type', text: 'Do not open the link. Type the department\'s address yourself, or open it from a page you already trust, and check your subsidy status there or through its helpline.', explain: 'Right. A message can be sent by anyone, and the sender name can be made to look official. Reach the real service by a route you chose yourself.' },
        { id: 'open', text: 'Open the link, since the message knows about your subsidy.', explain: 'Scammers often use details from leaked lists. A message that knows a detail is not proof it is genuine.' },
        { id: 'forward', text: 'Forward the message to friends and ask them to try it first.', explain: 'This puts your friends at risk and spreads the message.' },
        { id: 'reply', text: 'Reply to the message with your bank details to confirm your identity.', explain: 'Bank details should not be sent in reply to an unexpected message.' },
      ],
      answer: 'type',
      why: 'Do not use the link in an unexpected message. Reach the service yourself, through an address you typed or found on a trusted official page.',
    },
    {
      type: 'match',
      prompt: 'Sort each feature of this invented payment page, described in words, as a warning sign or as something that may be normal.',
      scenario:
        'Case 4: a page asks you to pay a "release fee". The address bar reads pay-secure-fee dot example. The page has a large countdown timer reading ten minutes. It asks for your card number, card PIN and the six-digit code sent to your phone. It shows a government emblem in the corner and no receipt number or office address.',
      bins: [
        { id: 'warning', label: 'Warning sign' },
        { id: 'maybe', label: 'May be normal, so it does not decide anything alone' },
      ],
      items: [
        { id: 'domain', text: 'The address ends in .example, with no gov.in or nic.in part', bin: 'warning', explain: 'The address does not match a government body. Stop here and verify through a route you already trust.' },
        { id: 'timer', text: 'A countdown timer says the benefit is lost in ten minutes', bin: 'warning', explain: 'Fake pages use hurry to stop you thinking. Genuine offices state deadlines in a notice or on their own site.' },
        { id: 'pin', text: 'The page asks for the card PIN together with the code sent to your phone', bin: 'warning', explain: 'A PIN and a one-time code are your own approvals for a payment. A page that asks for both at once is a risk.' },
        { id: 'emblem', text: 'A government emblem appears in the corner of the page', bin: 'maybe', explain: 'Anyone can copy a picture, so an emblem proves nothing in either direction.' },
        { id: 'fee', text: 'The page says a fee applies to the service', bin: 'maybe', explain: 'Some services do have fees. What matters is whether the fee is listed on the department\'s own official site, reached by a route you trust.' },
      ],
      why: 'A single sign rarely decides it. Look at the address first, then at pressure, then at what the page asks for. A picture or logo cannot prove a site is genuine.',
    },
    {
      type: 'match',
      prompt: 'Sort each habit as "a safe habit with an OTP" or "a risky habit".',
      scenario: 'Case 5: OTP safety. An OTP is a one-time code sent to your phone or email so that you can approve an action that you started yourself.',
      bins: [
        { id: 'safe', label: 'Safe habit' },
        { id: 'risky', label: 'Risky habit' },
      ],
      items: [
        { id: 'caller', text: 'Reading the code aloud to a caller who says he is from the department', bin: 'risky', explain: 'You did not start this action. Official offices do not ask for an OTP by phone.' },
        { id: 'own', text: 'Typing the code yourself on a site you opened by typing its address, for an action you started', bin: 'safe', explain: 'You started it, you chose the site, and you are the one typing. That is what an OTP is for.' },
        { id: 'helper', text: 'Forwarding the code to a "helper" who says he will finish your form for you', bin: 'risky', explain: 'The code lets the helper act as you. A helper who needs your OTP is a warning sign.' },
        { id: 'helpline', text: 'Hanging up and calling the helpline listed on the official website instead', bin: 'safe', explain: 'You are choosing the number, so you know who you reach.' },
        { id: 'photo', text: 'Sending a screenshot of the message with the code to someone who asks for it', bin: 'risky', explain: 'A screenshot shows the code just as clearly as reading it out.' },
      ],
      why: 'An OTP is for you alone. If a code arrives that you did not ask for, or someone asks you to share it, stop and use the official helpline.',
    },
    {
      type: 'order',
      prompt: 'Put the steps in a sensible order for checking a government website that a message pointed you to.',
      scenario: 'Case 6: verifying a site. You have received a message about a department\'s service and you are not sure it is genuine.',
      steps: [
        { id: 'stop', text: 'Pause. Do not tap the link, pay or enter any detail' },
        { id: 'find', text: 'Find the department\'s address from a source you already trust, such as a printed official letter or the directory page on a known official site' },
        { id: 'type', text: 'Type that address yourself and read the ending of the address' },
        { id: 'helpline', text: 'Find the helpline listed on that site, call it, and ask whether the message and the service are genuine' },
        { id: 'use', text: 'Use the service only on the site you have checked, and keep any receipt or reference number' },
        { id: 'report', text: 'If the message turns out to be fake, report it through the official reporting route and delete it' },
      ],
      orderNote:
        'Departments and States offer different directories, helplines and reporting routes, so use the ones that the department\'s own site lists. A trusted source can be a letter you already have, a known official page, or an office you visit.',
      why: 'Checking by a route you choose yourself is stronger than judging how a page looks. A fake page can copy looks, but it cannot change who listed the helpline on the real site.',
    },
    {
      type: 'choose',
      prompt: 'Imran (invented) read out an OTP to a caller yesterday and then saw an unfamiliar payment from his account. What is a sensible next step?',
      scenario: 'Case 7: what to do after a mistake. The mistake is common, and speed matters because some banks and portals have time limits for reporting.',
      options: [
        { id: 'report', text: 'Contact his bank at once using the number on his card or the bank\'s official site, ask what can be done, and also report the fraud on the national cyber crime reporting portal or the helpline it lists.', explain: 'Right. Quick contact with the bank, through a number he found himself, gives the best chance of limiting the damage. The portal records the complaint with the authorities. Details and time limits differ by bank and case, so ask them.' },
        { id: 'wait', text: 'Wait a few days to see whether the payment disappears.', explain: 'Waiting wastes time that may matter.' },
        { id: 'caller', text: 'Call the same caller back and ask for the money.', explain: 'The caller is the person who took it. Another call gives them another chance.' },
        { id: 'shame', text: 'Say nothing, because it is embarrassing.', explain: 'Many people are caught by these calls. Telling the bank and the reporting portal is not something to hide.' },
      ],
      answer: 'report',
      why: 'If you have shared an OTP or paid on a doubtful page, contact your bank by a number you found yourself and report it. This game gives no legal or financial advice, so ask the bank or the reporting portal about your own case.',
    },
  ],
};
