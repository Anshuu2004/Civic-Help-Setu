# Open-Data License and Provenance Registry (#1711)

## Problem & Context
Civic tech platforms integrate diverse datasets (ward boundaries, census figures, bus stops, school locations, air quality metrics). Without explicit provenance tracking and compliance with official licensing (such as Government Open Data License - India / GODL-India and Creative Commons), repositories risk copyright infringement, misattribution, or publishing unverified derivative records.

## Solution Architecture
1. **License Taxonomy**: Formalizes recognized licenses including `GODL-India` (Gazette notification standard for National Data Sharing and Accessibility Policy - NDSAP), `CC-BY-4.0`, and `CC0`.
2. **Lineage & Provenance Metadata**: Captures publisher agency, source portal URLs, ingestion timestamps, and update cadences.
3. **Automated Attribution Formatter**: Emits legal attribution strings for machine-readable civic exports.

## Verification
Automated test suite is located in `src/services/openDataLicenseProvenanceRegistryService.test.js`, testing dataset registration, license mapping, and attribution string synthesis.
