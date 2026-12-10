// Waste Sorting and Municipal Collection Challenge (#2989).
// The invented city "Lakeview" uses made-up bin colours and a made-up schedule. Real cities and
// villages use different colours, categories, timings and complaint channels, so the game teaches
// the reasoning (keep wet, dry, hazardous, e-waste and sanitary waste apart) and to follow the
// local body. There is no timer and no shame-based scoring: take as long as you like.
export default {
  slug: 'waste-sorting',
  issue: 2989,
  title: 'Waste Sorting Challenge: sort at home, follow your local body',
  summary:
    'Six calm, untimed cases in the invented city of Lakeview show why households keep wet, dry, hazardous, e-waste and sanitary waste apart, how to read a collection schedule, and how to report a missed pickup. Your own city or village rules always come first.',
  jurisdiction:
    'India. Bin colours, categories, collection days and complaint channels are set by each municipality, panchayat or other local body, so the Lakeview rules here are invented examples. Follow the guidance from your own local body.',
  fictional:
    'Latha, Bashir, Neeta, Prakash and the city of Lakeview are invented. The bin colours, collection days and ward office are made up for practice. There is no timer and no score shaming in this game.',
  sources: [
    {
      label: 'Swachh Bharat Mission (Urban): Ministry of Housing and Urban Affairs',
      url: 'https://sbm.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'Ministry of Housing and Urban Affairs',
      url: 'https://mohua.gov.in/',
      checkedOn: '2026-12-10',
    },
    {
      label: 'CPGRAMS: central public grievance portal',
      url: 'https://pgportal.gov.in/',
      checkedOn: '2026-12-10',
    },
  ],
  rounds: [
    {
      type: 'match',
      prompt:
        'In the invented city of Lakeview, the collection van takes three kinds of bag on different days. Put each item from Latha\'s kitchen and home under the bin it goes to in Lakeview. Your own city may use different colours.',
      scenario: 'Practice case 1: the three-bin system of Lakeview (invented): green for wet, blue for dry, red for special items.',
      bins: [
        { id: 'wet', label: 'Green bin: wet waste (food and garden)' },
        { id: 'dry', label: 'Blue bin: dry waste (clean paper, plastic, metal, glass)' },
        { id: 'special', label: 'Red bin: special items (hazardous and sanitary waste, wrapped)' },
      ],
      items: [
        { id: 'peel', text: 'Vegetable peels and leftover rice', bin: 'wet', explain: 'Food waste is wet waste. Kept apart, it can be composted.' },
        { id: 'paper', text: 'A clean cardboard box, flattened', bin: 'dry', explain: 'Clean dry paper can be recycled, but only if it is kept dry and away from food.' },
        { id: 'bottle', text: 'A rinsed plastic bottle', bin: 'dry', explain: 'Rinsing keeps the other dry items clean enough to be sorted for recycling.' },
        { id: 'battery', text: 'A used small battery', bin: 'special', explain: 'Batteries can leak chemicals, so Lakeview asks for them with special items.' },
        { id: 'sanitary', text: 'A used sanitary pad, wrapped in paper', bin: 'special', explain: 'Wrapping it protects the workers who sort the waste, and it is kept apart from food and dry recycling.' },
      ],
      why: 'Sorting at the source keeps recyclables clean and keeps workers safe. Lakeview\'s colours are invented, so follow the colours in your own area.',
    },
    {
      type: 'choose',
      prompt:
        'Bashir has just moved to a new town. A neighbour says "put everything in the blue bin". The town website shows a different guide. Which should he follow?',
      scenario: 'Practice case 2: advice that conflicts with the local guide.',
      options: [
        {
          id: 'neighbour',
          text: 'The neighbour, because neighbours always know best.',
          explain: 'Neighbours mean well, but they may be repeating an old rule or one from another town.',
        },
        {
          id: 'general',
          text: 'A general infographic from a social media page.',
          explain: 'It may use colours from another city. Start with your own local body.',
        },
        {
          id: 'local',
          text: 'The guide from his local body: its website, notice board or the ward office. Local rules override general tips.',
          explain: 'Right. Colours, categories and days are decided locally, and the local body is the one that collects.',
        },
        {
          id: 'mix',
          text: 'Mix everything so that nobody can be blamed.',
          explain: 'Mixed waste is the hardest to recycle or compost, and it is harder for the workers. A small effort at home helps a lot.',
        },
      ],
      answer: 'local',
      why: 'Local rules come first. A general idea like "keep wet and dry apart" is useful, but the bin colours and days are set by your own local body.',
    },
    {
      type: 'match',
      prompt:
        'Neeta is clearing out a cupboard. In Lakeview (invented), some items need a separate plan beyond the three bins. Sort each into what to do with it. Your own local body may have a different plan.',
      scenario: 'Practice case 3: items that do not fit the daily bins.',
      bins: [
        { id: 'ewaste', label: 'E-waste: use a collection point or drive announced by the local body or an authorised collector' },
        { id: 'haz', label: 'Hazardous household waste: keep separate and follow the local instructions' },
        { id: 'reuse', label: 'Still usable: give away or repair' },
      ],
      items: [
        { id: 'phone', text: 'An old mobile phone that no longer works', bin: 'ewaste', explain: 'Electronics hold materials that are harmful in landfill and valuable if recovered. Use an authorised collection route.' },
        { id: 'tube', text: 'A broken tube light', bin: 'haz', explain: 'Tube lights can contain substances that need careful handling. Ask your local body how to dispose of them.' },
        { id: 'paint', text: 'A half-used can of paint', bin: 'haz', explain: 'Paint and similar chemicals should not go into the wet or dry bin. Follow local guidance.' },
        { id: 'chair', text: 'A sturdy chair that only needs a new seat', bin: 'reuse', explain: 'Reusing something is the best way to cut waste, and someone nearby may be glad to have it.' },
      ],
      why: 'Some items need more than a bin. Asking your local body for the e-waste and hazardous plan keeps harmful items out of ordinary waste.',
    },
    {
      type: 'order',
      prompt:
        'Prakash wants to set up sorting in his flat in Lakeview (invented). Put the steps in a sensible order.',
      scenario: 'Practice case 4: starting a simple routine at home.',
      steps: [
        { id: 'guide', text: 'Find your local body\'s waste guide and note the categories and the collection days' },
        { id: 'bins', text: 'Set up separate containers in the kitchen for wet and dry waste, and a small box for special items' },
        { id: 'family', text: 'Tell everyone in the household what goes where, and put a simple list near the bins' },
        { id: 'clean', text: 'Keep the dry waste clean and dry, and wrap sanitary items' },
        { id: 'hand', text: 'Hand over the sorted waste on the collection day and thank the collector' },
      ],
      orderNote:
        'Schemes differ by city, village and building, so adjust to your own local body\'s instructions. Starting from the local guide is a safe habit anywhere.',
      why: 'A routine that everyone at home understands is easier to keep going than a perfect one that only one person follows.',
    },
    {
      type: 'choose',
      prompt:
        'The Lakeview van did not come on its usual day in Latha\'s lane, and the bins are overflowing. What should she do first?',
      scenario: 'Practice case 5: a missed pickup in the invented city.',
      options: [
        {
          id: 'dump',
          text: 'Leave the bags on a nearby empty plot.',
          explain: 'Dumping spreads smell and disease, and local bodies treat it as a problem. Keep the waste at home until pickup.',
        },
        {
          id: 'burn',
          text: 'Burn the waste to get rid of it.',
          explain: 'Burning waste, especially plastic, releases harmful smoke that affects everyone nearby.',
        },
        {
          id: 'blame',
          text: 'Post an angry message about the neighbour who put out too much waste.',
          explain: 'Blaming a neighbour will not bring the van. Report to the body responsible.',
        },
        {
          id: 'report',
          text: 'Check the notice for the schedule or any announced change, then report the missed pickup to the ward office or the municipality\'s official complaint channel, noting the date and the lane. Keep the complaint number.',
          explain: 'Right. The local body is responsible for collection, and a dated report with a reference number can be followed up.',
        },
      ],
      answer: 'report',
      why: 'Report through the official channel with the date and place, and keep the reference. Escalate to a higher office if it is not fixed.',
    },
    {
      type: 'order',
      prompt:
        'The missed pickup in Latha\'s lane happened three times. Put the steps for following it up in a sensible order.',
      scenario: 'Practice case 6: following up a complaint that was not fixed.',
      steps: [
        { id: 'note', text: 'Write down the dates it was missed and the complaint reference you were given' },
        { id: 'first', text: 'Report again to the ward office or official channel, quoting the earlier reference' },
        { id: 'group', text: 'Ask neighbours to add their names or a short note so the office sees it affects the lane' },
        { id: 'senior', text: 'If there is still no change, write to the senior officer of the local body for sanitation, with the dates' },
        { id: 'portal', text: 'If it still stays unresolved, use the State or central grievance portal and quote all the earlier steps' },
      ],
      orderNote:
        'Which officer or portal handles sanitation complaints differs by city and State. The habit of noting dates and quoting references helps everywhere.',
      why: 'A short, dated, polite record is easier for an officer to act on than a general complaint, and escalation is a normal part of the process.',
    },
  ],
};
