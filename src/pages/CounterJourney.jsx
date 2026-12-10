/**
 * CounterJourney page (#843)
 *
 * Renders the CounterJourneySimulator with service/office selection and
 * authentication‑aware behaviour. Accessible at
 *   /counter-journey                (public catalogue + evaluable for any citizen)
 *   /services/:serviceId/counter-journey  (focus on one service)
 */

import { useParams, Link } from 'react-router-dom';
import CounterJourneySimulator from '../components/journey/CounterJourneySimulator';
import { COUNTER_JOURNEYS } from '../data/civicCounterJourneyData';

export default function CounterJourney() {
  const { serviceId } = useParams();

  // The journey of the selected service, if one exists. Guests and signed-in users see the
  // same public catalogue; the simulator component handles the rest.
  const journeyId = serviceId ? COUNTER_JOURNEYS.find((j) => j.serviceId === serviceId)?.id || null : null;

  return (
    <div className="section">
      <div className="container">
        <header className="section-header">
          <h1 className="section-title">
            Counter Journey Simulator
          </h1>
          <p className="section-subtitle">
            Simulated counter sequence • Document checkpoints • Blockers •
            Export preparation checklist
          </p>
        </header>

        {/* Breadcrumb / back link */}
        <nav style={{ marginBottom: '1rem' }}>
          {serviceId ? (
            <Link
              to="/counter-journey"
              style={{ marginRight: '0.5rem', fontSize: '0.92rem' }}
              aria-label="Back to service selector"
            >
              ← Select service
            </Link>
          ) : (
            <span style={{ marginRight: '0.5rem', fontSize: '0.92rem' }}>All services</span>
          )}
          {serviceId && (
            <Link
              to={`/services/${serviceId}/counter-journey`}
              style={{ fontSize: '0.92rem' }}
              aria-label="Focus on this service's counter journey"
            >
              Focus on {serviceId.replace(/-/g, ' ')}
            </Link>
          )}
        </nav>

        {/* Staff step at the counter (#2756): type a handwritten application of this journey
            into a record that staff check field by field. */}
        <p style={{ marginBottom: '1rem', fontSize: '0.92rem' }}>
          Counter staff:{' '}
          <Link to={journeyId ? `/handwritten-intake?journey=${encodeURIComponent(journeyId)}` : '/handwritten-intake'}>
            type a handwritten application into a checked record
          </Link>
        </p>

        <CounterJourneySimulator
          initialServiceId={serviceId || 'income-certificate'}
          mode="interactive"
          onExport={() => {
            // could integrate with share modals etc.
          }}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The page also registers its route when the app mounts. The route definition
// lives in src/App.jsx – see the integration notes below.
// ---------------------------------------------------------------------------