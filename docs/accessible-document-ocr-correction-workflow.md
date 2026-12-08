# Accessible Document OCR Correction Workflow (#1885)

## Overview
Flags low-confidence OCR fields (< 85%) with screen-reader friendly prompts for accessible human correction.

## Verification
Run `npx vitest run src/services/accessibleOcrCorrectionWorkflowService.test.js`.
