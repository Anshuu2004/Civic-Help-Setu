/* global process */
import { withApiErrorContract } from './_lib/errorContract.js';
import fairScheduler from "./_lib/fairSchedulerRoute.js";
import partnerIngestion from "./_lib/partner-ingestion.js";
import abuseControlPlane from "./_lib/abuse-control-plane.js";
import applicationEvents from "./_lib/application-events.js";
import civicAgentCostCarbon from "./_lib/civic-agent-cost-carbon.js";
import civicAgentPolicy from "./_lib/civic-agent-policy.js";
import civicContractTestMarketplace from "./_lib/civic-contract-test-marketplace.js";
import civicTechIntegrationSandbox from "./_lib/handlers/civic-tech-integration-sandbox.js";
import civicRecommendationExperimentation from "./_lib/civic-recommendation-experimentation.js";
import recommendationFairnessAudit from "./_lib/handlers/recommendation-fairness-audit.js";
import explainableServiceRanker from "./_lib/handlers/explainable-service-ranker.js";
import civicSourceFreshnessPrediction from "./_lib/civic-source-freshness-prediction.js";
import counterJourney from "./_lib/counter-journey.js";
import handwrittenIntake from "./_lib/handlers/handwritten-intake.js";
import importBatches from "./_lib/import-batches.js";
import neighbourhoodResourceExchange from "./_lib/neighbourhood-resource-exchange.js";
import roadHazards from "./_lib/road-hazards.js";

/**
 * Single Vercel serverless entry point for all Civic Help Setu API routes.
 * Keeping handlers under api/_lib prevents Vercel from deploying each file
 * as a separate function while preserving their public /api/* URLs.
 *
 * All mutation endpoints are protected by CSRF, Origin and CORS validation
 * (api/_lib/requestSecurity.js). Read-only endpoints (GET/HEAD/OPTIONS) remain
 * publicly accessible. Configuration is via server-only environment variables:
 *   APP_ORIGIN, APP_ALLOWED_ORIGINS, APP_CORS_ALLOW_CREDENTIALS,
 *   CSRF_COOKIE_NAME, CSRF_HEADER_NAME, APP_REQUIRE_ORIGIN, APP_ALLOW_MISSING_ORIGIN
 */
