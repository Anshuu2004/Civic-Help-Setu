import { useMemo, useState } from 'react';
import { Map as MapIcon, MapPin, Route, ShieldCheck, Info, AlertTriangle } from 'lucide-react';
import {
  CATEGORY_LABELS,
  calculateOperatingStatus,
  getVerificationStatus,
  describeAccessibleRoute,
} from '../../data/publicToiletContract';

const PADDING_PERCENT = 10;

const buildPositions = (facilities) => {
  const valid = facilities.filter(
    (f) => Number.isFinite(Number(f.location?.latitude)) && Number.isFinite(Number(f.location?.longitude))
  );
  if (valid.length === 0) return new Map();

  const latitudes = valid.map((f) => Number(f.location.latitude));
  const longitudes = valid.map((f) => Number(f.location.longitude));
  const minLat = Math.min(...latitudes);
  const maxLat = Math.max(...latitudes);
  const minLng = Math.min(...longitudes);
  const maxLng = Math.max(...longitudes);
  const latSpan = maxLat - minLat || 1;
  const lngSpan = maxLng - minLng || 1;
  const usable = 100 - PADDING_PERCENT * 2;

  const positions = new Map();
  valid.forEach((facility) => {
    const x = PADDING_PERCENT + ((Number(facility.location.longitude) - minLng) / lngSpan) * usable;
    // Invert latitude so north is at the top of the schematic map.
    const y = PADDING_PERCENT + ((maxLat - Number(facility.location.latitude)) / latSpan) * usable;
    positions.set(facility.id, { x, y });
  });
  return positions;
};

export default function ToiletMapView({ facilities = [], onOpenDetails, onReportIssue }) {
  const [selectedId, setSelectedId] = useState(() => facilities[0]?.id || null);
  const positions = useMemo(() => buildPositions(facilities), [facilities]);
  const selected = facilities.find((facility) => facility.id === selectedId) || facilities[0] || null;

  if (facilities.length === 0) return null;

  return (
    <section aria-label="Schematic public toilet map and facility list">
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: '0.5rem',
          marginBottom: '0.75rem',
        }}
      >
        <h2 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.45rem', margin: 0 }}>
          <MapIcon size={16} style={{ color: 'var(--primary-main)' }} /> Schematic Facility Map
        </h2>
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', maxWidth: '520px' }}>
          Relative positions are illustrative. This board never requests or stores your location history.
        </p>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: '1rem',
          alignItems: 'stretch',
        }}
        className="toilet-map-layout"
      >
        <div
          role="group"
          aria-label="Facility markers"
          style={{
            position: 'relative',
            minHeight: '340px',
            borderRadius: '1rem',
            border: '1px solid var(--border-main)',
            backgroundColor: 'var(--bg-surface)',
            backgroundImage:
              'linear-gradient(var(--border-subtle) 1px, transparent 1px), linear-gradient(90deg, var(--border-subtle) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
            overflow: 'hidden',
          }}
        >
          <span style={{ position: 'absolute', top: '0.6rem', left: '0.75rem', fontSize: '0.72rem', color: 'var(--text-muted)' }}>N ↑</span>
          {facilities.map((facility) => {
            const position = positions.get(facility.id);
            if (!position) return null;
            const isSelected = facility.id === selected?.id;
            const operatingStatus = calculateOperatingStatus(facility.operatingWindows, facility.temporaryClosure);
            const isClosed = facility.status === 'temporarily_closed' || facility.status === 'under_maintenance' || !operatingStatus.isOpen;
            return (
              <button
                key={facility.id}
                type="button"
                onClick={() => setSelectedId(facility.id)}
                aria-pressed={isSelected}
                aria-label={`${facility.name}, ${operatingStatus.label}. Show details.`}
                style={{
                  position: 'absolute',
                  left: `${position.x}%`,
                  top: `${position.y}%`,
                  transform: 'translate(-50%, -50%)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.2rem',
                  maxWidth: '170px',
                  padding: '0.3rem 0.5rem',
                  borderRadius: '999px',
                  border: `2px solid ${isSelected ? 'var(--primary-main)' : isClosed ? 'var(--warning-main)' : 'var(--success-main)'}`,
                  backgroundColor: isSelected ? 'var(--primary-main)' : 'var(--bg-surface)',
                  color: isSelected ? '#fff' : 'var(--text-primary)',
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.12)',
                  zIndex: isSelected ? 2 : 1,
                }}
              >
                <MapPin size={11} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{facility.name}</span>
              </button>
            );
          })}
        </div>

        <div>
          {selected && (
            <article
              aria-live="polite"
              style={{
                height: '100%',
                boxSizing: 'border-box',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.75rem',
                padding: '1rem',
                borderRadius: '1rem',
                border: '1px solid var(--border-main)',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--primary-main)', fontWeight: 600 }}>
                  {CATEGORY_LABELS[selected.category] || 'Public toilet'}
                </div>
                <h3 style={{ margin: '0.2rem 0 0.4rem', fontSize: '1rem', color: 'var(--text-primary)' }}>{selected.name}</h3>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                  {selected.location?.address}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.5rem' }}>
                  <SourceBadge facility={selected} />
                  <span style={{ fontSize: '0.72rem', padding: '0.18rem 0.45rem', borderRadius: '999px', border: '1px solid var(--border-main)', color: 'var(--text-secondary)' }}>
                    {calculateOperatingStatus(selected.operatingWindows, selected.temporaryClosure).label}
                  </span>
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', gap: '0.35rem', alignItems: 'flex-start' }}>
                  <Route size={13} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>{describeAccessibleRoute(selected).summary}</span>
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                  Water: {selected.features?.runningWater ? 'yes' : 'not confirmed'} • Handwashing: {selected.features?.handwashingStation ? 'yes' : 'not confirmed'} • Lighting: {selected.features?.lighting ? 'working' : 'not confirmed'} • Accessible stall: {selected.features?.accessibleStall ? 'yes' : 'not confirmed'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button type="button" onClick={() => onOpenDetails?.(selected)} className="btn btn-secondary" style={{ flex: 1, fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem' }}>
                  <Info size={13} /> Details &amp; Hours
                </button>
                <button type="button" onClick={() => onReportIssue?.(selected)} className="btn btn-outline" style={{ flex: 1, fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem' }}>
                  <AlertTriangle size={13} /> Report
                </button>
              </div>
            </article>
          )}
        </div>
      </div>

      <ul style={{ listStyle: 'none', padding: 0, margin: '0.9rem 0 0', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
        {facilities.map((facility) => (
          <li key={facility.id}>
            <button
              type="button"
              onClick={() => setSelectedId(facility.id)}
              className="btn btn-outline"
              aria-pressed={facility.id === selected?.id}
              style={{ fontSize: '0.75rem', padding: '0.3rem 0.55rem' }}
            >
              {facility.name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SourceBadge({ facility }) {
  const verification = getVerificationStatus(facility);
  const color = verification.status === 'authority_confirmed'
    ? 'var(--success-main, #15803d)'
    : verification.status === 'community_reported'
      ? 'var(--warning-main, #b45309)'
      : 'var(--danger-main, #b91c1c)';
  return (
    <span
      title={`Last verified: ${verification.lastVerifiedAt || 'not recorded'}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.25rem',
        fontSize: '0.72rem',
        padding: '0.18rem 0.45rem',
        borderRadius: '999px',
        border: '1px solid var(--border-main)',
        color,
        fontWeight: 600,
      }}
    >
      <ShieldCheck size={11} /> {verification.label}
    </span>
  );
}
