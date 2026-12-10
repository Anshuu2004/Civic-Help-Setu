export default [
  { path: 'form-practice', title: 'Form-filling practice', summary: 'Practise a government-style form with an invented person. Nothing is sent or saved.', load: () => import('../../pages/CivicFormPracticePage.jsx') },
  { path: 'form-practice/:slug', load: () => import('../../pages/CivicFormPracticePage.jsx') },
];