import bottleneckFeedback from "./_lib/handlers/bottleneck-feedback.js";
import accessibilityAccommodation from "./_lib/handlers/accessibility-accommodation.js";
import birthDeathCorrection from "./_lib/handlers/birth-death-correction.js";
import grievanceDepartmentRouting from "./_lib/handlers/grievance-department-routing.js";
import complaintTriage from "./_lib/handlers/complaint-triage.js";
import addressChange from "./_lib/handlers/address-change-corrections.js";
import agentWorkflows from "./_lib/handlers/agent-workflows.js";
import anganwadiCalendar from "./_lib/handlers/anganwadi-calendar.js";
import businessLicence from "./_lib/handlers/business-licence-feedback.js";
import catalogueVisualQa from "./_lib/handlers/catalogue-visual-qa.js";
import certificateReadiness from "./_lib/handlers/certificate-readiness.js";
import communityFacility from "./_lib/handlers/community-facility-corrections.js";
import contactVerificationCampaign from "./_lib/handlers/contact-verification-campaign.js";
import publicContactDirectory from "./_lib/handlers/public-contact-directory.js";
import civicContributionPipeline from "./_lib/handlers/civic-contribution-pipeline.js";
import counterDemandReports from "./_lib/handlers/counter-demand-reports.js";
import crematorium from "./_lib/handlers/crematorium-corrections.js";
import emailPreferences from "./_lib/handlers/email/preferences.js";
import emailVerify from "./_lib/handlers/email/verify.js";
import fireCompliance from "./_lib/handlers/fire-compliance-feedback.js";
import knowledgeProvenance from "./_lib/handlers/knowledge-provenance.js";
import libraryCorrections from "./_lib/handlers/library-corrections.js";
import formFieldTranslationMemory from "./_lib/handlers/form-field-translation-memory.js";
import libraryResourceDirectory from "./_lib/handlers/library-resource-directory.js";
import pdsObservations from "./_lib/handlers/pds-observations.js";
import pensionLifeCertificate from "./_lib/handlers/pension-life-certificate.js";
import parkMaintenanceSchedule from "./_lib/handlers/park-maintenance-schedule.js";
import counterAppointments from "./_lib/handlers/counter-appointments.js";
import officeServiceHours from "./_lib/handlers/office-service-hours.js";
import officeComparison from "./_lib/handlers/office-comparison.js";
import officeVerificationCampaigns from "./_lib/handlers/office-verification-campaigns.js";
import officeQueueObservatory from "./_lib/handlers/office-queue-observatory.js";
import privacyExports from "./_lib/handlers/privacy-exports.js";
import propertyTaxObjection from "./_lib/handlers/property-tax-objection.js";
import rentalChecklist from "./_lib/handlers/rental-checklist-corrections.js";
import sendEmail from "./_lib/handlers/send-email.js";
import shareByEmail from "./_lib/handlers/share-by-email.js";
import tenderCorrections from "./_lib/handlers/tender-corrections.js";
import transitConcessions from "./_lib/handlers/transit-concessions.js";
import transportLostAndFound from "./_lib/handlers/transport-lost-and-found.js";
import busStopAccessibilityAudit from "./_lib/handlers/bus-stop-accessibility-audit.js";
import buildingAccessibilityAudits from "./_lib/handlers/building-accessibility-audits.js";
import openContractingAnalytics from "./_lib/handlers/open-contracting-analytics.js";
import wardBudgetProposals from "./_lib/handlers/ward-budget-proposals.js";
import wardAnalytics from "./_lib/handlers/ward-analytics.js";
import waterTankerReports from "./_lib/handlers/water-tanker-reports.js";
import workflowCompletionAnalytics from "./_lib/handlers/workflow-completion-analytics.js";
import wasteCollectionReliability from "./_lib/handlers/waste-collection-reliability.js";
import waterMeterDispute from "./_lib/handlers/water-meter-dispute.js";
import civicSurveys from "./_lib/handlers/civic-surveys.js";
import firewallScan from "./_lib/handlers/firewall-scan.js";
import noticeOrderExplainer from "./_lib/handlers/notice-order-explainer.js";
import caregiverDocumentChecklist from "./_lib/handlers/caregiver-document-checklist.js";
import seniorProxyAssistance from "./_lib/handlers/senior-proxy-assistance.js";
import mgnregaEvidenceBuilder from "./_lib/handlers/mgnrega-evidence-builder.js";
import pmKisanExceptionGuide from "./_lib/handlers/pm-kisan-exception-guide.js";
import schemeRenewalCalendar from "./_lib/handlers/scheme-renewal-calendar.js";
import scholarshipDelayTracker from "./_lib/handlers/scholarship-delay-tracker.js";
import serviceAvailabilityStatus from "./_lib/handlers/service-availability-status.js";
import draftRetentionCleanup from "./_lib/handlers/draft-retention-cleanup.js";
import serviceCatalogExport from "./_lib/handlers/service-catalog-export.js";
import staleDataAlerts from "./_lib/handlers/stale-data-alerts.js";
import adminSourceCitationChecker from "./_lib/handlers/admin-source-citation-checker.js";
import serviceNextStepGuide from "./_lib/handlers/service-next-step-guide.js";
import recommendationFeedbackLoop from "./_lib/handlers/recommendation-feedback-loop.js";
import searchResultExplanations from "./_lib/handlers/search-result-explanations.js";
import performanceBudgetChecks from "./_lib/handlers/performance-budget-checks.js";
import privacySafeAnalytics from "./_lib/handlers/privacy-safe-analytics.js";
import contentChangeSummary from "./_lib/handlers/content-change-summary.js";
import privacySafeServiceFeedback from "./_lib/handlers/privacy-safe-service-feedback.js";
import publicNoticeArchive from "./_lib/handlers/public-notice-archive.js";
import catalogCompletenessScore from "./_lib/handlers/catalog-completeness-score.js";
import officialUrlValidator from "./_lib/handlers/official-url-validator.js";



import verifiablePresentations from "./_lib/handlers/verifiable-presentations.js";
import voterRollAssistant from "./_lib/handlers/voter-roll-assistant.js";

import digitalTwinSimulations from "./_lib/handlers/digital-twin-simulations.js";
import temporalPolicy from "./_lib/handlers/temporal-policy.js";
import treePlantationSurvival from "./_lib/handlers/tree-plantation-survival.js";
import treeHealthReports from "./_lib/handlers/tree-health-reports.js";
import utilityOutageAssistance from "./_lib/handlers/utility-outage-assistance.js";
import udidJourneyNavigator from "./_lib/handlers/udid-journey-navigator.js";
import portalChangeMonitor from "./_lib/handlers/portal-change-monitor.js";
import agentReviewStudio from "./_lib/handlers/agent-review-studio.js";
import agentToolRegistry from "./_lib/handlers/agent-tool-registry.js";
import agentMemoryScope from "./_lib/handlers/agent-memory-scope.js";
import agentApprovalInbox from "./_lib/handlers/agent-approval-inbox.js";
import civicAgentEval from "./_lib/handlers/civic-agent-eval.js";
import aiHallucinationReports from "./_lib/handlers/ai-hallucination-reports.js";

import verifiableEvidenceBundles from "./_lib/handlers/verifiable-evidence-bundles.js";


