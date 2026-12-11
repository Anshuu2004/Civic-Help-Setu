# Contributing to CivicBridge

Platform capacity evidence, trust configuration, CI-only limits and operator recovery:
[Platform scorecard](docs/PLATFORM_CAPACITY_SCORECARD.md) (#1285).

First off, thank you for considering contributing to CivicBridge! It's people like you that make this open-source civic-tech platform possible.

## How Can I Contribute?

### Reporting Bugs
If you find a bug, please create an issue using the Bug Report template.

### Suggesting Enhancements
If you have an idea for a new feature or improvement, please use the Feature Request template.

### Updating Civic Information
Public service information changes frequently. If you notice outdated or incorrect information in our mock data or service guides, please open an issue using the Incorrect Information template, or submit a Pull Request.

## Pull Request Process
1. Fork the repo and create your branch from `main`.
2. If you've added code that should be tested, add tests.
3. Ensure the test suite passes.
4. Make sure your code adheres to our code style (we use ESLint/Prettier).
5. Run the security checks (see below) before you push.
6. Update documentation if necessary.
7. Issue that pull request!

## Testing
The [pull request quality workflow](.github/workflows/pr-quality.yml) runs on every pull request to `main` and every push to `main`. It uses Node.js 22 (22.19.0 or newer, as required by the locked dependencies) and the committed npm lockfile. Run the same checks locally before opening a pull request:

```bash
npm ci
npm run lint
npm test
npm run build
```

The workflow shows install, lint, test, and build as separate steps. Lint, test, and build still run after another check fails, provided installation succeeded, so each result is visible. Any failed step makes the job fail; rerun the same command locally and include the fix in the PR. The npm cache stores downloaded packages only, with a key scoped to the runner OS, Node.js version, and lockfile hash. It does not cache `node_modules` or require deployment secrets.

For a successful run, confirm that the PR points to the intended `main` branch, `npm ci` used `package-lock.json`, lint and Vitest report no failures, the Vite production build succeeds, and the overall `Lint, tests and build` job is green. Maintainers can then mark that job as required in branch protection. The existing security checks remain separate.

Run unit and integration tests locally with Vitest:
```bash
npm test                                                      # run all tests
npm test -- --run src/services/roadSafetyBlackspotService.test.js # road-safety blackspot engine tests (#769)
npm test -- --run src/pages/RoadSafetyDashboard.test.jsx          # road-safety dashboard workspace UI tests (#769)
npm test -- --run src/components/admin/RoadHazardReviewQueue.test.jsx # road-safety hazard review queue tests (#769)
npm test -- --run tests/road-hazards.test.js                     # road-safety hazard API validation & abuse tests (#769)
npm test -- --run src/data/openContractingContract.test.js    # open-contracting schema & contract tests (#751)
npm test -- --run src/services/openContractingAnalyticsService.test.js # procurement red-flag analytics engine tests (#751)
npm test -- --run src/services/openContractingService.test.js # open-contracting service & storage tests (#751)
npm test -- --run tests/open-contracting-analytics.test.js    # open-contracting API validation & abuse tests (#751)
npm test -- --run src/pages/OpenContractingWorkspace.test.jsx # procurement analytics workspace UI tests (#751)
npm test -- --run src/services/provenanceService.test.js       # lineage DAG & cycle prevention tests (#777)
npm test -- --run src/pages/LineageExplorerWorkspace.test.jsx  # provenance explorer UI tests (#777)
npm test -- --run tests/knowledge-provenance.test.js          # provenance serverless API tests (#777)
npm test -- --run tests/knowledge-provenance-security.test.js # provenance security & PII tests (#777)
npm test -- --run src/services/citizenDraftSyncEngine.test.js # offline-first sync engine tests (#775)
npm test -- --run src/pages/CitizenDraftSyncWorkspace.test.jsx # sync workspace UI tests (#775)
npm test -- --run src/services/syntheticGeneratorEngine.test.js # synthetic dataset engine tests (#778)
npm test -- --run src/pages/SyntheticDatasetWorkspace.test.jsx # synthetic dataset workspace tests (#778)
npm test -- --run src/data/publicToiletContract.test.js              # public toilet contract & calculations (#758)
npm test -- --run src/services/publicToiletService.test.js           # public toilet service orchestration (#758)
npm test -- --run tests/public-toilets.test.js                      # public toilet API validation & receipt tests (#758)
npm test -- --run src/pages/PublicToiletDirectory.test.jsx           # public toilet workspace UI tests (#758)
npm test -- --run src/services/tenantIsolationService.test.js # tenant isolation service tests (#779)
npm test -- --run src/pages/TenantAdministrationWorkspace.test.jsx # tenant administration workspace tests (#779)
npm test -- --run tests/tenant-administration.test.js          # tenant administration API tests (#779)
npm test -- --run src/services/continuityPlannerService.test.js # continuity planner service & state machine tests (#780)
npm test -- --run src/services/municipalCertificateIssuanceService.test.js # municipal certificate issuance, QR verification & revocation tests (#2758)
npm test -- --run src/services/dependencyGraphEngine.test.js  # graph analysis, cycle detection & SPOF tests (#780)
npm test -- --run src/services/serviceReferralGraphService.test.js # service dependency graph and referral handoff tests (#2831)
npm test -- --run src/services/participatoryBudgetSecretBallotService.test.js # participatory budget secret-ballot, secret-sharing tally, audit & recount tests (#2760)
npm test -- --run src/services/publicWorksInspectionLedgerService.test.js # public-works hash-linked inspection ledger, role separation & tamper tests (#2759)
npm test -- --run src/services/potholeRepairVerificationService.test.js # pothole repair before-after verification, evidence integrity, sign-off & appeal tests (#2780)
npm test -- --run src/services/busStopVisionAuditService.test.js # bus-stop photo, OCR route-board and measurement audit workflow, review & appeal tests (#2779)
npm test -- --run src/services/transitCrowdingEdgeEstimationService.test.js # transit crowding edge-count estimation, privacy refusals, override & robustness tests (#2778)
npm test -- --run src/services/airQualityHotspotInspectionService.test.js # air-quality hotspot inspection zones, wind-sector candidates, privacy & audit tests (#2777)
npm test -- --run src/services/tapUptimeWaterQualityCorrelationService.test.js # tap uptime and water-quality complaint correlation rules, privacy, audit & fallback tests (#2776)
npm test -- --run src/pages/ContinuityPlannerWorkspace.test.jsx # incident response drill workspace & runbook tests (#780)
npm test -- --run src/services/counterDemandForecastingService.test.js # counter demand forecasting tests (#764)
npm test -- --run src/services/serviceOutageForecastService.test.js # outage forecast and verified fallback recommender tests (#2832)
npx vitest run src/services/constructionProgressEstimationService.test.js # construction progress estimation from dated site images tests (#2785)
npm test -- --run src/pages/CounterDemandForecastingWorkspace.test.jsx # counter demand workspace UI tests (#764)
npx vitest run src/services/treeInventoryService.test.js       # tree inventory domain/security tests (#749)
npx vitest run src/services/appointmentNoShowWaitlistService.test.js # appointment no-show forecast and waitlist optimizer (#2819)
npx vitest run src/services/treeInventoryMigrations.test.js    # tree schema migration/rollback tests (#749)
npx vitest run src/pages/TreeHealthInventory.test.jsx          # tree page public-projection tests (#749)
npx vitest run src/components/trees/TreeInventoryComponents.test.jsx # tree component/accessibility tests (#749)
npx vitest run src/services/evidenceVaultService.test.js        # secure evidence vault, grants and derivatives tests (#2830)
npx vitest run src/services/geoShardedDiscoveryService.test.js    # geo-sharded nearby-service discovery tests (#1240)
npx vitest run src/services/hearingTranscriptService.test.js        # public hearing transcription and captions tests (#2805)
npx vitest run src/services/meetingActionItemTrackerService.test.js # meeting action-item extraction and follow-up tracker tests (#2801)
npx vitest run src/services/wasteCollectionVerificationService.test.js# waste overflow and missed-collection verification tests (#2739)
npx vitest run src/services/waterLeakTriageService.test.js        # water-leak visual triage pipeline tests (#2740)
npx vitest run src/services/departmentEscalationGuideService.test.js src/pages/DepartmentEscalationGuideWorkspace.test.jsx # department escalation contact and process guide (#2852)
npx vitest run src/services/complaintAcknowledgementSlipService.test.js src/pages/ComplaintAcknowledgementSlipWorkspace.test.jsx # complaint acknowledgement PDF slip (#2851)
npx vitest run src/services/biometricGovernanceRegistryService.test.js # biometric governance and consent registry tests (#2764)
npx vitest run src/services/assistiveReferralNavigatorService.test.js # assistive-service referral navigator tests (#2812)
npx vitest run src/services/accountAutomationRiskService.test.js # synthetic account-abuse risk engine tests (#2765)
npx vitest run src/services/wardResidencyAttestationService.test.js # selective-disclosure ward residency attestation tests (#2761)
npx vitest run src/services/hospitalFacilityFaultService.test.js # hospital facility fault and accessibility reporting tests (#2784)
npx vitest run src/services/deviceLocalAttendanceAdapterService.test.js # device-local fingerprint attendance adapter tests (#2763)
npx vitest run src/services/kioskLivenessRecoveryService.test.js # consent-based kiosk liveness recovery tests (#2762)
npx vitest run src/services/roadDefectTriageService.test.js    # road-surface defect triage tests (#2718)
npx vitest run src/services/potholeDetectionService.test.js        # pothole and road-surface triage pipeline tests (#2738)
npx vitest run src/services/womenSafetyInfrastructureReportService.test.js # women-safety infrastructure reporting tests (#2814)
npx vitest run src/services/streetlightOutageService.test.js    # streetlight outage detection tests (#2724)
npx vitest run src/services/streetlightOutageWorkflow.test.js api/_lib/streetlightOutageReportStore.test.js # streetlight outage reporting workflow and store tests (#2744)
npx vitest run tests/streetlight-outage-reports.test.js src/pages/StreetlightOutageReportingWorkspace.test.jsx # streetlight outage reporting API and page tests (#2744)
npx vitest run src/services/counterAppointmentService.test.js # counter appointment slots, booking, cancellation and capacity tests (#2844)
npx vitest run tests/counter-appointments.test.js                 # counter appointments API auth, capacity and validation tests (#2844)
npx vitest run src/pages/CounterAppointmentWorkspace.test.jsx     # counter appointment workspace UI tests (#2844)
npx vitest run src/services/officeServiceHoursService.test.js # office service hours, holiday calendar, history and moderation tests (#2843)
npx vitest run tests/office-service-hours.test.js                 # office service hours API auth, validation and moderation tests (#2843)
npx vitest run src/pages/OfficeServiceHoursWorkspace.test.jsx     # office service hours workspace UI tests (#2843)
npx vitest run src/services/roadSignInventoryService.test.js    # road-sign readability and missing-sign inventory tests (#2730)
npx vitest run src/services/roadSignInspectionWorkflowService.test.js # road-sign inspection workflow rules, review and approval tests (#2750)
npx vitest run tests/road-sign-inspections.test.js tests/road-sign-inspections-store.test.js # road-sign inspection API, security and storage tests (#2750)
npx vitest run src/pages/RoadSignInspectionWorkspace.test.jsx # road-sign inspection workspace page tests, jsdom (#2750)
npx vitest run src/services/signageLegibilityAuditService.test.js # public signage multilingual legibility audit tests (#2787)
npx vitest run src/services/encroachmentInspectionEvidenceService.test.js # encroachment inspection evidence manager tests (#2786)
npx vitest run src/services/grievanceReviewerBalancingService.test.js # grievance reviewer workload balancing (#2820)
npx vitest run src/services/citizenSensorTrustService.test.js    # citizen sensor calibration and trust scoring tests (#2835)
npx vitest run src/services/versionedEligibilityPolicyService.test.js # versioned eligibility rules engine tests (#2734)
npx vitest run src/data/eligibilityPolicyOfficialRuleSets.test.js # official rule sets: sources, dates and test cases (#2754)
npx vitest run src/services/eligibilityPolicyWorkflowService.test.js # eligibility rules workflow: review, publish, decisions, appeals, retention (#2754)
npx vitest run tests/eligibility-policy-store.test.js # eligibility rules storage: memory and Firestore stores, indexes (#2754)
npx vitest run tests/eligibility-policies-api.test.js # eligibility rules API: auth, roles, limits, dispatcher, Origin check (#2754)
npx vitest run src/pages/EligibilityRulesCheckWorkspace.test.jsx src/pages/EligibilityPolicyStaffWorkspace.test.jsx # eligibility rules pages (#2754)
npx vitest run src/services/sourceReliabilityService.test.js    # source reliability scoring and contradiction resolver tests (#2824)
npx vitest run src/services/publicAssetDamageService.test.js    # public-asset damage report workflow tests (#2729)
npx vitest run src/services/publicAssetDamageWorkflow.test.js src/services/publicAssetRegistry.test.js src/services/publicAssetDamageI18n.test.js    # public-asset damage workflow, registry and translations (#2749)
npx vitest run api/_lib/publicAssetDamageStore.test.js tests/public-asset-damage.test.js src/pages/PublicAssetDamageWorkspace.test.jsx    # public-asset damage storage, API and page (#2749)
npx vitest run src/services/signalCrossingMonitorService.test.js    # signal and crossing visibility monitor tests (#2723)
npx vitest run src/services/signalOutageWorkflowService.test.js    # signal outage reporting workflow rules tests (#2743)
npx vitest run tests/signal-outage-store.test.js    # signal outage report storage tests (#2743)
npx vitest run tests/signal-outage-reports.test.js    # signal outage reports API, roles and privacy tests (#2743)
npx vitest run src/pages/SignalOutageReportWorkspace.test.jsx    # signal outage report page tests (#2743)
npx vitest run src/services/geospatialJurisdictionResolverService.test.js    # geospatial jurisdiction resolver tests (#2834)
npx vitest run src/services/seniorDoorstepServiceRequestService.test.js # senior doorstep service request and visit verification tests (#2813)
npx vitest run src/services/semanticDuplicateGrievanceService.test.js # cross-channel duplicate grievance detection tests (#2733)
npx vitest run src/services/duplicateGrievanceWorkflow.test.js # duplicate grievance intake, review, appeal and retention workflow (#2753)
npx vitest run src/services/duplicateGrievanceEvaluation.test.js # duplicate suggestion evaluation harness (#2753)
npx vitest run api/_lib/duplicateGrievanceStore.test.js # duplicate grievance store contract and Firestore index coverage (#2753)
npx vitest run tests/duplicate-grievances-api.test.js # /api/duplicate-grievances integration tests (#2753)
npx vitest run src/pages/DuplicateGrievanceWorkspace.test.jsx # complaint and duplicate review page (#2753)
npx vitest run src/services/mapChangeProposalService.test.js    # civic map change proposals, review and audit tests (#2823)
npx vitest run src/services/floodDepthEstimationService.test.js    # flood-depth estimation from calibrated imagery tests (#2728)
npx vitest run src/services/floodReportWorkflowService.test.js    # flood report validation, assessment, review, correction and views (#2748)
npx vitest run src/services/floodEvidenceProviders.test.js    # rainfall, elevation and gauge evidence providers (#2748)
npx vitest run api/_lib/floodDepthReportStore.test.js    # flood report store contract, in-memory and Firestore double (#2748)
npx vitest run tests/flood-depth-reports.test.js    # flood-depth-reports API roles, jurisdiction, privacy and audit (#2748)
npx vitest run src/pages/FloodDepthReportingWorkspace.test.jsx    # flood reporting page, review and dashboard (jsdom) (#2748)
npx vitest run src/services/citizenDecisionExplanationService.test.js # decision explanation and contestability tests (#2828)
npx vitest run src/services/caseClosureQualityAuditorService.test.js    # case closure quality auditor tests (#2833)
npx vitest run src/services/formOcrCorrectionService.test.js # form OCR review and correction workflow tests (#2735)
npx vitest run src/services/buildingAccessibilityWalkthroughService.test.js    # public-building accessibility audit tests (#2731)
npx vitest run src/services/buildingAccessibilityAuditWorkflow.test.js api/_lib/buildingAccessibilityAuditStore.test.js tests/building-accessibility-audits-api.test.js    # public-building accessibility audit workflow, storage and API tests (#2751)
npx vitest run src/pages/BuildingAccessibilityAuditWorkspace.test.jsx    # public-building accessibility audit page tests (#2751)
npx vitest run src/services/wasteCollectionVerificationService.test.js    # waste overflow and missed-collection verification tests (#2719)
npx vitest run src/services/accessibilityConformanceRunnerService.test.js    # accessibility conformance runner tests (#2836)
npx vitest run src/services/modelRegistryService.test.js    # model registry, promotion gates and drift monitoring tests (#2825)
npx vitest run src/services/dumpingHotspotService.test.js    # illegal-dumping hotspot discovery tests (#2725)
npx vitest run src/services/illegalDumpingWorkflowService.test.js    # illegal-dumping workflow glue tests (#2745)
npx vitest run tests/illegal-dumping-hotspots.test.js tests/illegal-dumping-hotspot-store.test.js    # illegal-dumping API and store tests (#2745)
npm test -- --run src/pages/IllegalDumpingHotspotWorkspace.test.jsx    # illegal-dumping reporting and staff dashboard UI tests (#2745)
npx vitest run src/services/childSafeHazardReportService.test.js # child-safe hazard reporting tests (#2815)
npx vitest run src/services/ruleScenarioSimulatorService.test.js    # rules-engine scenario simulator tests (#2826)
npx vitest run src/services/drainHazardDetectionService.test.js   # drain blockage and sanitation hazard pipeline tests (#2741)
npx vitest run src/services/waterLeakTriageService.test.js    # water-leak and pipeline-break visual triage tests (#2720)
npx vitest run src/services/overdueGrievanceReminderService.test.js src/pages/OverdueGrievanceRemindersWorkspace.test.jsx # overdue grievance reminder dashboard service and workspace tests (#2858)
npx vitest run src/services/resolutionFeedbackService.test.js src/pages/ResolutionFeedbackWorkspace.test.jsx # post-resolution feedback survey service and workspace tests (#2857)
npx vitest run src/services/handwrittenCounterIntakeService.test.js # handwritten counter intake tests (#2736)
npx vitest run src/services/handwrittenCounterIntakeService.persistence.test.js    # handwritten intake queue additions: async seal, restore, permanent failures (#2756)
npx vitest run src/services/handwrittenIntakeWorkflow.test.js    # handwritten intake server checks, roles, idempotency, deletion and retention (#2756)
npx vitest run src/services/handwrittenIntakeSecureQueue.test.js    # handwritten intake encrypted device queue: AES-GCM, tamper, owner binding, retention (#2756)
npx vitest run src/services/handwrittenIntakeClient.test.js    # handwritten intake HTTP/demo clients and recogniser fallback (#2756)
npx vitest run api/_lib/handwrittenIntakeStore.test.js    # handwritten intake Firestore/memory store contract and index coverage (#2756)
npx vitest run tests/handwritten-intake-api.test.js    # handwritten intake sync API, auth, salt and routing (#2756)
npx vitest run src/pages/HandwrittenIntakeWorkspace.test.jsx    # handwritten intake staff page: verify, queue, offline, sign-out (#2756)
npx vitest run src/services/damageAssessmentTriageService.test.js    # damage assessment triage tests (#2837)
npx vitest run src/services/footpathAccessibilityAuditService.test.js# footpath accessibility audit pipeline tests (#2742)
npx vitest run src/services/drainHazardTriageService.test.js    # open-drain blockage and sanitation hazard detection tests (#2721)
npx vitest run src/services/toiletInspectionService.test.js    # public toilet inspection assistant tests (#2726)
npx vitest run src/services/toiletInspectionWorkflow.test.js    # toilet inspection checklist, review and ticket workflow (#2746)
npx vitest run api/_lib/toiletInspectionStore.test.js    # toilet inspection Firestore and memory store (#2746)
npx vitest run tests/toilet-inspections-api.test.js    # toilet inspection API security and flow (#2746)
npx vitest run src/pages/ToiletInspectionWorkspace.test.jsx    # toilet inspection page (#2746)
npx vitest run src/services/multilingualComplaintTriageService.test.js    # multilingual complaint triage tests (#2732)
npx vitest run src/services/complaintTriageWorkflowService.test.js src/services/complaintTriagePrivacy.test.js # complaint triage workflow and redaction tests (#2752)
npx vitest run tests/complaint-triage-store.test.js tests/complaint-triage-api.test.js # complaint triage storage, Firestore indexes and API tests (#2752)
npx vitest run src/pages/ComplaintTriageWorkspace.test.jsx       # complaint triage page tests (#2752)
npx vitest run src/services/shelterSupplyReconciliationService.test.js # shelter capacity and supply reconciliation tests (#2816)
npx vitest run src/services/footpathAccessAuditService.test.js    # accessible-footpath obstruction and broken-ramp audit tests (#2722)
npx vitest run src/services/syntheticAnalyticsSandboxService.test.js    # synthetic analytics sandbox, release gates and access tests (#2827)
npx vitest run src/services/documentTransparencyLogService.test.js # document transparency log tests (#2737)
npx vitest run src/services/documentVerificationWorkflow.test.js api/_lib/documentTransparencyLogStore.test.js tests/document-verification-api.test.js # document verification workflow, storage and API tests (#2757)
npx vitest run src/pages/DocumentVerificationWorkspace.test.jsx src/pages/DocumentIssuerWorkspace.test.jsx # document verification pages (#2757)
DOC_LOG_SCALE_N=100000 npx vitest run tests/document-verification-scale.test.js # document log scale checks, default N=5000 (#2757)
npx vitest run src/services/treeHealthReportingService.test.js    # tree-health and dangerous-branch reporting tests (#2727)
npx vitest run src/services/treeHealthReportWorkflow.test.js    # tree-health report workflow: intake, roles, inspection status, weather re-ranking (#2747)
npx vitest run tests/tree-health-reports.test.js    # tree-health reports API: auth, jurisdiction, personal-data refusal, arborist actions (#2747)
npx vitest run tests/tree-health-report-store.test.js    # tree-health report store: in-memory and Firestore double, versions, audit chain (#2747)
npx vitest run src/pages/TreeHealthReportingWorkspace.test.jsx    # tree-health reporting page: form, lists, Hindi, arborist dashboard (#2747)
npx vitest run src/services/reliefDuplicateClaimReviewService.test.js # relief duplicate-claim review tests (#2817)
npx vitest run src/services/pedestrianBarrierService.test.js       # pedestrian barrier graph & service tests (#757)
npx vitest run src/services/fraudPatternAlertingService.test.js # fraud-pattern alerting and human investigation controls (#2821)
npx vitest run src/services/assetMaintenancePassportService.test.js # asset QR/NFC maintenance passport (#2822)
npx vitest run src/services/roadworkNoticeService.test.js # roadwork noticeboard logic, expiry and moderation tests (#2841)
npx vitest run tests/roadwork-notices.test.js # roadwork noticeboard API, roles and rate-limit tests (#2841)
npx vitest run src/pages/RoadworkNoticeboard.test.jsx # roadwork noticeboard page tests (#2841)
npx vitest run src/services/waterPointLocatorService.test.js # ward-wise water point locator logic, moderation and history tests (#2839)
npx vitest run tests/water-point-locator.test.js # water point locator API, roles and rate-limit tests (#2839)
npx vitest run src/pages/WaterPointLocator.test.jsx # water point locator page tests (#2839)
npx vitest run src/services/waterTankerAllocationService.test.js # water tanker delivery verification, equitable allocation and anomaly review (#2775)
npx vitest run src/services/debrisTraceabilityService.test.js # construction debris signed-event traceability, QR scan and anomaly detection (#2774)
npx vitest run src/services/excavationPermitConflictService.test.js # roadwork excavation permit conflict detection, review workflow and rescheduling (#2773)
npx vitest run src/services/civicApiContractRegistryService.test.js # department API contract registry and integration health monitor (#2793)
npx vitest run src/services/municipalAssetTwinService.test.js # municipal asset digital twin: ownership, history, condition index and forecast evaluation (#2772)
npx vitest run src/services/ussdSmsGatewayService.test.js # USSD/SMS status and complaint intake gateway (#2790)
npx vitest run src/services/complaintRootCauseGraphService.test.js # complaint root-cause graph, entity resolution review and baseline evaluation (#2771)
npx vitest run src/services/pedestrianBarrierMigrations.test.js    # pedestrian schema migration/rollback tests (#757)
npx vitest run src/services/workflowEventBusService.test.js # workflow event bus, idempotency, DLQ and replay tests (#2829)
npx vitest run tests/pedestrian-barriers.test.js                   # pedestrian barrier API validation tests (#757)
npx vitest run tests/pedestrian-barriers-security.test.js          # pedestrian security, injection & replay tests (#757)
npx vitest run src/pages/AccessibleRouteBarrierWorkspace.test.jsx  # accessible barrier workspace UI tests (#757)
```

Architecture, data model, state machine, graph routing rules, and verification integrity for the accessible pedestrian route barrier map are documented in [docs/ACCESSIBLE_PEDESTRIAN_ROUTE_BARRIERS.md](docs/ACCESSIBLE_PEDESTRIAN_ROUTE_BARRIERS.md).
npx vitest run src/services/streetlightService.test.js        # streetlight clustering & repair service tests (#756)
npx vitest run src/services/streetlightAccessControl.test.js  # streetlight RBAC & privacy scoping tests (#756)
npx vitest run src/services/complaintStatusTimelineService.test.js # complaint status timeline, department handoff history, roles and corrections tests (#2846)
npx vitest run src/pages/ComplaintStatusTimelineWorkspace.test.jsx # complaint status timeline workspace UI tests (#2846)
npx vitest run src/services/attachmentSafeUploadService.test.js # complaint attachment metadata stripping, compression, validation, limits and moderation tests (#2845)
npx vitest run src/pages/AttachmentSafeUploadWorkspace.test.jsx # complaint attachment upload workspace UI tests (#2845)
npx vitest run src/services/streetlightMigrations.test.js     # streetlight schema migration & rollback tests (#756)
npx vitest run src/pages/StreetlightOutageWorkspace.test.jsx   # streetlight workspace & accessible UI tests (#756)
npx vitest run src/data/ghgInventoryContract.test.js          # GHG inventory calculation & projection contract tests (#753)
npx vitest run src/services/ghgInventoryAccessControl.test.js # GHG role & jurisdiction scoping tests (#753)
npx vitest run src/services/ghgInventoryMigrations.test.js    # GHG inventory migration, rollback & retention tests (#753)
npx vitest run src/services/ghgInventoryService.test.js       # GHG inventory workflow & state machine tests (#753)
npx vitest run src/pages/GhgInventoryWorkspace.test.jsx       # GHG inventory workspace UI & accessibility tests (#753)
npx vitest run tests/ghg-inventory.test.js                    # GHG submission API auth, idempotency & abuse tests (#753)
npx vitest run src/services/publicContactDirectoryService.test.js src/pages/PublicContactDirectoryPage.test.jsx tests/public-contact-directory.test.js # public-service contact directory rules, page and API tests (#2848)
```

Architecture, data model, spatial clustering algorithms, explainability ruleset, and technician workflows for streetlight outages are documented in [docs/streetlight-outage-clustering.md](docs/streetlight-outage-clustering.md).

Architecture, data model, calculation methodology, uncertainty bands, role/jurisdiction scoping, retention and rollback for the municipal greenhouse-gas inventory are documented in [docs/municipal-greenhouse-gas-inventory.md](docs/municipal-greenhouse-gas-inventory.md).
npx vitest run src/services/civicIssueCategoryGuideService.test.js src/pages/CivicIssueCategoryGuidePage.test.jsx tests/civic-issue-category-guide.test.js # civic issue category guide rules, page and API tests (#2849)
npx vitest run src/services/waterQualityService.test.js        # water quality domain & supersession tests (#754)
npx vitest run src/services/waterQualityRulesEngine.test.js    # deterministic IS 10500 compliance tests (#754)
npx vitest run src/services/waterQualityValidation.test.js     # anti-PII & schema validation tests (#754)
npx vitest run tests/water-quality-register.test.js            # serverless API abuse guard tests (#754)
npx vitest run src/pages/WaterQualityRegister.test.jsx         # water register UI & accessibility tests (#754)
npx vitest run src/services/complaintDraftService.test.js src/pages/ComplaintDraftsPage.test.jsx # complaint draft save, resume and explicit submit tests (#2850)
npx vitest run src/services/publicProjectService.test.js       # public project domain & state transition tests (#752)
npx vitest run src/services/evidenceVerificationService.test.js # evidence integrity & CV advisory tests (#752)
npx vitest run tests/public-projects.test.js                 # public project serverless API & abuse tests (#752)
npx vitest run src/pages/PublicProjectsWorkspace.test.jsx      # public project workspace UI & a11y tests (#752)
npx vitest run src/services/routePlanning/service.test.js       # waste collection route planning service & optimization tests (#755)
npx vitest run src/services/routePlanning/migrations.test.js    # route planning schema migration & rollback tests (#755)
npx vitest run tests/route-planning-security.test.js            # route planning anti-PII, injection & tamper tests (#755)
npx vitest run src/pages/RoutePlanningWorkspace.test.jsx        # route planning workspace UI & accessibility tests (#755)
```

Architecture, data model, vehicle capacity optimization, segregation audit seals, and privacy safeguards for municipal waste collection route planning are documented in [docs/route-planning-architecture.md](docs/route-planning-architecture.md) (#755).

Architecture, data model, state machines, CV discrepancy policy, and rollback strategy for public projects are documented in [docs/geospatial-public-projects.md](docs/geospatial-public-projects.md).

Architecture, data model, roles, triage boundaries, CSV format, migrations and operational limits for the tree inventory are documented in [docs/tree-health-inventory.md](docs/tree-health-inventory.md).
Water quality standards (IS 10500:2012), data models, cryptographic seals, and audit runbooks are documented in [docs/water-quality-register.md](docs/water-quality-register.md).
Architecture, data model, k-anonymity privacy safeguards, explainable recommendations, and test suites for the Anonymized Ward-Level Civic Issue Heatmap are documented in [docs/ANONYMIZED_WARD_ISSUE_HEATMAP.md](docs/ANONYMIZED_WARD_ISSUE_HEATMAP.md) (#763).

Relief operations (#747) — need intake, verification, deterministic forecasting,
transactional stock reservations, human approval, dispatch, delivery
confirmation, audit and public projections:
```bash
npx vitest run src/services/reliefOperationsService.test.js       # workflow, RBAC, transactions, duplicates, PII
npx vitest run src/services/reliefForecastEngine.test.js          # clustering, forecast, fallback, medical boundary
npx vitest run src/services/reliefOperationsMigrations.test.js    # empty DB, legacy data, rollback, retention
npx vitest run src/pages/ReliefOperationsWorkspace.test.jsx       # page and component/accessibility tests
npx vitest run tests/relief-operations-api.test.js                # public API validation, abuse and privacy
```

Architecture, data model, state machines, role/capability matrix, forecast
boundaries, threat model, retention, rollback and the manual acceptance script
are documented in [docs/RELIEF_OPERATIONS.md](docs/RELIEF_OPERATIONS.md).

Civic Micro-Volunteer Task Board (#759) — claim, submit evidence, human
moderation, reopen, deterministic explainable suggestions, retention and audit:
```bash
npx vitest run src/data/microVolunteerContract.test.js       # states, validation, deterministic matching
npx vitest run src/services/microVolunteerService.test.js    # lifecycle, claim races, RBAC, privacy, abuse
npx vitest run src/services/microVolunteerMigrations.test.js # empty/legacy migration, indexes, retention, rollback
npx vitest run src/services/volunteerSkillMatchingService.test.js # volunteer skill matching and credential wallet (#2818)
npx vitest run src/pages/MicroVolunteerTaskBoard.test.jsx    # page roles, states and accessibility semantics
npx vitest run tests/micro-volunteer-api.test.js             # API auth, idempotency, injection, rate limits
```

Architecture, collections, state machines, role matrix, deterministic ruleset,
retention, migrations, rollback, environment variables, operational limits and
the manual fallback are documented in
[docs/micro-volunteer-task-board.md](docs/micro-volunteer-task-board.md).

Offline Emergency Civic Information Card (#761) — verified local contacts,
offline install/refresh, stale warnings, optimistic concurrency, reviewer
workflow, deterministic recommendations, retention and rollback:
```bash
npx vitest run src/services/offlineEmergencyCardService.test.js       # public card, offline lifecycle, workflow, RBAC, security
npx vitest run src/services/offlineEmergencyCardMigrations.test.js    # empty/legacy migration, indexes, retention, rollback
npx vitest run src/services/offlineEmergencyCardAccessControl.test.js # roles, capabilities and jurisdiction scoping
npx vitest run src/pages/OfflineEmergencyCardWorkspace.test.jsx       # workspace states and accessibility semantics
npx vitest run src/components/offlineEmergencyCard/OfflineEmergencyCardContactForm.test.jsx # form validation
npx vitest run src/components/offlineEmergencyCard/OfflineEmergencyCardViews.test.jsx # installed card and source form states
npx vitest run src/services/wardResourceAllocationService.test.js # ward crew/equipment allocation optimizer tests (#2769)
npx vitest run src/services/wardDemandForecastService.test.js # ward-level weekly demand forecasting tests (#2768)
```

Architecture, collections, state machine, role matrix, deterministic ruleset,
retention, migrations, rollback, environment, official data sources and the
manual fallback are documented in
[docs/offline-emergency-civic-card.md](docs/offline-emergency-civic-card.md).

Government-form OCR review (#2755) — citizen review of structured OCR results
or manual entry, encrypted time-limited submissions, hand-off to the matching
service, staff queue, receipts, audit and retention (no OCR engine, no upload):
```bash
npx vitest run src/services/formOcrCorrectionService.test.js   # review core from #2888 (unchanged behaviour)
npx vitest run src/services/formOcrReviewWorkflow.test.js      # replay, hand-off, roles, jurisdiction, statuses, retention, audit
npx vitest run src/services/formOcrReviewSession.test.js       # OCR file parsing, body building, prefill, strings, API client
npx vitest run api/_lib/formOcrReviewStore.test.js             # memory and Firestore store contract, TTL field, indexes
npx vitest run tests/form-ocr-review-api.test.js               # API auth, fail-closed secret, encryption at rest, CSRF, limits
npx vitest run src/pages/FormOcrReviewWorkspace.test.jsx       # review page, fallback, staff, receipts, languages, accessibility
```

Data flow, roles, storage, encryption, retention, setup and limits are documented in
[docs/form-ocr-review-workflow.md](docs/form-ocr-review-workflow.md).
Evidence bundle custody governance (#2766) — consent versions and withdrawal,
human review, overrides and appeals, corrections that keep originals, signatures
and key rotation, auditable deletion, retention, recovery and paper fallback:
```bash
npx vitest run src/services/evidenceCustodyGovernance.test.js # one block per maintainer item (#2766)
npx vitest run tests/evidence-custody-governance-api.test.js # API governance, signatures, concurrent requests (#2766)
npx vitest run src/pages/VerifiableEvidenceBundleWorkspace.governance.test.jsx # workspace controls (#2766)
```

Rules, key governance, storage, deletion and the manual fallback runbook are in
[docs/EVIDENCE_BUNDLE_CUSTODY_LEDGER.md](docs/EVIDENCE_BUNDLE_CUSTODY_LEDGER.md) section 6.

## Security checks
Every PR runs a secret scan, a dependency audit and a lint for unsafe HTML/JS patterns. Locally:
```bash
npm run lint:security
node scripts/security/audit-report.mjs --omit-dev --level high
gitleaks dir . --config .gitleaks.toml --redact --no-banner   # needs gitleaks installed
```
Never commit real keys (frontend `VITE_` variables are public). What each check does, what to do when one fails, and how to handle false positives: [docs/SECURITY_CHECKS.md](docs/SECURITY_CHECKS.md).

## Code Style
- We use standard React conventions.
- Use functional components and hooks.
- Semantic HTML is required for accessibility.
- CSS is handled via Vanilla CSS in `index.css`. Please use existing CSS variables for colors, typography, and spacing.

## Public metadata contract changes

Run `npm run contracts:check -- --base <full-base-commit-sha>` when changing civic
schemas and `npm run contracts:validate -- <public-metadata.json>` to preflight a
producer batch. The PR quality workflow checks versioned registry changes against
its verified base commit. Keep ownership, compatibility and migration audit
records alongside the schema. See [Civic data quality contracts](docs/CIVIC_DATA_QUALITY_CONTRACTS.md)
for supported entities, the existing import integration, limits and rollback.

Regional directory device-local review, history, limits and rollout: [docs/REGIONAL_SERVICE_DIRECTORY.md](docs/REGIONAL_SERVICE_DIRECTORY.md).

## Internal civic event contract changes

Use the existing bus and the `events` section of the shared registry rather than
creating another event system. Run `npm run contracts:check -- --base <full-base-commit-sha>`
and the generated sample, real CLI and bus integration tests described in
[the event contract runbook](docs/CIVIC_EVENT_CONTRACTS.md). Retain published
versions, owned change history and consumer migration records.
