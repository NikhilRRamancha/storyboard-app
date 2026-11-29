---
name: design-consistency
description: Implement and verify UI, CSS, layout, styling, and visual design changes while preserving the app's existing appearance and behavior.
---

# Design consistency

Use this workflow for frontend design and styling changes in Storyboard Studio.

1. Inspect the affected components and their existing styles before editing. Compare similar controls and screens. `src/App.css` contains the main app styles and `.app-shell` color variables; `src/index.css` contains global and authentication styles. Reuse existing patterns and variables where applicable rather than introducing a competing design system.
2. Trace the scope of any shared selector, variable, or component before changing it. Keep changes targeted and preserve existing interactions, content, and unsaved state unless the request explicitly changes them. Do not remove focus indicators or rely on color alone to convey state.
3. Check affected layouts at desktop and narrow widths, including the relevant existing breakpoints in the stylesheets. Consider overflow, clipping, text wrapping, hover, keyboard focus, disabled and loading states, and reduced motion where applicable.
4. Verify the changed UI and nearby shared controls in a browser when available. Exercise the relevant interactions and keyboard navigation; check for visible errors or regressions. Use existing data safely and do not create, modify, or delete user data just to perform a visual check without permission. If browser access or a required screen is unavailable, report what could not be checked.
5. Run checks appropriate to the change. For frontend changes, run `npm run build` and `npm run lint`; when client state or related behavior changes, also run `node --import tsx --test tests\client-state.test.ts` and any other relevant existing tests. Add focused tests for new or fixed behavior when practical. Report failures and distinguish pre-existing issues from regressions where evidence permits.

In the final summary, state what was checked and any remaining limitations. Passing checks reduce risk but do not guarantee that nothing can break.
