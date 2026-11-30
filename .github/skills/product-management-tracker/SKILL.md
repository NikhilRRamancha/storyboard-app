---
name: product-management-tracker
description: Track Storyboard Studio roadmap progress when implementing product features, completing TODO items, or reviewing implementation status.
---

# Product management tracker

Use this workflow when implementing or reviewing product features in Storyboard Studio.

1. Read `TODO.md` and identify only the roadmap items affected by the current work. Treat its checkboxes as the source of roadmap status, not as proof that a feature works.
2. Compare each relevant item's full wording with the actual implementation and verify the behavior using appropriate existing tests, checks, or a safe manual inspection. Do not mark an item complete based only on a plan, API, UI placeholder, or partial implementation.
3. After implementation and verification, change `- [ ]` to `- [x]` only when the entire item is complete. If an item is partly complete, leave it unchecked; when useful, split it into a checked implemented item and unchecked remaining items without losing any original requirements. If verification is blocked or fails, leave the affected item unchecked and report the limitation.
4. Preserve unrelated roadmap items, existing user edits, and the original intent and scope. Do not add speculative features or mark unrelated items complete. If no item matches the work, leave the roadmap unchanged unless the user asks to add one.
5. In the final summary, mention any roadmap updates and remaining relevant work. When an item is already checked but the current work establishes that it is incomplete, correct its status and explain why.
