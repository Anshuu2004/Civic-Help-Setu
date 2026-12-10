export default [
  { path: 'games', title: 'Civic learning games', summary: 'Short scenario games with invented people that teach how civic services and rights work.', load: () => import('../../pages/CivicLearningGamePage.jsx') },
  { path: 'games/:slug', load: () => import('../../pages/CivicLearningGamePage.jsx') },
];
