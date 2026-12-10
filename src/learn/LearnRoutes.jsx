import { lazy, Suspense } from 'react';
import { Link, Route, Routes } from 'react-router-dom';

// Every learning tool adds one small file in ./routes that lists its paths. Nothing else has to change,
// so tools can be added or merged one at a time without touching App.jsx.
const defs = Object.values(import.meta.glob('./routes/*.js', { eager: true }))
  .flatMap((m) => m.default || [])
  .sort((a, b) => a.path.localeCompare(b.path));

const routes = defs.map((d) => ({ ...d, Page: lazy(d.load) }));
const menu = defs.filter((d) => d.title);

export function LearnIndex({ items = menu }) {
  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 780 }}>
        <h1>Learn about civic services and rights</h1>
        <p>Practice tools with invented people. They are not government applications, and nothing you do here is sent anywhere.</p>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {items.map((d) => (
            <li key={d.path} style={{ border: '1px solid var(--border-main, #cbd5e1)', borderRadius: 8, padding: '0.75rem 1rem', margin: '0.75rem 0' }}>
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}><Link to={`/learn/${d.path}`}>{d.title}</Link></h2>
              {d.summary && <p style={{ margin: '0.25rem 0 0' }}>{d.summary}</p>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function LearnRoutes() {
  return (
    <Suspense fallback={null}>
      <Routes>
        <Route index element={<LearnIndex />} />
        {routes.map(({ path, Page }) => <Route key={path} path={path} element={<Page />} />)}
      </Routes>
    </Suspense>
  );
}
