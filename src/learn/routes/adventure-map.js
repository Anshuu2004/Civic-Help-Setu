export default [
  { path: 'adventure-map', title: 'Civic services adventure map', summary: 'Follow an invented family through life events and unlock chapters that point to the official place to start.', load: () => import('../../pages/CivicAdventureMapPage.jsx') },
  { path: 'adventure-map/:slug', load: () => import('../../pages/CivicAdventureMapPage.jsx') },
];