import zkAttributeProofVerify from "./_lib/handlers/zk-attribute-proof-verify.js";
import federatedCivicQuery from "./_lib/handlers/federated-civic-query.js";
import searchQueryRecovery from "./_lib/handlers/search-query-recovery.js";


import civicDataCleanRoom from "./_lib/handlers/civic-data-clean-room.js";

import floodIncidentReports from "./_lib/handlers/flood-incident-reports.js";
import floodDepthReports from "./_lib/handlers/flood-depth-reports.js";
import schoolZoneAudits from "./_lib/handlers/school-zone-audits.js";
import civicDraftSync from "./_lib/handlers/civic-draft-sync.js";
import schoolDefectRegister from "./_lib/handlers/school-defect-register.js";
import roadSignInspections from "./_lib/handlers/road-sign-inspections.js";
import publicAssetDamage from "./_lib/handlers/public-asset-damage.js";
import illegalDumpingHotspots from "./_lib/handlers/illegal-dumping-hotspots.js";
import streetlightOutageReports from "./_lib/handlers/streetlight-outage-reports.js";
import signalOutageReports from "./_lib/handlers/signal-outage-reports.js";
import eligibilityPolicies from "./_lib/handlers/eligibility-policies.js";
import heatReliefObservations from "./_lib/handlers/heat-relief-observations.js";

import { GET as graphGET, POST as graphPOST } from "./_lib/graphRoute.js";
import {
  GET_REVIEW_QUEUE as reviewQueueGET,
  POST as reviewPOST,
  POST_APPROVE as approvePOST,
  POST_REJECT as rejectPOST,
} from "./_lib/graphRoute.js";

import accessibilityInspector from "./_lib/handlers/accessibility-inspector.js";

import publicToilets from "./_lib/handlers/public-toilets.js";
import documentVerification from "./_lib/handlers/document-verification.js";
import duplicateGrievances from "./_lib/handlers/duplicate-grievances.js";
import toiletInspections from "./_lib/handlers/toilet-inspections.js";
import formOcrReview from "./_lib/handlers/form-ocr-review.js";
import pedestrianBarriers from "./_lib/handlers/pedestrian-barriers.js";
import accessibilityBarrierSla from "./_lib/handlers/accessibility-barrier-sla.js";
import waterQualityRegister from "./_lib/handlers/water-quality-register.js";
import waterbodyRestoration from "./_lib/handlers/waterbody-restoration.js";
import roadworkNotices from "./_lib/handlers/roadwork-notices.js";
import waterPointLocator from "./_lib/handlers/water-point-locator.js";
import publicProjects from "./_lib/handlers/public-projects.js";
import wardIssueHeatmap from "./_lib/handlers/ward-issue-heatmap.js";
import tenantAdministration from "./_lib/handlers/tenant-administration.js";
import ghgInventory from "./_lib/handlers/ghg-inventory.js";
import microVolunteer from "./_lib/handlers/micro-volunteer.js";
import reliefOperations from "./_lib/handlers/relief-operations.js";
import disasterReliefBoard from "./_lib/handlers/disaster-relief-board.js";
import jurisdictionHandoff from "./_lib/handlers/jurisdiction-handoff.js";
import redactedSharingRoom from "./_lib/handlers/redacted-sharing-room.js";

