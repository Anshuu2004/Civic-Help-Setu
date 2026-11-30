# Validation Summary Linked to Invalid Fields

## Overview
Issue #1570 delivers an accessible, linked error summary component positioned at the head of civic forms upon failed validation attempts.

## Standards Compliance
- **Anchor Linking**: Every error message renders a clickable hash link (`#field-id`) taking keyboard, touch, and mouse users directly to the invalid input.
- **Natural DOM Ordering**: Errors are sorted to match the vertical top-down sequence of the form rather than arbitrary validation execution order.
- **Screen-Reader Live Region**: Emits an assertive summary count (`"There are N errors on this page"`) and moves initial focus directly to the summary heading.
