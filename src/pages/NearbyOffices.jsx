import { useState, useEffect, useMemo } from 'react';
import { parseSlugParam } from '../utils/searchParams';
import { Link, useLocation } from 'react-router-dom';
import StandardPageHeader from '../components/common/StandardPageHeader';
import {
  Compass,
  Layers,
  List,
  Map as MapIcon,
  Accessibility,
  CheckSquare,
} from 'lucide-react';
import AccessibilityNeedsPlannerModal from '../components/location/AccessibilityNeedsPlannerModal';
import PhysicalVisitDossierModal from '../components/location/PhysicalVisitDossierModal';
import {
  filterCivicOffices,
  requestUserCoordinates,
  getCachedUserCoordinates,
} from '../services/locationService';
import InteractiveOfficeMap from '../components/location/InteractiveOfficeMap';
import LocationFilterToolbar from '../components/location/LocationFilterToolbar';
import OfficeCard from '../components/location/OfficeCard';
import AppointmentModal from '../components/location/AppointmentModal';
import OfficeAccessibilityRatingModal from '../components/location/OfficeAccessibilityRatingModal';
import TransitDirectionsGuideModal from '../components/location/TransitDirectionsGuideModal';
import OfficeFootfallAdvisorModal from '../components/location/OfficeFootfallAdvisorModal';
import { AccessibilityFilterBar } from '../components/location/AccessibilityFacilityPanel';
import { filterOfficesByAccessibilityAndLanguage } from '../services/accessibilityMapService';
import { getServiceById } from '../services/serviceCatalog';
import LocationPermissionPanel, { LOCATION_REQUEST_BUTTON_ID } from '../components/location/LocationPermissionPanel';
import NearbyOfficesEmptyState from '../components/location/NearbyOfficesEmptyState';
import {
  LOCATION_STATUS,
  canRequestLocation,
  statusFromErrorKind,
  readDeniedFlag,
  writeDeniedFlag,
  queryGeolocationPermission,
} from '../utils/locationPermission';
import { useToast } from '../context/ToastContext';

