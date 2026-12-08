# Multilingual Content Review Workflow for Civic Guidance

## Overview
Issue #1674 establishes a synchronized translation review and publication control pipeline for civic instructions in regional languages (Hindi, Tamil, Bengali, Telugu, Marathi).

## Core Mechanisms
- **Source-Revision Anchoring**: Every translation is explicitly linked to the specific revision ID and text hash of the canonical English guidance.
- **Dynamic Staleness Invalidation**: Whenever the English policy or procedural instruction is modified, linked regional translations are automatically marked `isOutdated: true` for re-review.
- **Side-by-Side Review Workspace**: Translators and language auditors can review source modifications alongside translated texts.
- **Strict Publication Gates**: Translation status progresses systematically: `DRAFT` -> `IN_REVIEW` -> `APPROVED` -> `PUBLISHED`. Direct unapproved publication by translators is blocked.
