// Constitutional Environmental Health Rights and Public Authority Accountability Guide (#2971).
// It routes a local environmental concern to the likely responsible body and helps the person keep careful,
// dated observations. It never infers an individual's illness or cause from ambient measurements, never replaces
// emergency or health services or a statutory inspection, and does not state any pollutant standard.
const SOURCES = [
  { label: 'Constitution of India: official text, Legislative Department', url: 'https://legislative.gov.in/constitution-of-india/', checkedOn: '2026-12-10' },
  { label: 'India Code: central Acts and their current text', url: 'https://www.indiacode.nic.in/', checkedOn: '2026-12-10' },
  { label: 'Ministry of Environment, Forest and Climate Change', url: 'https://moef.gov.in/', checkedOn: '2026-12-10' },
  { label: 'Centralised Public Grievance Redress and Monitoring System', url: 'https://pgportal.gov.in/', checkedOn: '2026-12-10' },
];

const A21 = {
  ref: 'Article 21',
  kind: 'fundamental',
  why: 'Courts have read a right to a healthy environment, and to clean air and water, into the right to life and personal liberty.',
  limits: 'This is a principle developed by courts. It does not set a specific standard, and what it requires in a given case depends on the facts and on the specific laws and rules.',
};
const A48A = {
  ref: 'Articles 48A and 51A(g)',
  kind: 'directive',
  why: 'Article 48A directs the State to protect and improve the environment. Article 51A(g) makes it a fundamental duty of every citizen to protect and improve the natural environment.',
  limits: 'Article 48A is a Directive Principle and Article 51A(g) is a duty, so neither is directly enforceable like a Fundamental Right. They are often cited with Article 21.',
};
const A47 = {
  ref: 'Article 47',
  kind: 'directive',
  why: 'The State is to regard raising the level of nutrition and standard of living and the improvement of public health as among its primary duties.',
  limits: 'A Directive Principle guides the State and is not directly enforceable.',
};
const EPA = {
  ref: 'Environment (Protection) Act, 1986',
  kind: 'statutory',
  why: 'It empowers the central government to take measures to protect and improve the environment, and rules under it cover subjects such as hazardous waste, bio-medical waste, solid waste and noise.',
  limits: 'The rules and their standards are amended from time to time, so the current version should be checked on India Code and the Ministry of Environment, Forest and Climate Change site.',
};
const WATER = {
  ref: 'Water (Prevention and Control of Pollution) Act, 1974',
  kind: 'statutory',
  why: 'It provides for the prevention and control of water pollution and for Pollution Control Boards, including consent requirements for some discharges.',
  limits: 'It applies to the activities and discharges it covers. Which unit needs which consent, and the standards, are set by the Boards and rules.',
};
const AIR = {
  ref: 'Air (Prevention and Control of Pollution) Act, 1981',
  kind: 'statutory',
  why: 'It provides for the prevention and control of air pollution and for Pollution Control Boards, including consent requirements for some industrial units.',
  limits: 'It applies to the activities it covers. Which unit needs which consent, and the standards, are set by the Boards and rules.',
};
const NGT = {
  ref: 'National Green Tribunal Act, 2010',
  kind: 'statutory',
  why: 'It set up the National Green Tribunal, which deals with civil cases about environmental matters under the laws listed in the Act, and with appeals against some regulator decisions.',
  limits: 'It covers cases about the laws listed in the Act and has its own procedure and time limits, so a lawyer should be asked early. It is not an emergency service.',
};
const MUNI = {
  ref: 'Municipal and Panchayat laws (State law)',
  kind: 'statutory',
  why: 'City and town councils and village panchayats are usually responsible for local sanitation, drains, garbage and drinking water supply. The Twelfth Schedule to the Constitution lists public health, sanitation and solid waste management among municipal functions.',
  limits: 'The exact duties and the office to approach are set by each State\'s laws and local rules.',
};

const COMMON_UNKNOWNS = [
  'The exact place, and which local body or regulator has jurisdiction there.',
  'The times, how long it has gone on and how often it recurs.',
  'Whether others nearby notice the same thing, and whether anyone has complained.',
];