import agentSandbox from "./_lib/handlers/agent-sandbox.js";
import agentIncidentResponse from "./_lib/handlers/agent-incident-response.js";
import policySimulation from "./_lib/handlers/policy-simulation.js";
import serviceChangeSandbox from "./_lib/handlers/service-change-sandbox.js";
import civicReleaseLedger from "./_lib/handlers/civic-release-ledger.js";
import civicChaosEngineering from "./_lib/handlers/civic-chaos-engineering.js";
import complaintQualityCoach from "./_lib/handlers/complaint-quality-coach.js";
import grievanceCompletenessCoach from "./_lib/handlers/grievance-completeness-coach.js";
import civicIssueCategoryGuide from "./_lib/handlers/civic-issue-category-guide.js";
import civicEvidenceLocker from "./_lib/handlers/civic-evidence-locker.js";
import journeyBenchmark from "./_lib/handlers/journey-benchmark.js";
import civicKnowledgeGraph from "./_lib/handlers/civic-knowledge-graph.js";
import multiRegionStatus from "./_lib/handlers/multi-region-status.js";
import caseCollaboration from "./_lib/handlers/case-collaboration.js";
import duplicateCaseDetector from "./_lib/handlers/duplicate-case-detector.js";
import jurisdictionSearch from "./_lib/handlers/jurisdiction-search.js";
import preparationPacket from "./_lib/handlers/preparation-packet.js";
import feeReceiptDirectory from "./_lib/handlers/fee-receipt-directory.js";
import grievanceSlaPlanner from "./_lib/handlers/grievance-sla-planner.js";
import rtiCaseManager from "./_lib/handlers/rti-case-manager.js";
import tenderWatchlist from "./_lib/handlers/tender-watchlist.js";
import wardWorksExplorer from "./_lib/handlers/ward-works-explorer.js";
import structuredFeedback from "./_lib/handlers/structured-feedback.js";
import offlineDirectoryCache from "./_lib/handlers/offline-directory-cache.js";
import submissionReceipts from "./_lib/handlers/submission-receipts.js";
import applicationStatusAudit from "./_lib/handlers/application-status-audit.js";
import bulkEditPreview from "./_lib/handlers/bulk-edit-preview.js";
import scheduledPublication from "./_lib/handlers/scheduled-publication.js";
import catalogDuplicateReview from "./_lib/handlers/catalog-duplicate-review.js";
import serviceArchiveRestore from "./_lib/handlers/service-archive-restore.js";
import catalogChangeReason from "./_lib/handlers/catalog-change-reason.js";
import roleScopedCatalogPermissions from "./_lib/handlers/role-scoped-catalog-permissions.js";
import staleServiceReviewQueue from "./_lib/handlers/stale-service-review-queue.js";
import syntheticDatasets from "./_lib/syntheticDatasets.js";
import cacheManagement from "./_lib/handlers/cache-management.js";
import { withRequestSecurity } from "./_lib/requestSecurity.js";
import { createMeshReadinessHandler } from "./_lib/handlers/mesh-readiness.js";
import { createMeshReadinessLayer } from "./_lib/mesh/middleware.js";
import { createDefaultGatewayMiddleware, getGatewayHealth, getGatewayMetrics } from "./_lib/gateway/gatewayMiddleware.js";
import { getDefaultRegistry as getContractRegistry } from "./_lib/versioning/contractRegistry.js";
import { SUPPORTED_VERSIONS, DEFAULT_VERSION } from "./_lib/versioning/versionConfig.js";
import { createIdempotencyLayer, resolveIdempotencyConfig } from "./_lib/idempotencyMiddleware.js";
import { createCacheMiddleware, getCacheSystem } from "./_lib/cacheMiddleware.js";
import { createCacheFeatureFlagEngine } from "../src/services/distributedCache/index.js";
import { createDefaultBackpressureMiddleware } from "./_lib/backpressureMiddleware.js";


