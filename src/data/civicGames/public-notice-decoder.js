// Public Notice Decoder: Find the Action, Date and Authority (#3020).
// Every notice below is written out in the scenario text so a screen reader reads it as plain text. The authority,
// the venues, the people and the Act named in the notices are invented, and the dates are written as "the 5th of
// the month named in the notice" so no real calendar year is implied. The game teaches how to find the parts of a
// notice. It does not interpret any law: when a notice mentions an Act or an appeal, the answer is to read the
// notice's own appeal line and ask the office or legal aid.
export default {
  slug: 'public-notice-decoder',
  issue: 3020,
  title: 'Public Notice Decoder: Find the Action, Date and Authority',
  summary:
    'Eight rounds use four short invented notices to practise finding who issued it, who is affected, the effective date, the action asked of you, the venue, the deadline and the appeal contact. One round shows a scanned copy with unclear characters, where the right move is to ask the office to confirm.',
  jurisdiction:
    'India. Notices, time limits and appeal routes differ by department, municipality and State, so the invented notices here show how to read, not what any real rule says.',
  fictional:
    'The Riverbend Town Council, its officers, the streets, the venues, the dates and the Act named in these notices are all invented. This game gives no legal advice and does not interpret any law. For a real notice, read its own appeal line and ask the issuing office or your District Legal Services Authority.',
  sources: [
    { label: 'Centralized Public Grievance Redress and Monitoring System (where grievances about offices can be lodged)', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
    { label: 'National Legal Services Authority (free legal aid information)', url: 'https://nalsa.gov.in/', checkedOn: '2026-12-10' },
    { label: 'India Code (the official place to read Central Acts in full)', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  ],
  rounds: [
    {
      type: 'choose',
      prompt: 'Read Notice A (invented). Who issued it?',
      scenario:
        'Notice A. Heading: "Riverbend Town Council, Water Supply Section". Body: "Public notice. Water supply to Lanes 4 to 9 of Ward 12 will be stopped from the 5th of the month named in this notice, between 9 in the morning and 5 in the evening, for pipe repair. Residents should store water in advance. Queries may be made to the Assistant Engineer, Water Supply Section, Room 3, Town Council Office. Issued by order of the Executive Officer, Riverbend Town Council."',
      options: [
        { id: 'council', text: 'Riverbend Town Council, through its Water Supply Section, by order of the Executive Officer.', explain: 'Right. The issuing body is named in the heading and again at the end. The Assistant Engineer is only the contact for queries.' },
        { id: 'engineer', text: 'The Assistant Engineer, because his office is named.', explain: 'He is named as the contact for queries, not as the issuer.' },
        { id: 'residents', text: 'The residents of Ward 12.', explain: 'The residents are the people the notice is addressed to, not the ones who issued it.' },
        { id: 'unknown', text: 'The notice does not say, so it cannot be read.', explain: 'The heading and the closing line both name the body.' },
      ],
      answer: 'council',
      why: 'Look at the heading and at the closing line. The issuer is the body that gives the order, which can differ from the person you are told to contact.',
    },
    {
      type: 'match',
      prompt: 'Sort each phrase from Notice A (invented) under the part of the notice it answers.',
      scenario:
        'Notice A, as above: water supply to Lanes 4 to 9 of Ward 12 will be stopped from the 5th of the month named in this notice, between 9 in the morning and 5 in the evening, for pipe repair. Residents should store water in advance. Queries to the Assistant Engineer, Water Supply Section, Room 3, Town Council Office.',
      bins: [
        { id: 'affected', label: 'Who is affected' },
        { id: 'date', label: 'Effective date and time' },
        { id: 'action', label: 'Action asked of you' },
        { id: 'contact', label: 'Where to ask questions' },
      ],
      items: [
        { id: 'a', text: 'Lanes 4 to 9 of Ward 12', bin: 'affected', explain: 'The notice limits itself to these lanes. If your home is outside them, this notice does not describe your supply, but you can still ask the office.' },
        { id: 'b', text: 'From the 5th of the month named in this notice, between 9 in the morning and 5 in the evening', bin: 'date', explain: 'This gives the day and the hours when the stoppage applies.' },
        { id: 'c', text: 'Residents should store water in advance', bin: 'action', explain: 'This is the one thing the notice asks residents to do.' },
        { id: 'd', text: 'Assistant Engineer, Water Supply Section, Room 3, Town Council Office', bin: 'contact', explain: 'This is the person and place for queries about the notice.' },
      ],
      why: 'Most notices answer the same questions: who is affected, when, what to do, and where to ask. Find each answer in the text before you act.',
    },
    {
      type: 'choose',
      prompt: 'Notice B (invented) is addressed to shop owners on Market Lane. Meena runs a tea stall on Market Lane but her name is not in the notice. What is the best move?',
      scenario:
        'Notice B. Heading: "Riverbend Town Council, Estate Section". Body: "Notice to occupiers of the stalls on the footpath of Market Lane, numbered 1 to 14. The stalls are to be removed from the footpath within 15 days of the date of this notice. Date of this notice: the 10th of the month named in the notice. Any occupier who disagrees may send a written appeal as described in the appeal line below to the Commissioner, Room 8, Town Council Office, within 30 days. Appeal line: Appeals under section 7 of the Riverbend Local Markets Act (an invented Act) are to be sent in writing to the Commissioner."',
      options: [
        { id: 'ask', text: 'Check whether her stall is among those numbered 1 to 14 and, if the notice does not make that clear, ask the Estate Section to confirm in writing whether it applies to her.', explain: 'Right. The notice names stalls by number, so she should compare. If it is unclear, asking the issuing office and getting the answer in writing protects her.' },
        { id: 'ignore', text: 'Ignore it, because her name is not written in it.', explain: 'The notice names stalls by number, not names. Missing a notice that applies to her would be costly.' },
        { id: 'remove', text: 'Remove her stall at once without checking.', explain: 'She may not be covered, and acting without checking can cost her income.' },
        { id: 'guess', text: 'Ask neighbouring shops what they think and follow them.', explain: 'Neighbours can guess wrongly. The issuing office is the one that can say what the notice covers.' },
      ],
      answer: 'ask',
      why: 'A notice is addressed by group, number or place. If you are not sure whether you are covered, ask the issuing office to confirm in writing.',
    },
    {
      type: 'choose',
      prompt: 'Notice B (invented) says the stalls are to be removed "within 15 days of the date of this notice", and the date of the notice is the 10th of the month named in it. What is a careful way to find the deadline?',
      scenario: 'The notice also says appeals must be sent "within 30 days". The notice does not say whether the last day counts, or whether holidays are skipped.',
      options: [
        { id: 'count', text: 'Note the date of the notice, count the days as the notice says, write down the date you get, and ask the Estate Section to confirm the last date in writing if the counting is unclear.', explain: 'Right. The notice gives its own starting date and number of days. If a detail such as holidays or the last day is unclear, the issuing office can confirm it.' },
        { id: 'receipt', text: 'Start counting from the day you happened to read it, whichever date that is.', explain: 'This notice says days run from its own date. Your reading date can be later than the notice date.' },
        { id: 'wait', text: 'Wait until the 15th day and see whether anyone comes.', explain: 'The time limit applies whether or not anyone visits.' },
        { id: 'law', text: 'Decide yourself how the Act counts the days.', explain: 'Reading and applying an Act is for the office or legal aid, not for guesses.' },
      ],
      answer: 'count',
      why: 'Find the starting date, find the number of days, write the date down, and ask for written confirmation if anything is unclear. Do not rely on your own reading of the law.',
    },
    {
      type: 'choose',
      prompt: 'Notice B (invented) mentions "section 7 of the Riverbend Local Markets Act" and an "appeal line". Meena wants to know what her rights are. What is the best way to use the notice?',
      scenario: 'Meena is worried and wants a quick answer. She does not have a lawyer.',
      options: [
        { id: 'line', text: 'Read the notice\'s own appeal line, note who the appeal goes to and the number of days, and ask the issuing office or the District Legal Services Authority (see the National Legal Services Authority site) about her options.', explain: 'Right. The notice tells her where and how to appeal. For what the Act means for her case, the office or free legal aid can help. This game does not interpret the Act.' },
        { id: 'internet', text: 'Search the internet for a summary of the Act and decide her rights from that.', explain: 'A summary may be about a different State or version, and may be out of date. The issuing office and legal aid can speak about her case.' },
        { id: 'friend', text: 'Follow the advice of a friend who has dealt with a different notice.', explain: 'Every notice has its own dates and appeal line.' },
        { id: 'drop', text: 'Skip the appeal line, since it is only a formality.', explain: 'The appeal line says how and when to appeal. Skipping it could cost her the chance.' },
      ],
      answer: 'line',
      why: 'When a notice mentions an Act or an appeal, read its own appeal line and ask the office or free legal aid. A notice game, or a stranger online, cannot tell you what an Act means for your own case.',
    },
    {
      type: 'choose',
      prompt: 'Notice C (invented) was photographed and the photo has some smudged characters. What is the best next step?',
      scenario:
        'Notice C is described as a scanned copy. The text reads: "Riverbend Town Council. Public hearing on the proposed bus stand at Hillview Road will be held on the 1?th of the month named in the notice at Community Hall, Sector ?. Written objections may be sent to the Hearing Clerk by the 2?th." The characters shown as a question mark are smudged in the scan, so the second digit of the hearing date, the sector number and the second digit of the last date are unclear. The copy may also have been changed by software that reads scans, so some other characters may be wrong too.',
      options: [
        { id: 'confirm', text: 'Ask the issuing office to confirm the exact date, the venue and the last date for objections, and ask for a clearer copy or a written confirmation.', explain: 'Right. Smudged digits and software that reads scans can change a number. The issuing office can confirm the correct details, and a written reply gives you proof.' },
        { id: 'guess', text: 'Pick the most likely digits and plan around them.', explain: 'One wrong digit could mean a missed hearing or a missed last date.' },
        { id: 'skip', text: 'Skip the hearing because the notice is unclear.', explain: 'An unclear copy is a reason to ask, not to stay away.' },
        { id: 'neighbour', text: 'Use the dates a neighbour remembers.', explain: 'Memory can be wrong. Ask the office that issued it.' },
      ],
      answer: 'confirm',
      why: 'When a scan, photograph or text-reading tool leaves unclear characters, do not guess. Ask the issuing office to confirm the details and ask for the answer in writing.',
    },
    {
      type: 'match',
      prompt: 'Read Notice D (invented) and sort each detail under the part of the notice it answers.',
      scenario:
        'Notice D. Heading: "Riverbend Town Council, Planning Section". Body: "Notice of public hearing. A hearing on the proposed bus stand at Hillview Road will be held on the 18th of the month named in this notice at 11 in the morning at the Council Hall, First Floor, Riverbend Town Council Office. Residents of Hillview Road and the two lanes next to it may attend. Written objections should reach the Hearing Clerk, Room 2, Planning Section, by the 12th of the same month. Appeals against the final decision are to be made as described in the appeal line at the foot of the notice."',
      bins: [
        { id: 'venue', label: 'Venue and time' },
        { id: 'deadline', label: 'Deadline' },
        { id: 'who', label: 'Who may attend or is affected' },
        { id: 'appeal', label: 'Appeal' },
      ],
      items: [
        { id: 'a', text: 'The 18th of the month named in the notice, at 11 in the morning, Council Hall, First Floor', bin: 'venue', explain: 'The date, hour and hall together say where and when the hearing is.' },
        { id: 'b', text: 'Written objections should reach the Hearing Clerk by the 12th of the same month', bin: 'deadline', explain: 'The 12th comes before the hearing on the 18th. Objections have an earlier deadline than the hearing date.' },
        { id: 'c', text: 'Residents of Hillview Road and the two lanes next to it', bin: 'who', explain: 'This says who may attend. If you live nearby but not on these lanes, ask the Planning Section whether you can attend.' },
        { id: 'd', text: 'Appeals against the final decision are to be made as described in the appeal line at the foot of the notice', bin: 'appeal', explain: 'The notice points to its own appeal line. Read that line, and ask the office or legal aid if you are unsure.' },
      ],
      why: 'A notice can hold more than one date. Note the deadline for objections and the date of the hearing separately, and read the appeal line for the way to appeal.',
    },
    {
      type: 'order',
      prompt: 'Put the steps for handling a public notice in a sensible order.',
      scenario: 'You have found a notice pinned to the wall of your building, or you have received one in a message.',
      steps: [
        { id: 'read', text: 'Read the whole notice, including the heading and the closing lines' },
        { id: 'who', text: 'Write down who issued it, who it is for, and whether it covers you' },
        { id: 'dates', text: 'Write down every date and time, such as the effective date, the hearing and the last date for objections' },
        { id: 'unclear', text: 'Mark anything unclear, such as smudged digits or a missing date, and ask the issuing office to confirm it in writing' },
        { id: 'act', text: 'Do what the notice asks before the earliest deadline, and keep a copy or photograph of the notice' },
        { id: 'appeal', text: 'If you disagree, read the notice\'s own appeal line and ask the office or legal aid how to appeal in time' },
      ],
      orderNote:
        'Offices and notices differ, and some ask for steps in another order, for example an appeal that must be filed before any other action. The notice itself and the issuing office decide what applies to you.',
      why: 'Reading the whole notice, writing down dates and asking early leave you the most time. Keep a copy of the notice and of any reply.',
    },
  ],
};
