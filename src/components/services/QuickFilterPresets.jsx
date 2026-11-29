import { QUICK_PRESETS } from './quickPresets';

export default function QuickFilterPresets({ activePresetId, onSelectPreset }) {
  return (
    <div
      role="region"
      aria-label="Quick civic service filter presets"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        overflowX: 'auto',
        padding: '0.25rem 0',
        marginBottom: '1.25rem',
        scrollbarWidth: 'none',
      }}
    >
      <span
        style={{
          fontSize: '0.78rem',
          fontWeight: 700,
          color: 'var(--text-tertiary, #94a3b8)',
          textTransform: 'uppercase',
          letterSpacing: '0.5px',
          whiteSpace: 'nowrap',
          marginRight: '0.25rem',
        }}
      >
        Quick Presets:
      </span>
      {QUICK_PRESETS.map((preset) => {
        const Icon = preset.icon;
        const isActive = activePresetId === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => onSelectPreset(isActive ? null : preset)}
            aria-pressed={isActive}
            style={{
              padding: '0.4rem 0.85rem',
              borderRadius: '999px',
              fontSize: '0.8rem',
              fontWeight: 600,
              whiteSpace: 'nowrap',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              cursor: 'pointer',
              transition: 'all 0.15s ease-in-out',
              border: isActive ? `1px solid ${preset.color}` : '1px solid var(--border-light, #334155)',
              background: isActive ? preset.bg : 'var(--glass-bg, rgba(255, 255, 255, 0.03))',
              color: isActive ? preset.color : 'var(--text-secondary, #cbd5e1)',
            }}
          >
            <Icon size={14} color={isActive ? preset.color : 'currentColor'} aria-hidden="true" />
            <span>{preset.label}</span>
          </button>
        );
      })}
    </div>
  );
}