const baseHandlers = {
  "bottleneck-feedback": bottleneckFeedback,
  "content-change-summary": contentChangeSummary,
  "privacy-safe-service-feedback": privacySafeServiceFeedback,
  "grievance-department-routing": grievanceDepartmentRouting,
  "complaint-triage": complaintTriage,
  "fair-scheduler": fairScheduler,
  "partner-ingestion": partnerIngestion,
  "abuse-control-plane": abuseControlPlane,
  "application-events": applicationEvents,
  "civic-agent-cost-carbon": civicAgentCostCarbon,
  "civic-agent-policy": civicAgentPolicy,
  "civic-contract-test-marketplace": civicContractTestMarketplace,
  "civic-tech-integration-sandbox": civicTechIntegrationSandbox,
  "civic-recommendation-experimentation": civicRecommendationExperimentation,
  "recommendation-fairness-audit": recommendationFairnessAudit,
  "explainable-service-ranker": explainableServiceRanker,
  "civic-source-freshness-prediction": civicSourceFreshnessPrediction,
  "counter-journey": counterJourney,
  "handwritten-intake": handwrittenIntake,
  "import-batches": importBatches,
  "neighbourhood-resource-exchange": neighbourhoodResourceExchange,
  "road-hazards": roadHazards,
  "agent-incident-response": agentIncidentResponse,
  "address-change-corrections": addressChange,
  "agent-workflows": agentWorkflows,
  "anganwadi-calendar": anganwadiCalendar,
  "agent-review-studio": agentReviewStudio,
  "agent-tool-registry": agentToolRegistry,
  "agent-memory-scope": agentMemoryScope,
  "agent-approval-inbox": agentApprovalInbox,
  "civic-agent-eval": civicAgentEval,
  "ai-hallucination-reports": aiHallucinationReports,
  "business-licence-feedback": businessLicence,

  "civic-data-clean-room": civicDataCleanRoom,

  "catalogue-visual-qa": catalogueVisualQa,
  "contact-verification-campaign": contactVerificationCampaign,
  "public-contact-directory": publicContactDirectory,

  "civic-surveys": civicSurveys,
  "accessibility-inspector": accessibilityInspector,
  "community-facility-corrections": communityFacility,
  "civic-contribution-pipeline": civicContributionPipeline,
  "counter-demand-reports": counterDemandReports,
  "crematorium-corrections": crematorium,
  "digital-twin-simulations": digitalTwinSimulations,
  "email/preferences": emailPreferences,
  "email/verify": emailVerify,
  "federated-civic-query": federatedCivicQuery,
  "search-query-recovery": searchQueryRecovery,
  "fire-compliance-feedback": fireCompliance,
  "firewall-scan": firewallScan,
  "flood-incident-reports": floodIncidentReports,
  "flood-depth-reports": floodDepthReports,
  "heat-relief-observations": heatReliefObservations,
  "heatwave-cooling-directory": heatReliefObservations,
  "knowledge-provenance": knowledgeProvenance,
  "civic-release-ledger": civicReleaseLedger,
  "library-corrections": libraryCorrections,
  "form-field-translation-memory": formFieldTranslationMemory,
  "library-resource-directory": libraryResourceDirectory,
  "office-comparison": officeComparison,
  "mgnrega-evidence-builder": mgnregaEvidenceBuilder,
  "office-verification-campaigns": officeVerificationCampaigns,
  "open-contracting-analytics": openContractingAnalytics,
  "pds-observations": pdsObservations,
  "park-maintenance-schedule": parkMaintenanceSchedule,
  "counter-appointments": counterAppointments,
  "office-service-hours": officeServiceHours,
  "pedestrian-barriers": pedestrianBarriers,
  "accessibility-barrier-sla": accessibilityBarrierSla,
  "accessibility-accommodation": accessibilityAccommodation,
  "privacy-exports": privacyExports,
  "caregiver-document-checklist": caregiverDocumentChecklist,
  "pm-kisan-exception-guide": pmKisanExceptionGuide,
  "scheme-renewal-calendar": schemeRenewalCalendar,
  "scholarship-delay-tracker": scholarshipDelayTracker,
  "service-availability-status": serviceAvailabilityStatus,
  "office-queue-observatory": officeQueueObservatory,
  "birth-death-correction": birthDeathCorrection,
  "draft-retention-cleanup": draftRetentionCleanup,
  "service-catalog-export": serviceCatalogExport,
  "stale-data-alerts": staleDataAlerts,
  "admin-source-citation-checker": adminSourceCitationChecker,
  "service-next-step-guide": serviceNextStepGuide,
  "recommendation-feedback-loop": recommendationFeedbackLoop,
  "search-result-explanations": searchResultExplanations,
  "performance-budget-checks": performanceBudgetChecks,
  "pension-life-certificate": pensionLifeCertificate,
  "privacy-safe-analytics": privacySafeAnalytics,
  "public-notice-archive": publicNoticeArchive,
  "property-tax-objection": propertyTaxObjection,
  "catalog-completeness-score": catalogCompletenessScore,
  "certificate-readiness": certificateReadiness,
  "document-verification": documentVerification,
  "official-url-validator": officialUrlValidator,
  "public-toilets": publicToilets,
  "duplicate-grievances": duplicateGrievances,
  "toilet-inspections": toiletInspections,
  "form-ocr-review": formOcrReview,
  "rental-checklist-corrections": rentalChecklist,
  "send-email": sendEmail,
  "senior-proxy-assistance": seniorProxyAssistance,
  "share-by-email": shareByEmail,
  "temporal-policy": temporalPolicy,
  "tree-plantation-survival": treePlantationSurvival,
  "tree-health-reports": treeHealthReports,
  "utility-outage-assistance": utilityOutageAssistance,
  "udid-journey-navigator": udidJourneyNavigator,
  "portal-change-monitor": portalChangeMonitor,
  "notice-order-explainer": noticeOrderExplainer,
  "tender-corrections": tenderCorrections,
  "verifiable-presentations": verifiablePresentations,
  "voter-roll-assistant": voterRollAssistant,
  "verifiable-evidence-bundles": verifiableEvidenceBundles,
  "ward-analytics": wardAnalytics,
  "transit-concessions": transitConcessions,
  "transport-lost-and-found": transportLostAndFound,
  "bus-stop-accessibility-audit": busStopAccessibilityAudit,
  "building-accessibility-audits": buildingAccessibilityAudits,
  "ward-budget-proposals": wardBudgetProposals,
  "water-quality-register": waterQualityRegister,
  "waterbody-restoration": waterbodyRestoration,
  "roadwork-notices": roadworkNotices,
  "water-point-locator": waterPointLocator,
  "ward-issue-heatmap": wardIssueHeatmap,
  "water-tanker-reports": waterTankerReports,
  "workflow-completion-analytics": workflowCompletionAnalytics,
  "waste-collection-reliability": wasteCollectionReliability,
  "water-meter-dispute": waterMeterDispute,

  "zk-attribute-proof-verify": zkAttributeProofVerify,

  "school-zone-audits": schoolZoneAudits,
  "civic-draft-sync": civicDraftSync,
  "school-defect-register": schoolDefectRegister,
  "road-sign-inspections": roadSignInspections,
  "public-asset-damage": publicAssetDamage,
  "illegal-dumping-hotspots": illegalDumpingHotspots,
  "streetlight-outage-reports": streetlightOutageReports,
  "signal-outage-reports": signalOutageReports,
  "eligibility-policies": eligibilityPolicies,
  "public-projects": publicProjects,
  "tenant-administration": tenantAdministration,
  "ghg-inventory": ghgInventory,
  "micro-volunteer": microVolunteer,
  "micro-volunteer-board": microVolunteer,
  "relief-operations": reliefOperations,
  "disaster-relief-board": disasterReliefBoard,
  "jurisdiction-handoff": jurisdictionHandoff,
  "agent-sandbox": agentSandbox,
  "policy-simulation": policySimulation,
  "civic-chaos-engineering": civicChaosEngineering,
  "complaint-quality-coach": complaintQualityCoach,
  "grievance-completeness-coach": grievanceCompletenessCoach,
  "civic-issue-category-guide": civicIssueCategoryGuide,
  "civic-evidence-locker": civicEvidenceLocker,
  "service-change-sandbox": serviceChangeSandbox,
  "journey-benchmark": journeyBenchmark,
  "civic-knowledge-graph": civicKnowledgeGraph,
  "knowledge-graph": civicKnowledgeGraph,
  "multi-region-health": multiRegionStatus,
  "multi-region-status": multiRegionStatus,
  "multi-region-metrics": multiRegionStatus,
  "case-collaboration": caseCollaboration,
  "duplicate-case-detector": duplicateCaseDetector,
  "jurisdiction-search": jurisdictionSearch,
  "preparation-packet": preparationPacket,
  "fee-receipt-directory": feeReceiptDirectory,
  "grievance-sla-planner": grievanceSlaPlanner,
  "rti-case-manager": rtiCaseManager,
  "tender-watchlist": tenderWatchlist,
  "ward-works-explorer": wardWorksExplorer,
  "structured-feedback": structuredFeedback,
  "offline-directory-cache": offlineDirectoryCache,
  "submission-receipts": submissionReceipts,
  "application-status-audit": applicationStatusAudit,
  "bulk-edit-preview": bulkEditPreview,
  "scheduled-publication": scheduledPublication,
  "catalog-duplicate-review": catalogDuplicateReview,
  "service-archive-restore": serviceArchiveRestore,
  "catalog-change-reason": catalogChangeReason,
  "role-scoped-catalog-permissions": roleScopedCatalogPermissions,
  "stale-service-review-queue": staleServiceReviewQueue,
  "redacted-sharing-room": redactedSharingRoom,
  "synthetic-datasets": syntheticDatasets,
  "cache": cacheManagement,
  "cache/status": cacheManagement,
  "cache/metrics": cacheManagement,
  "cache/invalidate": cacheManagement,
  "cache/flush": cacheManagement,
  "cache/health": cacheManagement,
  "cache-management": cacheManagement,
};