const SAFE_EVIDENCE = [
  'Keep a simple log with the date, time, place, what you could see, smell or hear, and the weather and wind if you noticed. Write only what you observed.',
  'Take photos or short video from public places or your own property, with the date and time showing. Do not enter a factory, a dump or private land to take them.',
  'Do not collect or move samples of waste, water or soil yourself, and do not touch anything that may be hazardous. Testing is best done by an official body or a recognised laboratory, so ask the authority how.',
  'Keep readings from public monitors with the date, the station name and where you found them, and note that a reading is for that place and time only.',
  'Do not confront the people running a unit, post accusations about named people online, or alter any record.',
];

const DATA_LIMITS =
  'Monitoring data have limits. A fixed monitor reflects its own location and the time it measured, a low-cost sensor can read differently from a regulatory instrument, and a reading from a different place or hour may not match what you experienced. Averages can hide short peaks, and a missing reading is not the same as no pollution.';

const ESC = [
  'Ask the office you wrote to for a written acknowledgement and reply, and note the date.',
  'Write to the next level: the head of the municipal body or the regional office of the State Pollution Control Board, and then the district collector or district magistrate\'s office.',
  'Use the public grievance portal for that department (for example CPGRAMS for central departments, or the State portal).',
  'Take advice from a lawyer or the District Legal Services Authority about whether the National Green Tribunal, a High Court (Article 226) or another forum fits. These bodies have their own procedure and time limits, so ask early.',
];

const letter = (title, middle) => ({
  title,
  paragraphs: [
    'To: [THE OFFICE: for example the Regional Officer of the State Pollution Control Board / the Commissioner or Executive Officer of the municipal body / the District Collector]. Date: [DATE]. From: [YOUR NAME OR GROUP NAME]. Contact: [A PHONE NUMBER OR ADDRESS YOU ARE COMFORTABLE SHARING].',
    'Subject: [ONE-LINE SUBJECT: what is happening and where].',
    'I am writing about [WHAT YOU OBSERVED, in plain words] at or near [PLACE, with a landmark]. I have noticed it on [DATES AND TIMES], and it continues [OFTEN / SOMETIMES / AT PARTICULAR HOURS].',
    middle,
    'I have kept [PHOTOS / NOTES / PUBLIC MONITORING READINGS FROM [SOURCE AND DATE]] and can share copies. I understand that these show what I observed and do not by themselves prove the cause or any effect on anyone\'s health.',
    'I request that you (1) acknowledge this complaint with a reference number, (2) tell me which office is responsible and what steps, such as an inspection, you propose, and (3) reply in writing by [A REASONABLE DATE YOU CHOOSE].',
    'Yours sincerely, [YOUR NAME]. Attachments: [LIST OF COPIES ATTACHED].',
  ],
});

