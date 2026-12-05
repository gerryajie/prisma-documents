# PROGRESS: Prisma Documents (app #6)

**Last checkpoint:** 2026-12-05 (D0–D1 done locally, not yet on GitHub)

## Current objective
Build the Prisma Documents MVP to Gate 2 per PRS-PRD-DMS-001 (v0.6, Product Owner answers 2026-12-05) and ADR-0002, trilingual (D-035): folders with access control, numbered documents with versions and a single-reviewer approval, full-text search, expiry, trash, audit, and AI per document through the Prisma AI Gateway (never for confidential documents). Files in a private Vercel Blob store (DMS-Q-002). No integrations in the MVP (DMS-Q-004).

## Completed
- D0 Scaffold from the HR template: DMS schema (migration 0000), renames, slate badge, departments, categories with defaults, upload settings, DMS audit labels and notification kinds (36 tests, E2E 14/14)
- D1 Users and departments: department on add, move between departments, column and filter, audit; managers must have a department; add-user role select fix (37 tests, E2E 15/15)

## Next exact task
D2 Folders and access policy (D2.1 folder tree). Blocked in parallel: D0.6, the GitHub repo `gerryajie/prisma-documents` does not exist yet (checked 2026-12-05); the remote `origin` is set, push `main` as soon as the Product Owner has created it.