// Adapt Fetch-style graph handlers to Vercel's Node request/response API.
async function invokeGraphHandler(req, res, graphHandler) {
  const forwardedHost = req.headers?.["x-forwarded-host"] || req.headers?.host || "localhost";
  const forwardedProto = req.headers?.["x-forwarded-proto"] || "https";
  const requestUrl = new URL(req.url || "/", `${forwardedProto}://${forwardedHost}`);
  const method = (req.method || "GET").toUpperCase();
  const headers = new Headers();

  for (const [name, value] of Object.entries(req.headers || {})) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else if (value !== undefined) headers.set(name, String(value));
  }

  const init = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    init.body = typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {});
  }

  const graphResponse = await graphHandler(new Request(requestUrl, init));
  graphResponse.headers.forEach((value, name) => res.setHeader(name, value));
  const body = await graphResponse.text();
  return res.status(graphResponse.status).send(body);
}

// Terminology graph routes. Keep /review as a backwards-compatible alias.
const graphRoutes = {
  "graph": graphGET,
  "graph/review": reviewQueueGET,
  "graph/review/queue": reviewQueueGET,
};

const graphPostRoutes = {
  "graph": graphPOST,
  "graph/review": reviewPOST,
  "graph/review/approve": approvePOST,
  "graph/review/reject": rejectPOST,

};

function getRoute(req) {
  const routeParam = req.query?.path;
  const route = Array.isArray(routeParam)
    ? routeParam.join("/")
    : typeof routeParam === "string"
      ? routeParam
      : (req.url || "").split("?")[0].replace(/^\/api\/?/, "");

  return decodeURIComponent(route).replace(/^\/+|\/+$/g, "");
}

function normalizeLegacyResult(result, res) {
  // Normalize legacy handlers that return { status, headers, body } rather
  // than writing directly to the Vercel response object.
  if (
    result &&
    typeof result.status === "number" &&
    Object.prototype.hasOwnProperty.call(result, "body") &&
    !res.writableEnded
  ) {
    for (const [name, value] of Object.entries(result.headers || {})) {
      res.setHeader(name, value);
    }
    return res.status(result.status).json(result.body);
  }
  return result;
}

