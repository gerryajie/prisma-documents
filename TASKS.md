# TASKS: Prisma Documents (app #6, D-045)

Legend: `[ ]` pending · `[x]` completed · `[!]` blocked
Spec: `../prisma-platform/docs/04-product-prds/document-management/PRD.md` (PRS-PRD-DMS-001 v0.6; DMS-Q-001..004 answered 2026-12-05). Template: ADR-0002, copied from `prisma-hr` (DMS-D-001).

## D0: Scaffold from the HR template
- [x] D0.1 2026-12-05: tracked HR files copied (no secrets); HR domain, pages, tests and migrations removed (DMS-D-001).
- [x] D0.2 Renamed: package, branding "Prisma Documents" with the slate badge (DMS-D-004, icons via `make-app-icons.py documents`), cookies `dms_session`/`dms_locale`, Gateway app id `document-management`, roles "Admin"/"Manajer"/"Staf", local DBs `prisma_documents(_test)`, port 3111, provisioning script for `svc-documents` writing to `documents-production.env` (DMS-D-003).
- [x] D0.3 Schema (`src/db/schema.ts`, migration 0000): tenant settings (max file size, storage quota), departments, users with department, folders (tree, depth ≤ 5, department owner), folder grants (department or user; Lihat/Kontribusi/Kelola), categories (code), document counters, documents (number, metadata, confidentiality, effective/expiry dates, current version, archive, trash), document versions (status flow, sha256, storage key under the tenant prefix, one open version, no self-decision), extracted texts with a generated Indonesian + English `tsvector`, document grants, tags, followers, notifications, audit (DMS-D-005, DMS-D-006).
- [x] D0.4 Organisation master data reused from the template and adapted: departments (blocked delete when used), categories with the eight PRD defaults created at registration (DMS-FR-006), settings for max file size and quota (DMS-FR-026); admin-only pages; audit labels and descriptions for DMS actions; notification kinds; DMS copy on the sign-in side panel; placeholder dashboard; 92 strings translated (EN, 中文).
- [x] D0.5 Gates: typecheck, lint, 36 tests (incl. new tenant-integrity suite with case-insensitive names and FTS stems), build, E2E 14/14 (auth, i18n, users, staff restrictions, departments, categories, settings, audit, mobile, dark).
- [x] D0.6 2026-12-05: GitHub repo `gerryajie/prisma-documents` created by the Product Owner; `main` pushed (D0–D1).

## D1: Users and departments
- [x] D1.1 2026-12-05: department on users: chosen when adding a user, "Pindah departemen" in the row menu, department column and filter (incl. "Tanpa departemen") on the users page, audited (`user.department_change` from → to; department in `user.create`). Other tenants' departments are rejected (DMS-FR-003, DMS-D-008).
- [x] D1.2 A manager must have a department (form validation, role change and department removal blocked otherwise). Fixed: after a failed add-user submit the role select fell back to its first option (Admin for the owner) while the hint showed the previous role, so a resubmit could create an admin by mistake (DMS-D-009).
- [x] D1.3 Gates: 37 tests, build, E2E 15/15 (manager without department rejected, department column, filter, audit).

## D2: Folders and access policy
- [x] D2.1 2026-12-05: folder tree (`/folders`, `/folders/[id]`): create (root by owner/admin, subfolders with Kelola), rename, owning department (owner/admin), move with the subtree (no cycles, depth ≤ 5, root by owner/admin), delete only when empty incl. trashed documents (root by owner/admin); breadcrumb, tree with hidden parents shown as roots (DMS-FR-005)
- [x] D2.2 Folder grants per department or user (Lihat, Kontribusi, Kelola), inherited down the tree, role cap (Staf ≤ Kontribusi); owning department members Kontribusi, its manager Kelola; access panel with direct and inherited grants, level change and revoke; audited with from → to (DMS-FR-012, DMS-D-010)
- [x] D2.3 One policy module `src/modules/access` (pure `folderLevels`/`documentLevel` + `accessRepo().scope()` + `visibleDocumentsSql`); Internal/Terbatas/Rahasia rules with document owner and appointees (DMS-D-011); unit tests plus a DB test that the SQL filter equals `documentLevel` for every role, confidentiality and appointment (DMS-NFR-003)
- [x] D2.4 Gates: 46 tests, build, E2E 16/16 (folders, owning department, grant to a manager who sees Gudang with Kelola and Keuangan with Lihat only)

