import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, ShieldCheck, Calculator, Clock, Sliders } from 'lucide-react';
import UniversalEligibilityWizard from '../components/eligibility/UniversalEligibilityWizard';
import SavedAssessmentsList from '../components/eligibility/SavedAssessmentsList';
import EntitlementCalculatorModal from '../components/eligibility/EntitlementCalculatorModal';
import UnsavedChangesDialog from '../components/common/UnsavedChangesDialog';
import ApplicantProfileSwitcher from '../components/eligibility/ApplicantProfileSwitcher';
import WelfareEligibilityMatrixTable from '../components/eligibility/WelfareEligibilityMatrixTable';
import EligibilitySimulationWorkspace from '../components/eligibility/EligibilitySimulationWorkspace';
import { getActiveApplicantProfile } from '../services/applicantProfileService';

const Eligibility = () => {
  const [activeTab, setActiveTab] = useState('wizard');
  const [refreshCount, setRefreshCount] = useState(0);
  const [isCalcOpen, setIsCalcOpen] = useState(false);

  const [wizardDirty, setWizardDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState(null);

  // Whose assessment this page is showing. The wizard and the saved list follow it.
  const [applicant, setApplicant] = useState(() => getActiveApplicantProfile());
  const [pendingChange, setPendingChange] = useState(null);

  // Switching, adding or editing the applicant restarts the wizard, so unsaved answers need a warning too.
  const guardApplicantChange = (run) => {
    if (activeTab === 'wizard' && wizardDirty) setPendingChange({ run });
    else run();
  };

  const discardAndChangeApplicant = () => {
    const { run } = pendingChange;
    setPendingChange(null);
    run();
  };

  const handleProfileChanged = () => {
    setApplicant(getActiveApplicantProfile());
    setRefreshCount((count) => count + 1);
  };

  // Switching tabs unmounts the wizard, so unsaved answers need the same warning.
  const requestTab = (tab) => {
    if (tab === activeTab) return;
    if (activeTab === 'wizard' && wizardDirty) setPendingTab(tab);
    else setActiveTab(tab);
  };

  const discardAndSwitch = () => {
    setActiveTab(pendingTab);
    setPendingTab(null);
  };

  const handleAssessmentSaved = () => {
    setRefreshCount((prev) => prev + 1);
  };

  return (
    <div className="section animate-fade-in" style={{ paddingBottom: '6rem' }}>
      <div className="container" style={{ maxWidth: '900px' }}>
        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              color: 'var(--accent-main)',
              fontSize: '0.875rem',
              fontWeight: '700',
              textTransform: 'uppercase',
              letterSpacing: '1px',
              marginBottom: '0.5rem',
            }}
          >
            <Sparkles size={18} /> Citizen Entitlement Guide
          </div>
          <h1 style={{ fontSize: 'clamp(2.25rem, 5vw, 3.25rem)', fontWeight: '800', marginBottom: '0.75rem' }}>
            Interactive Eligibility Checker
          </h1>
          <p style={{ fontSize: '1.15rem', color: 'var(--text-secondary)', maxWidth: '650px', margin: '0 auto' }}>
            Answer a few quick questions to see which key central and state civic schemes may be relevant to you. This is guidance, not an official eligibility decision.
          </p>
        </div>

        {/* Tab switcher */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            marginBottom: '2rem',
          }}
        >
          <button
            type="button"
            onClick={() => requestTab('wizard')}
            style={{
              padding: '0.6rem 1.5rem',
              borderRadius: '99px',
              fontWeight: '700',
              fontSize: '0.9rem',
              cursor: 'pointer',
              border: activeTab === 'wizard' ? '1px solid var(--accent-main)' : '1px solid var(--border-light)',
              background: activeTab === 'wizard' ? 'var(--accent-main)' : 'var(--glass-bg)',
              color: activeTab === 'wizard' ? 'var(--bg-main)' : 'var(--text-secondary)',
              transition: 'all 0.2s',
            }}
          >
            Run Eligibility Wizard
          </button>
          <button
            type="button"
            onClick={() => requestTab('matrix')}
            style={{
              padding: '0.6rem 1.5rem',
              borderRadius: '99px',
              fontWeight: '700',
              fontSize: '0.9rem',
              cursor: 'pointer',
              border: activeTab === 'matrix' ? '1px solid var(--accent-main)' : '1px solid var(--border-light)',
              background: activeTab === 'matrix' ? 'var(--accent-main)' : 'var(--glass-bg)',
              color: activeTab === 'matrix' ? 'var(--bg-main)' : 'var(--text-secondary)',
              transition: 'all 0.2s',
            }}
          >
            Scheme Matrix
          </button>
          <button
            type="button"
            onClick={() => requestTab('simulation')}
            style={{
              padding: '0.6rem 1.5rem',
              borderRadius: '99px',
              fontWeight: '700',
              fontSize: '0.9rem',
              cursor: 'pointer',
              border: activeTab === 'simulation' ? '1px solid var(--accent-main)' : '1px solid var(--border-light)',
              background: activeTab === 'simulation' ? 'var(--accent-main)' : 'var(--glass-bg)',
              color: activeTab === 'simulation' ? 'var(--bg-main)' : 'var(--text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s',
            }}
          >
            <Sliders size={16} aria-hidden="true" />
            <span>Simulation &amp; Counterfactuals</span>
          </button>
          <button
            type="button"
            onClick={() => requestTab('saved')}
            style={{
              padding: '0.6rem 1.5rem',
              borderRadius: '99px',
              fontWeight: '700',
              fontSize: '0.9rem',
              cursor: 'pointer',
              border: activeTab === 'saved' ? '1px solid var(--accent-main)' : '1px solid var(--border-light)',
              background: activeTab === 'saved' ? 'var(--accent-main)' : 'var(--glass-bg)',
              color: activeTab === 'saved' ? 'var(--bg-main)' : 'var(--text-secondary)',
              transition: 'all 0.2s',
            }}
          >
            Saved Assessments
          </button>
          <button
            type="button"
            onClick={() => setIsCalcOpen(true)}
            style={{
              padding: '0.6rem 1.5rem',
              borderRadius: '99px',
              fontWeight: '700',
              fontSize: '0.9rem',
              cursor: 'pointer',
              border: '1px solid #16a34a',
              background: '#f0fdf4',
              color: '#15803d',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.2s',
            }}
          >
            <Calculator size={16} />
            <span>Welfare Subsidy Maximizer</span>
          </button>
          <Link
            to="/temporal-policy"
            style={{
              padding: '0.6rem 1.5rem',
              borderRadius: '99px',
              fontWeight: '700',
              fontSize: '0.9rem',
              cursor: 'pointer',
              border: '1px solid var(--accent-main)',
              background: 'var(--bg-secondary)',
              color: 'var(--accent-main)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              textDecoration: 'none',
              transition: 'all 0.2s',
            }}
          >
            <Clock size={16} />
            <span>As-Of Policy Simulator</span>
          </Link>
        </div>

        {/* Transparent logic privacy banner */}
        <div
          className="glass-panel"
          style={{
            padding: '0.85rem 1.25rem',
            borderRadius: '0.75rem',
            marginBottom: '1.75rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            border: '1px solid var(--border-light)',
            fontSize: '0.85rem',
            color: 'var(--text-secondary)',
          }}
        >
          <ShieldCheck size={18} color="var(--accent-main)" style={{ flexShrink: 0 }} />
          <span>
            <strong>Auditable & Private:</strong> Eligibility criteria are evaluated locally in your browser using verified government scheme guidelines. Your financial and demographic answers are not uploaded to any remote server.
            {' '}
            <Link to="/eligibility/explanation-trail" style={{ color: 'var(--accent-main)', fontWeight: 600 }}>
              See which rules and answers informed your kept results
            </Link>
            {' · '}
            <Link to="/eligibility/rules-check" style={{ color: 'var(--accent-main)', fontWeight: 600 }}>
              Check scheme conditions against their official sources
            </Link>
          </span>
        </div>

        <ApplicantProfileSwitcher onProfileChanged={handleProfileChanged} onBeforeChange={guardApplicantChange} />

        {/* Content based on active tab */}
        {activeTab === 'wizard' && (
          <UniversalEligibilityWizard
            key={`${applicant.id}:${applicant.updatedAt}`}
            applicant={applicant}
            onAssessmentSaved={handleAssessmentSaved}
            onDirtyChange={setWizardDirty}
          />
        )}
        {activeTab === 'matrix' && (
          <WelfareEligibilityMatrixTable />
        )}
        {activeTab === 'simulation' && (
          <EligibilitySimulationWorkspace initialProfile={applicant} />
        )}
        {activeTab === 'saved' && (
          <SavedAssessmentsList
            refreshTrigger={refreshCount}
            applicantId={applicant.id}
            applicantName={applicant.name}
          />
        )}

        <UnsavedChangesDialog
          isOpen={pendingTab !== null}
          onStay={() => setPendingTab(null)}
          onDiscard={discardAndSwitch}
        />
        <UnsavedChangesDialog
          isOpen={pendingChange !== null}
          onStay={() => setPendingChange(null)}
          onDiscard={discardAndChangeApplicant}
        />

        {/* Welfare Entitlement Maximizer Modal */}
        <EntitlementCalculatorModal isOpen={isCalcOpen} onClose={() => setIsCalcOpen(false)} />
      </div>
    </div>
  );
};

export default Eligibility;