export default {
  slug: 'environment-accountability-guide',
  issue: 2971,
  title: 'Constitutional Environmental Health Rights and Public Authority Accountability Guide',
  summary:
    'For people affected by polluted air, unsafe water, waste or noise. Choose the nearest concern to see which constitutional principles and environmental laws may be relevant, which office usually deals with it (State Pollution Control Board, municipal authority or district administration), and how to keep careful, dated observations. It does not decide the cause of any harm, and it never infers illness from air or water readings.',
  jurisdiction:
    'India (Constitution of India and central environmental laws). Most environmental, sanitation and water-supply matters are handled by State and local bodies, so State laws, local rules and standards decide who to approach.',
  urgentNote:
    'If there is a fire, a gas leak, a chemical spill, anyone struggling to breathe or anyone in immediate danger, move to safety and call 112 (the national emergency number) first. For a health problem, see a doctor or a health service. This guide cannot replace them.',
  reviewNote:
    'A qualified legal reviewer has NOT yet checked this guide, and it needs that review before anyone relies on it. Not covered by this data-driven guide: environmental standards by pollutant, place and effective date (it states none), live public monitoring data or sensor provenance (only a general warning is given), a lookup of the correct local office, an evidence index and escalation tracker that stores anything, and translation. It stores nothing and never asks you to type anything.',
  sources: SOURCES,
  start: 'concern',
  nodes: {
    concern: {
      type: 'question',
      prompt: 'Which of these is closest to your concern?',
      help: 'Pick the nearest one. You can go back and try another.',
      options: [
        { id: 'emergency', label: 'There is a fire, a gas or chemical leak, a spill, or people are in immediate danger', next: 'emergency' },
        { id: 'health', label: 'I or others nearby feel unwell and I think it may be the pollution', next: 'health' },
        { id: 'air', label: 'Smoke, dust, fumes, bad smell or burning in the air', next: 'air-source' },
        { id: 'water', label: 'Unsafe, dirty or bad-smelling water, or something being discharged into water', next: 'water-source' },
        { id: 'waste', label: 'Garbage, dumping, hazardous or medical waste', next: 'waste-source' },
        { id: 'noise', label: 'Loud or constant noise', next: 'noise-source' },
        { id: 'data', label: 'I have a reading or a public monitoring figure and want to know how to use it', next: 'data' },
        { id: 'unsure', label: 'I am not sure', next: 'unsure' },
      ],
    },
    'air-source': {
      type: 'question',
      prompt: 'Where does it seem to come from?',
      options: [
        { id: 'industry', label: 'A factory, plant, brick kiln or other industrial or commercial unit', next: 'industrial' },
        { id: 'civic', label: 'Burning of garbage or a dump, or road and civic works handled by the local body', next: 'civic' },
        { id: 'local', label: 'Construction, private burning or another neighbourhood activity', next: 'local' },
        { id: 'unsure', label: 'I am not sure', next: 'unsure' },
      ],
    },
    'water-source': {
      type: 'question',
      prompt: 'What is the water problem?',
      options: [
        { id: 'supply', label: 'The water supplied to homes looks, smells or tastes wrong', next: 'drinking-water' },
        { id: 'discharge', label: 'A factory or other unit seems to be discharging into a drain, river, lake or the ground', next: 'industrial' },
        { id: 'sewage', label: 'Sewage or drains overflowing or running into water', next: 'civic' },
        { id: 'unsure', label: 'I am not sure', next: 'unsure' },
      ],
    },
    'waste-source': {
      type: 'question',
      prompt: 'What kind of waste is it?',
      options: [
        { id: 'industrial', label: 'Chemical, industrial, hazardous or medical waste', next: 'industrial' },
        { id: 'household', label: 'Household or street garbage not being collected, or an open dump', next: 'civic' },
        { id: 'burning', label: 'Waste or debris being burnt or dumped by private parties', next: 'local' },
        { id: 'unsure', label: 'I am not sure', next: 'unsure' },
      ],
    },
    'noise-source': {
      type: 'question',
      prompt: 'Where does the noise come from?',
      options: [
        { id: 'industry', label: 'A factory, workshop or commercial unit', next: 'industrial' },
        { id: 'local', label: 'Loudspeakers, events, construction or neighbours', next: 'local' },
        { id: 'unsure', label: 'I am not sure', next: 'unsure' },
      ],
    },
    emergency: {
      type: 'result',
      title: 'An immediate hazard: use emergency services first',
      summary:
        'A fire, gas or chemical leak, spill or anyone in immediate danger is an emergency. Get to safety and call 112. Do not try to investigate, collect evidence or confront anyone until it is safe. Questions about rights and complaints come afterwards.',
      provisions: [
        A21,
        { ref: 'Disaster management and emergency response laws', kind: 'statutory', why: 'District disaster management authorities and emergency services are set up to respond to industrial and chemical emergencies and disasters.', limits: 'This guide does not explain their powers. In an emergency they act on reports from the public and responders, not on paperwork.' },
      ],
      unknowns: ['Whether people are safe now and whether anyone needs medical help.', 'What is leaking or burning, if it is safe to say.', 'Which office should be told once the immediate danger has passed.'],
      steps: [
        { who: 'Emergency services (112)', what: 'Move away from the hazard, upwind if you can tell, and call 112. Follow what the responders tell you.' },
        { who: 'A doctor or hospital', what: 'Seek medical help for anyone who feels unwell. Tell the clinician what you were exposed to as far as you know, and let them decide on any link.' },
        { who: 'The district administration or the State Pollution Control Board, afterwards', what: 'Once everyone is safe, report what happened and ask which office will follow up with an inspection. Keep a note of the reference number.' },
      ],
      evidence: [
        'Do not go back into an unsafe area to take photos or samples.',
        'When it is safe, write down the time, place, what you saw and smelt, and who was told.',
        'Keep any messages from the authorities and any hospital records.',
        'Do not touch spilt material or confront the people responsible.',
      ],
      escalation: [
        'Call 112 first.',
        'After the emergency, write to the district collector or district magistrate\'s office and the regional office of the State Pollution Control Board.',
        'Ask a lawyer or the District Legal Services Authority about further steps, including about the National Green Tribunal.',
      ],
      uncertainty:
        'This guide cannot replace emergency, medical or statutory inspection services, and cannot say what caused an incident or whether anyone is to blame.',
    },
    health: {
      type: 'result',
      title: 'Feeling unwell and wondering whether pollution is the cause',
      summary:
        'Seeing a doctor or health service comes first. A person\'s illness cannot be traced to air or water measurements by a guide like this, and a reading in the area does not by itself show that it caused anyone\'s condition. A clinician can judge an individual case, and public health officials can look at patterns across a community.',
      provisions: [
        A21,
        A47,
        EPA,
      ],
      unknowns: ['What the clinician says about the individual case.', 'Whether others in the area are affected in a similar way.', 'Whether the health department has been told.'],
      steps: [
        { who: 'A doctor or the nearest health facility', what: 'Describe your symptoms and when they occur. Keep any records of the visit. If anyone has difficulty breathing or is in immediate danger, call 112.' },
        { who: 'The local health officer or the district health office', what: 'If several people are affected, ask in writing whether the department can look at what is happening in the area.' },
        { who: 'The State Pollution Control Board or the municipal body', what: 'Separately report what you observe in the environment (smoke, smell, discharge), using the other parts of this guide, without claiming any medical cause.' },
      ],
      evidence: [
        'Keep medical records and prescriptions safely, and share them only with those who need them.',
        'Keep a separate dated log of what you observe in the environment. Do not link it to a diagnosis in your own notes.',
        ...SAFE_EVIDENCE.slice(1, 2),
        'Do not post other people\'s health information online.',
      ],
      escalation: ESC,
      uncertainty:
        'This guide does not infer illness or its cause from any measurement and does not give medical advice. A doctor and public health officials are the right people for that.',
    },
    data: {
      type: 'result',
      title: 'Using a reading or public monitoring figure carefully',
      summary:
        'Public monitoring figures and low-cost sensor readings can be useful context for a complaint. They also have important limits. A figure is a record of one place and time. It does not show what any person breathed or drank, and it does not by itself show who caused it or whether anyone became ill.',
      provisions: [
        A21,
        AIR,
        WATER,
        EPA,
      ],
      unknowns: [
        'Where the monitor is relative to you, and whether it was working at the time.',
        'Which standard, if any, applies to that pollutant, place and date. Standards are set by authorities and are revised, so check the current version for the date of your reading.',
        'Whether a regulator or an accredited laboratory has tested it.',
        DATA_LIMITS,
      ],
      steps: [
        { who: 'You or a trusted helper', what: 'Note the source of each figure (the station name or the device), the date, time and place, and who ran it. Keep a screenshot or a printout.', documents: ['A copy of the figure with the date and source'] },
        { who: 'The State Pollution Control Board or the central body that publishes the figure', what: 'Ask how the data are collected, which station is closest and what the figure means, and ask whether an official test can be arranged for your concern.' },
        { who: 'The authority you are writing to', what: 'Attach the figure to a written complaint as context only, and say clearly that it is a reading for that place and time.' },
      ],
      evidence: [
        ...SAFE_EVIDENCE.slice(3, 4),
        'Do not present a reading as proof of the cause of anyone\'s illness, and do not compare a home sensor reading with an official standard as if they were the same kind of measurement.',
        'Do not edit, crop to mislead, or recalculate any figure.',
        'Keep your own dated log of what you observed alongside the figure.',
      ],
      escalation: ESC,
      uncertainty: `This guide states no standards and has not verified any data source. ${DATA_LIMITS} It cannot say whether a reading is within a limit.`,
    },
    industrial: {
      type: 'result',
      title: 'An industrial or commercial unit, hazardous waste or discharge: usually the State Pollution Control Board',
      summary:
        'Pollution from factories, plants and similar units, and the handling of hazardous or bio-medical waste, is usually the business of the State Pollution Control Board (and in some cases the central board). The Board can inspect and act in the ways its laws allow. A complaint with dated observations helps it decide where to look. Neither this guide nor you can decide whether a unit is breaking the law.',
      provisions: [
        A21,
        A48A,
        AIR,
        WATER,
        EPA,
        NGT,
      ],
      unknowns: [...COMMON_UNKNOWNS, 'The name and address of the unit, if you know it, and what it is said to do.', 'Whether the unit holds the permissions it needs, which the Board can tell.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Keep the observation log and photos from public places, and note the dates, times and wind direction if you can.', documents: ['Photos with date and time', 'Any public monitoring figure with its source'] },
        { who: 'The regional office of the State Pollution Control Board', what: 'Make a written complaint and ask for a reference number and for an inspection. Check the Board\'s official site for its complaint route.' },
        { who: 'The district collector or district magistrate\'s office', what: 'If there is no action, write to ask what the district administration can do and for a written reply.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask whether the National Green Tribunal or a High Court fits your concern.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC,
      uncertainty:
        'This guide cannot say who is causing a problem or whether any unit is breaking the law. It gives no assurance that the Board will act in any particular way or time. Standards and permissions are not stated here.',
      letter: letter(
        'Letter template: complaint to the State Pollution Control Board about a unit or discharge',
        'The activity appears to be connected with [NAME AND ADDRESS OF THE UNIT, IF KNOWN, OR A DESCRIPTION OF WHERE IT IS]. What I observed includes [SMOKE / DUST / SMELL / DISCHARGE / NOISE / WASTE, in plain words]. I do not know the cause for certain, and I ask the Board to inspect and find out.',
      ),
    },
    civic: {
      type: 'result',
      title: 'Garbage, sewage, drains or burning handled by the local body: usually the municipal authority or panchayat',
      summary:
        'Collection of garbage, drains, sewage, street cleaning and often the burning of garbage in open dumps are matters for the municipal body in a town or the panchayat in a village. The State Pollution Control Board may also take up bigger problems such as large dumps. A written complaint to the local office, with a reference number, is usually the first step.',
      provisions: [
        A21,
        A47,
        MUNI,
        EPA,
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Whether the area is under a municipal body or a panchayat.', 'Whether a ward office, helpline or app already exists for this kind of complaint.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Note the place, the problem and dates, and take photos from a public place.', documents: ['Photos with date and time', 'Any earlier complaint number'] },
        { who: 'The ward office or the sanitation or health officer of the municipal body, or the panchayat', what: 'Make a written complaint and ask for a reference number and a time for the reply.' },
        { who: 'The head of the municipal body, the district collector, or the State Pollution Control Board', what: 'If nothing happens, write to the next level with your first complaint attached.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC,
      uncertainty:
        'The responsible office and the rules differ by State and town. This guide cannot say whether the local body has failed in a duty.',
      letter: letter(
        'Letter template: complaint to a municipal body or panchayat about garbage, sewage or burning',
        'The matter is [DESCRIBE: for example garbage has not been collected, sewage is overflowing at [PLACE], or waste is being burnt at [PLACE]]. I request that the office look into it, tell me who is responsible for this area, and tell me what will be done.',
      ),
    },
    local: {
      type: 'result',
      title: 'Construction, private burning, loudspeakers or other neighbourhood activity',
      summary:
        'Dust from building work, burning by private parties, and noise from events or loudspeakers are usually handled first by the local body, the police for noise at certain hours or places, and in some cases the State Pollution Control Board. Rules on noise and on construction dust are made under the environmental laws and by local bodies and differ by area, so check the current rules.',
      provisions: [
        A21,
        MUNI,
        EPA,
        { ref: 'Noise rules under the Environment (Protection) Act', kind: 'statutory', why: 'Rules on noise control exist under the Environment (Protection) Act, including for loudspeakers and public address systems.', limits: 'The limits and permitted hours are set in the rules and by the State and local authorities. This guide does not state them. Check the current rules.' },
      ],
      unknowns: [...COMMON_UNKNOWNS, 'What permission, if any, the activity has, which the local body or police can tell.', 'Whether the activity is a one-off event or regular.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Note dates, times, place and what you notice. Take photos or short video from your own property or a public place. Do not confront the people involved.', documents: ['A dated log', 'Photos with date and time'] },
        { who: 'The local body, the ward office or, for noise, the local police', what: 'Make a written complaint and ask for a reference number. For immediate danger or violence, call 112.' },
        { who: 'The State Pollution Control Board or the district collector\'s office', what: 'If the local office does not act, write to the next level with your first complaint attached.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC,
      uncertainty:
        'Which rule applies depends on your State, the local rules and the exact activity. This guide cannot say whether anyone has broken a rule.',
      letter: letter(
        'Letter template: complaint about dust, burning or noise in the neighbourhood',
        'The matter is [DESCRIBE: for example construction dust, burning of waste, or loud noise from [SOURCE] at [PLACE]]. I request that the office check what permission, if any, exists, look into it, and tell me what will be done.',
      ),
    },
    'drinking-water': {
      type: 'result',
      title: 'Water supplied to homes looks, smells or tastes wrong: the water supplier and the health department',
      summary:
        'The body that supplies drinking water, such as the municipal water department, a public health engineering department or the panchayat, is first responsible for the quality of the supply. Drinking-water quality standards exist and are revised, so the current version should be checked. Until the water is checked, follow the supplier\'s and the health department\'s advice on whether to drink it.',
      provisions: [
        A21,
        A47,
        MUNI,
        { ref: 'Drinking-water quality standards', kind: 'policy', why: 'National standards for drinking water exist, and State bodies and suppliers use them when testing.', limits: 'The version, the permitted limits and who must test and how often are set by authorities and change. This guide states none, so check the current version.' },
        WATER,
      ],
      unknowns: [...COMMON_UNKNOWNS, 'Which body supplies the water in your area.', 'Whether the water was tested recently, and by whom.', 'Whether other households or a common storage tank are affected.'],
      steps: [
        { who: 'The water supplier or the water department', what: 'Report the problem in writing, with the date and what you noticed, and ask for the water to be tested and for a written reply.' },
        { who: 'A doctor or the local health office', what: 'If anyone feels unwell, see a doctor. Ask the health office whether it can check the supply, and follow its advice on boiling, storage or alternative sources.' },
        { who: 'The head of the municipal body or panchayat, or the district collector\'s office', what: 'If there is no reply, write to the next level with your first report attached.' },
      ],
      evidence: [
        'Keep a log of the dates and what you noticed, such as colour, smell or taste, and which tap or tank.',
        'Photos from your own home or a public place, with the date and time, are fine. Do not take samples from other people\'s property.',
        'Ask the supplier or the health office how a proper sample can be taken and tested, rather than doing it yourself.',
        'Do not post accusations about named people online.',
      ],
      escalation: ESC,
      uncertainty:
        'This guide cannot tell whether water is safe to drink or what caused a change. Standards are not stated here. For the safety of the water, follow the advice of the supplier and the health department.',
      letter: letter(
        'Letter template: complaint to the water supplier about the quality of supplied water',
        'The water supplied to [YOUR HOUSE OR AREA, with a landmark] has [LOOKED / SMELT / TASTED, in plain words] different since [DATE]. I request that the water be tested by the proper agency, that you tell me what the test finds, and that you advise what households should do meanwhile.',
      ),
    },
    unsure: {
      type: 'result',
      title: 'Where to start when you are not sure what is causing it or who is responsible',
      summary:
        'Many problems have more than one possible source. A short, dated log of what you observe, and a written complaint to the local body and the State Pollution Control Board, usually get the matter to the right office. The district collector\'s office can be asked to coordinate when responsibility is unclear.',
      provisions: [A21, A48A, EPA, MUNI],
      unknowns: [...COMMON_UNKNOWNS, 'What seems to be the source, if any.', 'Whether it is an emergency, a health concern or a long-running nuisance.'],
      steps: [
        { who: 'You or a trusted helper', what: 'Start a short, dated log of what you observe and where.' },
        { who: 'The ward office or the municipal body, and the regional office of the State Pollution Control Board', what: 'Send the same short written complaint to both, and ask each to say which office is responsible.' },
        { who: 'The district collector\'s office', what: 'If neither takes responsibility, write and ask the district administration to coordinate. Keep every reply.' },
        { who: 'A lawyer or the District Legal Services Authority', what: 'Ask about other forums, including the National Green Tribunal, if the matter is serious or continues.' },
      ],
      evidence: SAFE_EVIDENCE,
      escalation: ESC,
      uncertainty:
        'Without the facts this guide cannot say what the source is or which office is responsible. It states no standards and does not replace emergency services, health services or a statutory inspection.',
      letter: letter(
        'Letter template: general environmental complaint when the source is unclear',
        'I do not know the cause or who is responsible. I request that you tell me which office is responsible for this area and for this kind of concern, and that you forward this complaint to it if it is not yours.',
      ),
    },
  },
};
