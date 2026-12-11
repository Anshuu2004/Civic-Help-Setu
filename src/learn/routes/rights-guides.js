export default [
  { path: 'rights-guides', title: 'Constitutional rights guides', summary: 'Answer a few multiple-choice questions to see which provisions may be relevant and what to do next. Not legal advice.', load: () => import('../../pages/RightsGuidePage.jsx') },
  { path: 'rights-guides/:slug', load: () => import('../../pages/RightsGuidePage.jsx') },
];