## D3: Storage, upload, preview and download
- [x] D3.1 Storage adapter: local filesystem (dev/test) and Vercel Blob private store (production), keys `<tenant>/<uploader>/<uuid>/<file>` (DMS-NFR-001/002, DMS-D-012)
- [x] D3.2 Upload with drag-and-drop and progress, content-sniffed file types, size limit and quota, sha256, document number (DMS-FR-007/008)
- [x] D3.3 Text extraction (PDF, DOCX, XLSX, PPTX, TXT, CSV) into `document_texts`
- [x] D3.4 Preview (PDF, images, text) and short-lived downloads after the access check, both audited (DMS-FR-013)

## D4: Versions
- [x] D4.1 New version with a required change note; version history; restore an older version as a new draft; discard a draft; edit metadata (DMS-FR-007/009, DMS-D-014)
- [x] D4.2 Compare two versions: metadata changes and text diff (DMS-FR-010)

## D5: Review workflow
- [x] D5.1 Draf → Ditinjau → Berlaku / Ditolak with one reviewer, reason on reject, supersede the previous effective version; withdraw and reassign; E2E reviews in the browser (DMS-FR-011, DMS-D-015)
- [x] D5.2 "Tinjauan saya" queue with nav badge (DMS-FR-018); notifications and bell (DMS-FR-019); follow a document (DMS-FR-020)

## D6: Search
- [x] D6.1 Full-text search over title, number, tags, metadata and content with filters, under the access policy (DMS-FR-014)
- [x] D6.2 Header search for documents and folders (DMS-FR-022, DMS-D-007)

## D7: Lifecycle and dashboard
- [x] D7.1 Expiry: "Kedaluwarsa" status, reminders 60/30/7 days (DMS-FR-015)
- [x] D7.2 Trash with 30-day restore and permanent delete; archive and unarchive (DMS-FR-016)
- [x] D7.3 Dashboard: counts per category and status, waiting for my review, expiring soon, recent documents (DMS-FR-017)

## D8: Audit
- [x] D8.1 Audit log per document and organisation-wide for every upload, version, metadata, access, decision, preview, download and deletion (DMS-FR-024)

## D9: AI via the Prisma AI Gateway
- [x] D9.1 Summary and questions about one document with quoted sources; never for Rahasia documents (DMS-AI-001/002, DMS-Q-001)
- [x] D9.2 Metadata suggestions on upload, change summary between versions, questions over accessible metadata (DMS-AI-003..005)

## D10: Demo data
- [x] D10.1 Seed about 60 documents (generated PDF and DOCX files) for the shared demo organisation, versions in every status, grants, expiring documents, audit and notifications (DMS-FR-023)

## D11: Verification
- [x] D11.1 Gates, E2E, `scripts/sweep.mjs` adapted to DMS (pages × widths × themes, EN/ZH text, access probes as non-admin users over HTML, RSC payload, preview and download links)

## Final: finalisation (Product Owner, 2026-12-05: "dikerjakan di finalisasi akhir")
- [x] F.1 Fix the add-user role-select reset (DMS-D-009) in CRM, Inventory, Procurement, Projects and HR (commit, push, deploy per app): CRM 4dc9161, Inventory d1df486, Procurement 1a4c8bd, Projects 4d37a3a, HR 7333ec0
- [x] F.2 Product Owner confirms the Terbatas rule (DMS-D-011: Terbatas = at least Kontribusi on the folder) or gives another one: confirmed unchanged 2026-12-06

## D12: Deploy (approved by the Product Owner 2026-12-06)
- [x] D12.1 Vercel project `prisma-documents`, Neon database, private Blob store, production env (Sensitive), one-shot demo seed
- [x] D12.1b Gateway `document-management` tenant_mode = required and the `svc-documents` key (SQL and provisioning script run by the Product Owner), then `AI_GATEWAY_API_KEY` in production and an AI smoke (7/7, 2026-12-06)
- [x] D12.2 Production smoke: login, private Blob preview (PDF inline) and download (attachment), full-text search, reviews, direct upload, draft, read back, trash and permanent delete (11/11)
