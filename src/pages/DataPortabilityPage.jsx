import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  DELETION_NOTE,
  EXCLUDED,
  LINK_MINUTES,
  PACKAGE_CATEGORIES,
  PACKAGE_SCHEMA,
  buildPackage,
  createExpiringLink,
  verifyPackage,
} from '../services/portabilityPackageService.js';

const schemaHref = `data:application/schema+json;charset=utf-8,${encodeURIComponent(
  JSON.stringify(PACKAGE_SCHEMA, null, 2)
)}`;

export default function DataPortabilityPage() {
  const { user } = useAuth();
  const [selected, setSelected] = useState(() => PACKAGE_CATEGORIES.map(({ id }) => id));
  const [ready, setReady] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const link = useRef(null);

  const discard = () => {
    link.current?.revoke();
    link.current = null;
    setReady(null);
  };
  // Revoke the link on leaving the page or switching account.
  useEffect(() => () => link.current?.revoke(), [user?.id]);

  const create = async () => {
    discard();
    setError('');
    setMessage('');
    try {
      const pkg = await buildPackage(user.id, selected);
      const problems = await verifyPackage(pkg);
      if (problems.length) throw new Error(problems.join(' '));
      link.current = createExpiringLink(JSON.stringify(pkg, null, 2), {
        onExpire: () => {
          setReady(null);
          setMessage('The download link expired. Create a new package.');
        },
      });
      setReady({ owner: user.id, url: link.current.url, manifest: pkg.manifest });
    } catch (cause) {
      setError(cause.message);
    }
  };

  if (!user?.id) {
    return (
      <div className="section">
        <div className="container">
          <h1>Download a portable copy of your data</h1>
          <p>Sign in to create a package of your own records.</p>
        </div>
      </div>
    );
  }
  const current = ready?.owner === user.id ? ready : null;

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760 }}>
        <h1>Download a portable copy of your data</h1>
        <p>
          A JSON file with a manifest, built in your browser from records saved under your account.
          Nothing is uploaded.
        </p>
        <fieldset>
          <legend>What to include</legend>
          {PACKAGE_CATEGORIES.map((category) => (
            <label key={category.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6em' }}>
              <input
                type="checkbox"
                checked={selected.includes(category.id)}
                onChange={() => {
                  discard();
                  setSelected(
                    selected.includes(category.id)
                      ? selected.filter((id) => id !== category.id)
                      : [...selected, category.id]
                  );
                }}
              />{' '}
              {category.title}: {category.description}
            </label>
          ))}
        </fieldset>
        <h2>Never included</h2>
        <ul style={{ paddingLeft: '1.5em' }}>
          {EXCLUDED.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <button type="button" className="btn" onClick={create}>
          Create package
        </button>
        {error && <p role="alert">{error}</p>}
        <p role="status">{message}</p>

        {current && (
          <section>
            <table>
              <caption>Package contents</caption>
              <thead>
                <tr>
                  <th scope="col">Section</th>
                  <th scope="col">Records</th>
                </tr>
              </thead>
              <tbody>
                {current.manifest.sections.map((section) => (
                  <tr key={section.name}>
                    <th scope="row">{section.name}</th>
                    <td>{section.records}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <a
              className="btn"
              href={current.url}
              download="civic-data-package.json"
              onClick={(e) => {
                if (!link.current?.isActive()) {
                  e.preventDefault();
                  discard();
                  setMessage('The download link expired. Create a new package.');
                }
              }}
            >
              Download package
            </a>{' '}
            <button type="button" className="btn" onClick={discard}>
              Discard link
            </button>
            <p>
              The link works for {LINK_MINUTES} minutes in this tab. A saved file does not expire, so
              keep it somewhere private.
            </p>
          </section>
        )}

        <p>
          <a href={schemaHref} download="civic-data-package.schema.json">
            Download the package schema
          </a>
        </p>
        <h2>Deleting your data</h2>
        <p>
          {DELETION_NOTE} <Link to="/privacy">Open the Privacy page</Link>.
        </p>
      </div>
    </div>
  );
}
