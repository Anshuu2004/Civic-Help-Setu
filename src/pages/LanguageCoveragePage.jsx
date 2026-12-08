import { useState } from 'react';
import { gapsToCsv, measureCoverage } from '../services/languageCoverageService.js';

const LANGUAGES = [
  ['hi', 'Hindi'],
  ['bn', 'Bengali'],
  ['ta', 'Tamil'],
];

export default function LanguageCoveragePage() {
  const [language, setLanguage] = useState('hi');
  const journeys = measureCoverage(language);

  const download = () => {
    const blob = new Blob(['﻿', gapsToCsv(language, journeys)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `language-gaps-${language}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 900 }}>
        <h1>Language coverage by journey</h1>
        <p>
          Counts interface labels in the locale files. Service guides and official text are not translated
          and are not counted. A translated label is not proof that it was reviewed.
        </p>
        <label>
          Language
          <select value={language} onChange={(e) => setLanguage(e.target.value)}>
            {LANGUAGES.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>{' '}
        <button type="button" className="btn" onClick={download}>
          Export gaps (CSV)
        </button>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <caption>Coverage for {LANGUAGES.find(([code]) => code === language)[1]}</caption>
            <thead>
              <tr>
                <th scope="col">Journey</th>
                <th scope="col">Translated</th>
                <th scope="col">Review of each section</th>
              </tr>
            </thead>
            <tbody>
              {journeys.map((journey) => (
                <tr key={journey.id}>
                  <th scope="row">{journey.title}</th>
                  <td>
                    {journey.percent === null
                      ? 'No text'
                      : `${journey.translated} of ${journey.total} (${journey.percent}%)`}
                    {journey.missing.length > 0 && (
                      <details>
                        <summary>{journey.missing.length} missing</summary>
                        <ul>
                          {journey.missing.map((key) => (
                            <li key={key}>{key}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </td>
                  <td>
                    <ul>
                      {journey.sections.map((section) => (
                        <li key={section.section}>
                          {section.section}: {section.state}
                          {section.reviewer && ` (${section.reviewer}, ${section.reviewedOn})`}
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
