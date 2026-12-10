// Know Your Police Rights (#2985).
// General information only, taught through calm invented scenes. This is NOT legal advice and
// it never suggests resisting or obstructing the police. Laws and procedures are updated, so
// the lesson ends in "get free legal help from your District Legal Services Authority".
export default {
  slug: 'police-rights',
  issue: 2985,
  title: 'Know Your Police Rights: calm scenes and safe habits',
  summary:
    'IN AN EMERGENCY, call the national emergency number (112) or go to the nearest safe place. For legal help in a real situation, contact free legal aid (NALSA or your District Legal Services Authority). Then practise seven calm, invented scenes: staying polite, asking the reason, not signing what you have not read, contacting someone, getting legal aid and writing down what happened.',
  jurisdiction:
    'India. This is general information, not legal advice. Criminal law and police procedure are set by central and State law, have been updated recently and can change, so details can differ. For a real situation, ask a lawyer or free legal aid.',
  fictional:
    'Rina, Salim, Pooja, Gopal, Yusuf, Kavya and Mukesh are invented people. The Riverside Police Station and every scene are made up for practice. Nothing here is a real case, a script or a way to avoid the law.',
  sources: [
    {
      label: 'National Legal Services Authority (free legal aid and how to reach your District Legal Services Authority)',
      url: 'https://nalsa.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'National Human Rights Commission, India (complaints about human rights violations)',
      url: 'https://nhrc.nic.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'India Code, the official database of central laws (read current texts here)',
      url: 'https://www.indiacode.nic.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'Ministry of Home Affairs, Government of India',
      url: 'https://www.mha.gov.in/',
      checkedOn: '2026-12-10',
    },
  ],
  rounds: [
    {
      type: 'choose',
      prompt:
        'First, a safety check. In a practice scene Rina sees someone being badly hurt on the road in front of her. What should come before anything else?',
      scenario: 'Practice case 1: urgent help comes first. In a real emergency do not stop to play a game.',
      options: [
        { id: 'record', text: 'Take a long video and post it online.', explain: 'Help for the person comes first, and posting can harm them or others.' },
        { id: 'call', text: 'Call the national emergency number (112) or get help from the nearest safe place, and stay safe.', explain: 'Right. Urgent help for people in danger comes before any other step.' },
        { id: 'wait', text: 'Wait to see if someone else calls.', explain: 'Others may be thinking the same. Call if you can do so safely.' },
        { id: 'argue', text: 'Argue with the people near the scene about who is at fault.', explain: 'This does not help the injured person. Make the call first.' },
      ],
      answer: 'call',
      why: 'In an emergency, call 112 or reach safety and help first. Everything else in this game is for calm situations. This is general information and not legal advice, and free legal aid is available if you need to speak to a lawyer.',
    },
    {
      type: 'order',
      prompt:
        'Salim is asked to stop and answer a few questions at an invented checkpoint near Riverside Police Station. Put the calm steps in a sensible order.',
      scenario: 'Practice case 2: a routine stop.',
      steps: [
        { id: 'stop', text: 'Stop where you are asked to and stay calm, with your hands visible' },
        { id: 'polite', text: 'Be polite, and ask the officer\'s name and the reason for the stop' },
        { id: 'answer', text: 'Answer basic questions about who you are, and show what is lawfully asked of you' },
        { id: 'unsure', text: 'If you are unsure about something, say so politely and ask whether you can contact a family member or a lawyer' },
        { id: 'note', text: 'Afterwards, write down the time, place, names or numbers you saw, and what was said' },
      ],
      orderNote:
        'What police may ask for depends on the situation and the law at the time. Staying calm and not obstructing is a safe habit; ask legal aid for specifics.',
      why: 'Calm and polite is safer than confrontation. Asking the reason, staying cooperative and writing things down afterwards protects you and everyone else.',
    },
    {
      type: 'match',
      prompt:
        'Pooja is learning how to behave in a police interaction. Sort each action into calm and safe, or one that could make things worse.',
      scenario: 'Practice case 3: choices in the moment.',
      bins: [
        { id: 'calm', label: 'Calm and safe' },
        { id: 'worse', label: 'Could make things worse' },
      ],
      items: [
        { id: 'ask-reason', text: 'Ask politely what the reason for the stop is', bin: 'calm', explain: 'Asking is reasonable, and a calm tone keeps the conversation steady.' },
        { id: 'run', text: 'Run away or push past an officer', bin: 'worse', explain: 'This can lead to danger and to new charges. Stay where you are and ask for help properly.' },
        { id: 'tamper', text: 'Hide or change papers or a phone before an officer sees them', bin: 'worse', explain: 'This is obstructing and can cause more trouble. Be honest, and ask legal aid about your rights.' },
        { id: 'legal-aid', text: 'Ask whether you can contact a lawyer or your local free legal aid office', bin: 'calm', explain: 'Seeking legal help is a normal and lawful step.' },
        { id: 'record-details', text: 'Remember names, numbers and times, and write them down once you are safe', bin: 'calm', explain: 'Facts written soon after are more reliable than memory later.' },
      ],
      why: 'Staying calm and lawful protects you. Know your rights, but never use force or deceit. If something feels wrong, seek legal help afterwards.',
    },
    {
      type: 'choose',
      prompt:
        'Gopal is at the invented Riverside Police Station to give a statement. He is handed a paper in a language he reads slowly and told to sign at the bottom. What is a sensible response?',
      scenario: 'Practice case 4: signing a statement.',
      options: [
        { id: 'read', text: 'Politely ask to read it, or to have it read out in a language he understands, before signing, and ask for a copy if he is entitled to one.', explain: 'Right. Understanding what you sign is a sound habit, and legal aid can say what copy you may ask for.' },
        { id: 'sign-quick', text: 'Sign quickly so he can go home.', explain: 'Signing something you have not understood can be hard to undo.' },
        { id: 'tear', text: 'Tear the paper up.', explain: 'This would be destroying a paper and will only make things worse.' },
        { id: 'blank', text: 'Sign a blank page to save time.', explain: 'Signing a blank page lets someone else fill it in. Do not do this.' },
      ],
      answer: 'read',
      why: 'Read what you sign, ask for explanations, and never sign blank pages. If you feel pressured, say you would like to speak to a lawyer or legal aid.',
    },
    {
      type: 'choose',
      prompt:
        'Yusuf\'s brother has been taken to the invented Riverside Police Station and the family is not told why. Which step is helpful and calm?',
      scenario: 'Practice case 5: a family member is detained.',
      options: [
        { id: 'crowd', text: 'Bring a large crowd to the station to demand his release.', explain: 'This can raise tension and does not help. Calm requests do.' },
        { id: 'bribe', text: 'Offer money to be told or to have him let out.', explain: 'Offering money is a wrong act in itself and can cause more trouble.' },
        { id: 'politely-ask', text: 'Go calmly to the station, ask politely where he is and on what grounds, and say the family wants to contact a lawyer.', explain: 'Right. In general a person held is to be told the grounds, and may contact a lawyer. Legal aid can advise on the current law.' },
        { id: 'wait-silent', text: 'Wait at home and say nothing.', explain: 'Asking early is better. Ask calmly and seek legal help.' },
      ],
      answer: 'politely-ask',
      why: 'Calmly asking where a person is and on what grounds, and seeking a lawyer, are lawful steps. Free legal aid exists for people who cannot afford a lawyer: ask your District Legal Services Authority.',
    },
    {
      type: 'choose',
      prompt:
        'Kavya went to the invented Riverside Police Station to report a theft. The officer says, "Come back tomorrow." What is a sensible step?',
      scenario: 'Practice case 6: reporting a crime.',
      options: [
        { id: 'leave', text: 'Leave and drop the matter.', explain: 'There are other routes if a report is not taken. Do not give up at the first no.' },
        { id: 'pay', text: 'Pay to have it registered.', explain: 'Paying is a wrong act and not part of the process.' },
        { id: 'shout', text: 'Shout until the officer gives in.', explain: 'This can turn an ordinary request into a conflict. Calm and written is stronger.' },
        { id: 'written', text: 'Calmly ask whether she can give her complaint in writing, ask for a copy or receipt for it, and if it is still not taken, ask legal aid or a senior officer about the next level.', explain: 'Right. A written complaint with a receipt is a record. State procedures for escalation differ, so ask legal aid.' },
      ],
      answer: 'written',
      why: 'Report calmly, put it in writing, ask for a receipt and know that other steps exist if you are refused. Ask legal aid or a lawyer for the current procedure in your State.',
    },
    {
      type: 'match',
      prompt:
        'Mukesh was stopped and questioned for an hour in a practice scene. Afterwards he wants to write down what happened. Sort each detail into whether it is worth noting or not.',
      scenario: 'Practice case 7: writing down details safely, once you are somewhere safe.',
      bins: [
        { id: 'note', label: 'Worth noting down' },
        { id: 'skip', label: 'Not needed or not safe to collect' },
      ],
      items: [
        { id: 'time-place', text: 'The date, time and place of the stop', bin: 'note', explain: 'These details anchor the record and help others find the facts.' },
        { id: 'who', text: 'The names or badge numbers you saw, and any vehicle number', bin: 'note', explain: 'These help identify who was involved. Note only what you saw plainly.' },
        { id: 'what-said', text: 'What was asked and said, in your own words, and who else saw it', bin: 'note', explain: 'Your own account soon after is useful for a lawyer or legal aid.' },
        { id: 'follow-photo', text: 'Following the officer to take photos of their private life', bin: 'skip', explain: 'This is unsafe and could cause trouble for you. Note only what happened in the incident.' },
      ],
      why: 'A short, honest note of what happened, written soon after and kept private, helps a lawyer or legal aid worker advise you. This is general information and not legal advice.',
    },
  ],
};
