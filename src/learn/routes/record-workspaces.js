export default [
  { path: 'workspaces', title: 'Record workspaces', summary: 'Keep your own copies of bills, notices, schedules and receipts in order, see the arithmetic worked out, and print a neutral packet. Nothing is sent anywhere. Not legal advice.', load: () => import('../../pages/RecordWorkspacePage.jsx') },
  { path: 'workspaces/:slug', load: () => import('../../pages/RecordWorkspacePage.jsx') },
];
