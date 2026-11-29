# Keyboard-Only Navigation Tests for Core Flows

## Overview
Issue #1560 establishes automated accessibility testing harnesses verifying keyboard-only navigability across critical citizen user journeys (dialog modals, navigation headers, search dropdowns, application wizards).

## Verification Standards
- **Natural Focus Flow**: Flags problematic `tabindex > 0` elements that disrupt standard top-to-bottom reading orders.
- **Modal Focus Traps**: Asserts that dialog overlays retain focus within the active modal boundary and restore focus back to the initiating trigger upon closure.
- **Key Navigation**: Validates Arrow key navigation, Space/Enter activation, and Escape dismissals in conformance with WAI-ARIA authoring practices.