const NearbyOffices = () => {
  const routerLocation = useLocation();
  const { toast } = useToast();

  // Search & Filter State
  const initialParams = useMemo(() => new URLSearchParams(routerLocation.search), [routerLocation.search]);
  const [searchQuery, setSearchQuery] = useState('');
  const [manualLocalityQuery, setManualLocalityQuery] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedChannel, setSelectedChannel] = useState('all');
  const [maxRadiusKm, setMaxRadiusKm] = useState(50);
  const [onlyOpenNow, setOnlyOpenNow] = useState(false);
  const [onlyWheelchair, setOnlyWheelchair] = useState(false);
  const [serviceFilter, setServiceFilter] = useState(() => parseSlugParam(initialParams.get('service')) || '');
  const activeSelectedService = useMemo(() => (serviceFilter ? getServiceById(serviceFilter) : null), [serviceFilter]);
  const [selectedFacilities, setSelectedFacilities] = useState([]);
  const [selectedLanguages, setSelectedLanguages] = useState([]);

  // Location & Geolocation State
  const [userCoords, setUserCoords] = useState(() => getCachedUserCoordinates());
  const [locationStatus, setLocationStatus] = useState(() =>
    readDeniedFlag() ? LOCATION_STATUS.DENIED : LOCATION_STATUS.IDLE
  );
  const [permissionState, setPermissionState] = useState('unknown');

  // View & Modal State
  const [viewMode, setViewMode] = useState('split'); // 'split' | 'map' | 'list'
  const [selectedOffice, setSelectedOffice] = useState(null);
  const [auditingOffice, setAuditingOffice] = useState(null);
  const [transitOffice, setTransitOffice] = useState(null);
  const [footfallOffice, setFootfallOffice] = useState(null);
  const [bookingOffice, setBookingOffice] = useState(null);
  const [dossierOffice, setDossierOffice] = useState(null);
  const [isAccessibilityModalOpen, setIsAccessibilityModalOpen] = useState(false);

  // Initialize service query param if arriving from a specific service details page
  useEffect(() => {
    const params = new URLSearchParams(routerLocation.search);
    const sId = parseSlugParam(params.get('service'));
    if (sId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setServiceFilter(sId);
      toast?.info?.(`Filtering facilitation centers for ${sId.replace(/-/g, ' ')}`);
    }
    // Toast helpers are recreated whenever toasts change; depending on them would re-fire this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routerLocation.search]);

  // Read the browser's permission state without prompting. Geolocation itself is only ever
  // requested from the explicit button below, never on load.
  useEffect(() => {
    let cancelled = false;
    let permissionStatus = null;
    const applyState = (state) => {
      setPermissionState(state);
      if (state === 'denied') {
        writeDeniedFlag(true);
        setLocationStatus(LOCATION_STATUS.DENIED);
      } else if (state === 'granted' || state === 'prompt') {
        // The user changed the setting in the browser: allow a deliberate new attempt.
        writeDeniedFlag(false);
        setLocationStatus((prev) => (prev === LOCATION_STATUS.DENIED ? LOCATION_STATUS.IDLE : prev));
      }
    };
    const onChange = () => applyState(permissionStatus.state);
    queryGeolocationPermission().then(({ state, status }) => {
      if (cancelled) return;
      permissionStatus = status;
      applyState(state);
      if (status) status.addEventListener?.('change', onChange);
    });
    return () => {
      cancelled = true;
      permissionStatus?.removeEventListener?.('change', onChange);
    };
  }, []);

  // Request GPS Location handler (only reachable from an explicit button press)
  const handleRequestLocation = async () => {
    if (!canRequestLocation({ status: locationStatus, permissionState })) return;
    setLocationStatus(LOCATION_STATUS.REQUESTING);
    try {
      const coords = await requestUserCoordinates();
      setUserCoords(coords);
      setLocationStatus(LOCATION_STATUS.IDLE);
      writeDeniedFlag(false);
      toast?.success?.('Current GPS location detected successfully.', 'Location Acquired');
    } catch (err) {
      const status = statusFromErrorKind(err.kind);
      if (status === LOCATION_STATUS.DENIED) writeDeniedFlag(true);
      setLocationStatus(status);
    }
  };

  const focusLocationPanel = () => {
    const btn = document.getElementById(LOCATION_REQUEST_BUTTON_ID);
    if (btn && !btn.disabled) {
      btn.scrollIntoView?.({ block: 'center' });
      btn.focus();
    }
  };

  const handleClearLocation = () => {
    setUserCoords(null);
    setLocationStatus(readDeniedFlag() ? LOCATION_STATUS.DENIED : LOCATION_STATUS.IDLE);
    sessionStorage.removeItem('civicbridge_user_coords');
    toast?.info?.('Location filter cleared.');
  };

  const handleToggleFacility = (key) => {
    setSelectedFacilities((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleToggleLanguage = (lang) => {
    setSelectedLanguages((prev) =>
      prev.includes(lang) ? prev.filter((l) => l !== lang) : [...prev, lang]
    );
  };

  const handleClearAccessibilityFilters = () => {
    setSelectedFacilities([]);
    setSelectedLanguages([]);
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedState('');
    setSelectedDistrict('');
    setSelectedChannel('all');
    setMaxRadiusKm(50);
    setOnlyOpenNow(false);
    setOnlyWheelchair(false);
    setServiceFilter('');
    setSelectedFacilities([]);
    setSelectedLanguages([]);
    toast?.info?.('All discovery filters have been reset.');
  };

  // Filtered offices memo
  const filteredOffices = useMemo(() => {
    const baseOffices = filterCivicOffices({
      userCoords,
      searchQuery,
      state: selectedState,
      district: selectedDistrict,
      channel: selectedChannel,
      maxRadiusKm,
      serviceId: serviceFilter,
      onlyOpenNow,
      onlyWheelchairAccessible: onlyWheelchair,
    });

    return filterOfficesByAccessibilityAndLanguage({
      offices: baseOffices,
      requiredFacilities: selectedFacilities,
      requiredLanguages: selectedLanguages,
      localityQuery: manualLocalityQuery || searchQuery,
      state: selectedState,
      district: selectedDistrict,
    });
  }, [
    userCoords,
    searchQuery,
    manualLocalityQuery,
    selectedState,
    selectedDistrict,
    selectedChannel,
    maxRadiusKm,
    serviceFilter,
    onlyOpenNow,
    onlyWheelchair,
    selectedFacilities,
    selectedLanguages,
  ]);

  const hasAccuracyNote = userCoords && Number.isFinite(userCoords.accuracy) && userCoords.accuracy > 1000;

  return (
    <div className="section animate-fade-in" style={{ paddingBottom: '5rem' }}>
      <div className="container" style={{ maxWidth: '1280px' }}>
        {/* Page Header */}
        {/* Standard Page Header */}
        <StandardPageHeader
          eyebrow="Location-Aware Civic Discovery"
          eyebrowIcon={<Compass size={18} />}
          badgeText="Live Directory"
          badgeType="accent"
          title="Find Nearby Public Offices & Seva Kendras"
          subtitle="Locate official government facilitation centers, RTOs, Passport Seva Kendras, and Aadhaar centers. Check live operating hours, directions, and book electronic visit tokens."
          maxWidth="750px"
        >
          <Link
            className="btn btn-secondary"
            to={serviceFilter ? `/comparison?service=${encodeURIComponent(serviceFilter)}` : '/comparison'}
          >
            Compare offices side by side
          </Link>
        </StandardPageHeader>

        {/* View Mode Switcher & Counter Strip */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1.25rem',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div>
            <span style={{ fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary)' }}>
              Showing {filteredOffices.length} Civic Centers
            </span>
            {userCoords && (
              <span style={{ fontSize: '0.85rem', color: 'var(--accent-main)', marginLeft: '0.5rem' }}>
                • Sorted by closest to you
              </span>
            )}
            {serviceFilter && (
              <span
                style={{
                  fontSize: '0.8rem',
                  marginLeft: '0.5rem',
                  padding: '0.2rem 0.5rem',
                  borderRadius: '99px',
                  background: 'rgba(56, 189, 248, 0.15)',
                  color: 'var(--accent-main)',
                  fontWeight: '600',
                }}
              >
                Service: {serviceFilter}
              </span>
            )}
            {manualLocalityQuery && (
              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginLeft: '0.5rem' }}>
                • Searching: {manualLocalityQuery}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setIsAccessibilityModalOpen(true)}
              className="btn btn-secondary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '0.85rem',
                padding: '0.45rem 0.85rem',
              }}
            >
              <Accessibility size={16} color="var(--success)" />
              <span>Accessibility Needs Planner</span>
            </button>
            <button
              type="button"
              onClick={() => setDossierOffice(selectedOffice || filteredOffices[0] || null)}
              className="btn btn-secondary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '0.85rem',
                padding: '0.45rem 0.85rem',
              }}
            >
              <CheckSquare size={16} color="var(--accent-main)" />
              <span>Visit Dossier Checklist</span>
            </button>

            {/* View Mode Buttons */}
            <div
              role="group"
              aria-label="Office display view switcher"
              className="nearby-offices-view-switcher"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                maxWidth: '100%',
                background: 'var(--glass-bg)',
                borderRadius: '0.6rem',
                padding: '0.25rem',
                border: '1px solid var(--border-light)',
                gap: '0.25rem',
                boxShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.05)',
              }}
            >
              <button
                type="button"
                id="view-mode-split"
                aria-pressed={viewMode === 'split'}
                aria-label="Split view showing both map and directory list"
                onClick={() => setViewMode('split')}
                style={{
                  padding: '0.45rem 0.85rem',
                  borderRadius: '0.45rem',
                  fontSize: '0.85rem',
                  fontWeight: viewMode === 'split' ? '700' : '600',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  transition: 'background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease',
                  background: viewMode === 'split' ? 'var(--accent-main)' : 'transparent',
                  color: viewMode === 'split' ? '#ffffff' : 'var(--text-secondary)',
                  boxShadow: viewMode === 'split' ? '0 1px 3px rgba(0, 0, 0, 0.2)' : 'none',
                }}
              >
                <Layers size={15} aria-hidden="true" />
                <span>Split View</span>
              </button>
              <button
                type="button"
                id="view-mode-map"
                aria-pressed={viewMode === 'map'}
                aria-label="Map only view"
                onClick={() => setViewMode('map')}
                style={{
                  padding: '0.45rem 0.85rem',
                  borderRadius: '0.45rem',
                  fontSize: '0.85rem',
                  fontWeight: viewMode === 'map' ? '700' : '600',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  transition: 'background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease',
                  background: viewMode === 'map' ? 'var(--accent-main)' : 'transparent',
                  color: viewMode === 'map' ? '#ffffff' : 'var(--text-secondary)',
                  boxShadow: viewMode === 'map' ? '0 1px 3px rgba(0, 0, 0, 0.2)' : 'none',
                }}
              >
                <MapIcon size={15} aria-hidden="true" />
                <span>Map Only</span>
              </button>
              <button
                type="button"
                id="view-mode-list"
                aria-pressed={viewMode === 'list'}
                aria-label="Directory list only view"
                onClick={() => setViewMode('list')}
                style={{
                  padding: '0.45rem 0.85rem',
                  borderRadius: '0.45rem',
                  fontSize: '0.85rem',
                  fontWeight: viewMode === 'list' ? '700' : '600',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  transition: 'background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease',
                  background: viewMode === 'list' ? 'var(--accent-main)' : 'transparent',
                  color: viewMode === 'list' ? '#ffffff' : 'var(--text-secondary)',
                  boxShadow: viewMode === 'list' ? '0 1px 3px rgba(0, 0, 0, 0.2)' : 'none',
                }}
              >
                <List size={15} aria-hidden="true" />
                <span>Directory List</span>
              </button>
            </div>
          </div>
        </div>

        {/* Manual Locality / PIN Search */}
        <div
          style={{
            marginBottom: '1rem',
            padding: '0.5rem',
            background: 'var(--bg-main)',
            borderRadius: '0.6rem',
            border: '1px solid var(--border-light)',
            fontSize: '0.9rem',
          }}
        >
          <label
            style={{
              fontSize: '0.85rem',
              fontWeight: '700',
              color: 'var(--text-tertiary)',
              textTransform: 'uppercase',
              marginBottom: '0.35rem',
              display: 'block',
            }}
          >
            Search by locality, area, or PIN code
          </label>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              type="text"
              id="office-locality-manual-search"
              aria-label="Search offices by locality, area, or PIN code"
              placeholder="e.g. 'Janakpuri', '110058', 'Vasant Vihar'"
              value={manualLocalityQuery}
              onChange={(e) => setManualLocalityQuery(e.target.value)}
              style={{
                flex: '1',
                borderRadius: '0.5rem',
                padding: '0.5rem 0.75rem',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-light)',
                fontSize: '0.95rem',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="button"
              onClick={() => setManualLocalityQuery('')}
              style={{
                borderRadius: '0.5rem',
                padding: '0.5rem 0.75rem',
                background: 'var(--accent-main)',
                border: 'none',
                color: '#ffffff',
                fontSize: '0.9rem',
                fontWeight: '600',
                cursor: 'pointer',
              }}
            >
              Go
            </button>
          </div>
        </div>

        {/* Filter Toolbar Component */}
        <LocationFilterToolbar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          selectedState={selectedState}
          onStateChange={(st) => {
            setSelectedState(st);
            setSelectedDistrict('');
          }}
          selectedDistrict={selectedDistrict}
          onDistrictChange={setSelectedDistrict}
          selectedChannel={selectedChannel}
          onChannelChange={setSelectedChannel}
          maxRadiusKm={maxRadiusKm}
          onRadiusChange={setMaxRadiusKm}
          onlyOpenNow={onlyOpenNow}
          onOpenNowChange={setOnlyOpenNow}
          onlyWheelchair={onlyWheelchair}
          onWheelchairChange={setOnlyWheelchair}
          userCoords={userCoords}
          onRequestLocation={focusLocationPanel}
          onClearLocation={handleClearLocation}
          isLocating={locationStatus === LOCATION_STATUS.REQUESTING}
          onResetFilters={handleResetFilters}
        />

        {/* Accessibility & Language Coverage Filter Bar */}
        <AccessibilityFilterBar
          selectedFacilities={selectedFacilities}
          onToggleFacility={handleToggleFacility}
          selectedLanguages={selectedLanguages}
          onToggleLanguage={handleToggleLanguage}
          onClearFilters={handleClearAccessibilityFilters}
        />

        {!userCoords && (
          <LocationPermissionPanel
            status={locationStatus}
            permissionState={permissionState}
            onRequestLocation={handleRequestLocation}
          />
        )}

        {hasAccuracyNote && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: '0.75rem 0' }}>
            Your location is approximate (about {Math.round(userCoords.accuracy)} m), so distances may be off.
          </p>
        )}

        {/* Dynamic Layout Based on View Mode */}
        {viewMode === 'map' && (
          <div
            className="nearby-offices-map-view"
            style={{ marginBottom: '2rem', width: '100%', minWidth: 0, overflowX: 'hidden' }}
          >
            <InteractiveOfficeMap
              offices={filteredOffices}
              userCoords={userCoords}
              selectedOffice={selectedOffice}
              onSelectOffice={setSelectedOffice}
              onBookAppointment={(off) => setBookingOffice(off)}
            />
          </div>
        )}

        {viewMode === 'list' && (
          <div
            className="nearby-offices-list-view"
            style={{ width: '100%', minWidth: 0, overflowX: 'hidden' }}
          >
            {filteredOffices.length === 0 ? (
              <NearbyOfficesEmptyState
                searchQuery={searchQuery}
                selectedState={selectedState}
                selectedDistrict={selectedDistrict}
                selectedChannel={selectedChannel}
                maxRadiusKm={maxRadiusKm}
                onlyOpenNow={onlyOpenNow}
                onlyWheelchair={onlyWheelchair}
                selectedFacilities={selectedFacilities}
                selectedLanguages={selectedLanguages}
                serviceFilter={serviceFilter}
                userCoords={userCoords}
                onResetFilters={handleResetFilters}
                onExpandRadius={() => setMaxRadiusKm((prev) => Math.min(prev + 50, 200))}
                onClearSearch={() => setSearchQuery('')}
                onClearAccessibility={handleClearAccessibilityFilters}
              />
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 360px), 1fr))',
                  gap: '1.5rem',
                  width: '100%',
                }}
              >
                {filteredOffices.map((office) => (
                  <OfficeCard
                    key={office.id}
                    office={office}
                    selectedService={activeSelectedService}
                    isSelected={selectedOffice?.id === office.id}
                    onSelect={setSelectedOffice}
                    onBookAppointment={(off) => setBookingOffice(off)}
                    onAuditAccessibility={(off) => setAuditingOffice(off)}
                    onShowTransit={(off) => setTransitOffice(off)}
                    onShowFootfall={(off) => setFootfallOffice(off)}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {viewMode === 'split' && (
          <div
            className="nearby-offices-split-view"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))',
              gap: '1.75rem',
              alignItems: 'start',
              width: '100%',
              minWidth: 0,
              overflowX: 'hidden',
            }}
          >
            {/* Left: Sticky Visual Map */}
            <div
              style={{
                position: 'sticky',
                top: '1.5rem',
                minWidth: 0,
                width: '100%',
                maxHeight: 'calc(100vh - 3rem)',
                overflowY: 'auto',
              }}
            >
              <InteractiveOfficeMap
                offices={filteredOffices}
                userCoords={userCoords}
                selectedOffice={selectedOffice}
                onSelectOffice={setSelectedOffice}
                onBookAppointment={(off) => setBookingOffice(off)}
              />
            </div>

            {/* Right: Scrollable Office Directory Cards */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '1.25rem',
                minWidth: 0,
                width: '100%',
              }}
            >
              {filteredOffices.length === 0 ? (
                <NearbyOfficesEmptyState
                  searchQuery={searchQuery}
                  selectedState={selectedState}
                  selectedDistrict={selectedDistrict}
                  selectedChannel={selectedChannel}
                  maxRadiusKm={maxRadiusKm}
                  onlyOpenNow={onlyOpenNow}
                  onlyWheelchair={onlyWheelchair}
                  selectedFacilities={selectedFacilities}
                  selectedLanguages={selectedLanguages}
                  serviceFilter={serviceFilter}
                  userCoords={userCoords}
                  onResetFilters={handleResetFilters}
                  onExpandRadius={() => setMaxRadiusKm((prev) => Math.min(prev + 50, 200))}
                  onClearSearch={() => setSearchQuery('')}
                  onClearAccessibility={handleClearAccessibilityFilters}
                />
              ) : (
                filteredOffices.map((office) => (
                  <OfficeCard
                    key={office.id}
                    office={office}
                    selectedService={activeSelectedService}
                    isSelected={selectedOffice?.id === office.id}
                    onSelect={setSelectedOffice}
                    onBookAppointment={(off) => setBookingOffice(off)}
                    onAuditAccessibility={(off) => setAuditingOffice(off)}
                    onShowTransit={(off) => setTransitOffice(off)}
                    onShowFootfall={(off) => setFootfallOffice(off)}
                  />
                ))
              )}
            </div>
          </div>
        )}

        {/* Appointment Token Modal */}
        <AppointmentModal
          isOpen={Boolean(bookingOffice)}
          onClose={() => setBookingOffice(null)}
          office={bookingOffice}
          prefilledService={serviceFilter}
        />

        {/* Office Accessibility Rating & Audit Modal */}
        <OfficeAccessibilityRatingModal
          isOpen={Boolean(auditingOffice)}
          office={auditingOffice}
          onClose={() => setAuditingOffice(null)}
        />

        {/* Transit & Navigation Guide Modal */}
        <TransitDirectionsGuideModal
          isOpen={Boolean(transitOffice)}
          onClose={() => setTransitOffice(null)}
          office={transitOffice}
        />

        {/* Accessibility Needs Planner Modal */}
        <AccessibilityNeedsPlannerModal
          isOpen={isAccessibilityModalOpen}
          onClose={() => setIsAccessibilityModalOpen(false)}
          initialOfficeId={selectedOffice?.id}
        />
        <OfficeFootfallAdvisorModal
          isOpen={Boolean(footfallOffice)}
          onClose={() => setFootfallOffice(null)}
          office={footfallOffice}
        />
        <PhysicalVisitDossierModal
          isOpen={Boolean(dossierOffice)}
          office={dossierOffice}
          selectedService={activeSelectedService}
          onClose={() => setDossierOffice(null)}
        />
      </div>
    </div>
  );
};

export default NearbyOffices;