// Cache system singleton for the dispatcher
let cacheSystemPromise = null;
let cacheMiddleware = null;

/**
 * Initialize the cache system and middleware.
 */
async function initializeCacheSystem() {
  if (cacheSystemPromise) return cacheSystemPromise;

  cacheSystemPromise = (async () => {
    // Create feature flag engine for cache rollout
    const ffEngine = createCacheFeatureFlagEngine({
      initialFlags: {
        'civic.cache.distributed': { defaultEnabled: true, rolloutPercentage: 100, killSwitch: false, exposure: 'server' },
        'civic.cache.invalidation': { defaultEnabled: true, rolloutPercentage: 100, killSwitch: false, exposure: 'server' },
      },
    });

    const cacheSystem = await getCacheSystem({
      featureFlagEngine: ffEngine,
      featureFlagContext: {}, // Will be populated per-request
      onMetric: (metric) => {
        // In production, send to metrics system
        if (process.env.NODE_ENV !== 'test') {
          console.debug('[Cache Metric]', JSON.stringify(metric));
        }
      },
      onError: (err) => console.error('[Cache System]', err),
    });

    cacheMiddleware = createCacheMiddleware(cacheSystem);
    return cacheSystem;
  })();

  return cacheSystemPromise;
}

export function createApiDispatcher({
  meshLayer = createMeshReadinessLayer(),
  idempotencyLayer = createIdempotencyLayer(resolveIdempotencyConfig()),
  extraHandlers = {},
  gatewayMiddleware = createDefaultGatewayMiddleware(),
  backpressureMiddleware = createDefaultBackpressureMiddleware(),
} = {}) {
  const openApiHandler = async (req, res) => {
    const rawRoute = getRoute(req) || "";
    const routeParts = rawRoute.replace(/^(v\d+)\//, "").split("/");
    const pathVersion = routeParts.length > 1 && routeParts[0] === "openapi" ? routeParts[1] : null;
    const requestedVersion = req.query?.version || pathVersion || req.apiVersion || DEFAULT_VERSION;

    if (!SUPPORTED_VERSIONS.includes(requestedVersion)) {
      return res.status(400).json({
        error: "unsupported_version",
        code: "UNSUPPORTED_VERSION",
        message: `Version ${requestedVersion} is not supported. Supported versions: ${SUPPORTED_VERSIONS.join(", ")}`,
        supportedVersions: SUPPORTED_VERSIONS,
      });
    }

    const registry = getContractRegistry();
    const contract = await registry.getContract(requestedVersion);

    if (req.headers?.["if-none-match"] && contract.etag && req.headers["if-none-match"] === contract.etag) {
      return res.status(304).end();
    }

    res.setHeader("Content-Type", "application/json");
    if (contract.etag) {
      res.setHeader("ETag", contract.etag);
    }
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    return res.status(200).json(contract.spec);
  };

  const handlers = {
    ...baseHandlers,
    "mesh-readiness": createMeshReadinessHandler({ meshLayer }),
    "gateway-health": async (req, res) => res.json(getGatewayHealth()),
    "gateway-metrics": async (req, res) => res.json(getGatewayMetrics()),
    "openapi": openApiHandler,
    "openapi/v1": openApiHandler,
    "openapi/v2": openApiHandler,
    ...extraHandlers,
  };

  return async function handler(req, res) {
    const rawRoute = getRoute(req);
    const versionPrefixMatch = rawRoute.match(/^(v\d+)\/(.*)$/);
    const targetRoute = versionPrefixMatch ? versionPrefixMatch[2] : rawRoute;

    if (gatewayMiddleware) {
      await new Promise((resolve, reject) => {
        let settled = false;
        const done = (err) => {
          if (settled) return;
          settled = true;
          if (err) reject(err);
          else resolve();
        };

        Promise.resolve(gatewayMiddleware(req, res, done))
          .then(() => {
            if (!settled) {
              settled = true;
              resolve();
            }
          })
          .catch((err) => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          });
      }).catch(() => {
        return;
      });

      if (res.writableEnded) return;
    }

    // Backpressure middleware (after gateway, before route handler)
    if (backpressureMiddleware) {
      await new Promise((resolve, reject) => {
        let settled = false;
        const done = (err) => {
          if (settled) return;
          settled = true;
          if (err) reject(err);
          else resolve();
        };

        Promise.resolve(backpressureMiddleware(req, res, done))
          .then(() => {
            if (!settled) {
              settled = true;
              resolve();
            }
          })
          .catch((err) => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          });
      }).catch(() => {
        return;
      });

      if (res.writableEnded) return;
    }

    const delegatedApiRoutes = [
      "abuse-control-plane",
      "agent-tool-registry",
      "application-events",
      "civic-agent-cost-carbon",
      "civic-agent-eval",
      "ai-hallucination-reports",
      "agent-memory-scope",
      "agent-approval-inbox",
      "grievance-department-routing",
      "complaint-triage",
      "grievance-completeness-coach",
      "civic-issue-category-guide",
      "accessibility-barrier-sla",
      "accessibility-accommodation",
      "waterbody-restoration",
      "roadwork-notices",
      "water-point-locator",
      "tree-plantation-survival",
      "tree-health-reports",
      "park-maintenance-schedule",
      "counter-appointments",
      "office-service-hours",
      "library-resource-directory",
      "anganwadi-calendar",
      "school-defect-register",
      "duplicate-grievances",
      "road-sign-inspections",
      "public-asset-damage",
      "flood-depth-reports",
      "toilet-inspections",
      "illegal-dumping-hotspots",
      "signal-outage-reports",
      "eligibility-policies",
      "workflow-completion-analytics",
      "contact-verification-campaign",
      "public-contact-directory",
      "public-notice-archive",
      "utility-outage-assistance",
      "office-queue-observatory",
      "transport-lost-and-found",
      "bus-stop-accessibility-audit",
      "building-accessibility-audits",
      "waste-collection-reliability",
      "water-meter-dispute",
      "property-tax-objection",
      "voter-roll-assistant",
      "birth-death-correction",
      "pension-life-certificate",
      "certificate-readiness",
      "document-verification",
      "udid-journey-navigator",
      "scholarship-delay-tracker",
      "civic-agent-policy",
      "civic-contract-test-marketplace",
      "civic-recommendation-experimentation",
      "recommendation-fairness-audit",
      "civic-source-freshness-prediction",
      "counter-journey",
      "handwritten-intake",
      "import-batches",
      "neighbourhood-resource-exchange",
      "road-hazards",
      "streetlight-outage-reports",
      "form-ocr-review",
    ];
    const delegatedRoute = delegatedApiRoutes.find(
      (route) => targetRoute === route || targetRoute.startsWith(`${route}/`)
    );

    const routeHandler =
      (graphRoutes[rawRoute] || graphRoutes[targetRoute]) && req.method === "GET"
        ? (r, s) => invokeGraphHandler(r, s, graphRoutes[rawRoute] || graphRoutes[targetRoute])
        : (graphPostRoutes[rawRoute] || graphPostRoutes[targetRoute]) && req.method === "POST"
          ? (r, s) => invokeGraphHandler(r, s, graphPostRoutes[rawRoute] || graphPostRoutes[targetRoute])
          : handlers[rawRoute] || handlers[targetRoute] || (delegatedRoute ? handlers[delegatedRoute] : undefined);

    if (!routeHandler) {
      return res.status(404).json({ error: "API route not found" });
    }

    try {
      // Initialize cache system on first request
      await initializeCacheSystem();

      // Apply cache middleware to attach cache helpers to request
      await new Promise((resolve, reject) => {
        cacheMiddleware(req, res, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });

      const effectiveRoute = targetRoute || rawRoute;
      let delegatedRequest = req;
      if (delegatedRoute) {
        const forwardedHost = req.headers?.["x-forwarded-host"] || req.headers?.host || "localhost";
        const forwardedProto = req.headers?.["x-forwarded-proto"] || "https";
        const normalizedUrl = new URL(req.url || "/", `${forwardedProto}://${forwardedHost}`);
        normalizedUrl.pathname = `/api/${targetRoute}`;
        normalizedUrl.searchParams.delete("path");
        delegatedRequest = Object.create(req);
        delegatedRequest.url = `${normalizedUrl.pathname}${normalizedUrl.search}`;
        delegatedRequest.query = { ...(req.query || {}) };
        delete delegatedRequest.query.path;
      }
      const wrappedHandler = (r, s) => {
        const request = delegatedRoute ? delegatedRequest : r;
        return idempotencyLayer.execute(
          request,
          s,
          effectiveRoute,
          () => routeHandler(request, s)
        );
      };
      const result = await meshLayer.executeRoute(req, res, effectiveRoute, wrappedHandler);
      return normalizeLegacyResult(result, res);
    } catch (error) {
      console.error(`API dispatcher error for "${targetRoute}":`, error);
      if (!res.writableEnded) {
        return res.status(500).json({ error: "Internal Server Error" });
      }
      return undefined;
    }
  };
}

// Wrap the dispatcher with Error Contract and CSRF/Origin/CORS enforcement.
// allowMissingOrigin: true keeps direct server-to-server calls working on
// legacy top-level functions; forged Origins and cookie CSRF are always enforced.
export default withApiErrorContract(withRequestSecurity(createApiDispatcher(), { allowMissingOrigin: true }));
