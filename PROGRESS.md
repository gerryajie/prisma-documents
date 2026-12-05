# PROGRESS: Prisma Documents (app #6)

**Last checkpoint:** 2026-12-05 (D0–D2 done, on GitHub `gerryajie/prisma-documents`, main)

## Current objective
Build the Prisma Documents MVP to Gate 2 per PRS-PRD-DMS-001 (v0.6, Product Owner answers 2026-12-05) and ADR-0002, trilingual (D-035): folders with access control, numbered documents with versions and a single-reviewer approval, full-text search, expiry, trash, audit, and AI per document through the Prisma AI Gateway (never for confidential documents). Files in a private Vercel Blob store (DMS-Q-002). No integrations in the MVP (DMS-Q-004).

## Completed
- D0 Scaffold from the HR template: DMS schema (migration 0000), renames, slate badge, departments, categories with defaults, upload settings, DMS audit labels and notification kinds (36 tests, E2E 14/14)
- D1 Users and departments: department on add, move between departments, column and filter, audit; managers must have a department; add-user role select fix (37 tests, E2E 15/15)
- D2 Folders and access policy: folder tree, owning department, move/rename/delete rules, grants per department or user with inheritance and role cap, one access-policy module with SQL/function parity tests (46 tests, E2E 16/16)

## Next exact task
D3 Storage, upload, preview and download (D3.1 storage adapter: local filesystem for dev/test, Vercel Blob private store for production).
