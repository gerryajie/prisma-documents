# PROGRESS: Prisma Documents (app #6)

**Last checkpoint:** 2026-12-06 (D0–D11 done, on GitHub `gerryajie/prisma-documents`, main)

## Current objective
Build the Prisma Documents MVP to Gate 2 per PRS-PRD-DMS-001 (v0.6, Product Owner answers 2026-12-05) and ADR-0002, trilingual (D-035): folders with access control, numbered documents with versions and a single-reviewer approval, full-text search, expiry, trash, audit, and AI per document through the Prisma AI Gateway (never for confidential documents). Files in a private Vercel Blob store (DMS-Q-002). No integrations in the MVP (DMS-Q-004).

## Completed
- D0 Scaffold from the HR template: DMS schema (migration 0000), renames, slate badge, departments, categories with defaults, upload settings, DMS audit labels and notification kinds (36 tests, E2E 14/14)
- D1 Users and departments: department on add, move between departments, column and filter, audit; managers must have a department; add-user role select fix (37 tests, E2E 15/15)
- D2 Folders and access policy: folder tree, owning department, move/rename/delete rules, grants per department or user with inheritance and role cap, one access-policy module with SQL/function parity tests (46 tests, E2E 16/16)
- D3 Storage, upload, preview and download: local and private-Blob storage with presigned direct uploads, content-sniffed types, size and quota, sha256, text extraction, numbered draft documents with tags, PDF/image/text preview and audited short-lived downloads; readers never see drafts (55 tests, E2E 17/17)
- D4 Versions: new version with a required change note, restore an older version as a new draft, discard a draft, metadata edit with per-version metadata records, compare two versions (metadata and text diff), all audited (62 tests, E2E 18/18)
- D5 Review workflow: submit to one eligible reviewer, approve (supersedes the previous version) or reject with a reason, withdraw, reassign (owner/admin), "Tinjauan saya" with nav badge, notifications to reviewer, uploader, owner and followers under the access policy, follow a document (66 tests, E2E 20/20)
- D6 Search: full-text search in Indonesian and English over the text in force plus number, title, tags and description, highlighted snippets, "Semua dokumen" list with filters (category, folder with subfolders, status, confidentiality, owner, date range), sorts and paging, header search for documents and folders, all under the access policy (70 tests, E2E 21/21)
- D7 Lifecycle and dashboard: Kedaluwarsa and Diarsipkan statuses, expiry reminders 60/30/7 days to the document owner, archive/unarchive (frozen while archived), trash with 30-day restore, permanent delete by owner/admin, automatic purge and orphan-upload cleanup, dashboard with category × status counts, expiring soon, my reviews, recent documents and storage (75 tests, E2E 22/22)
- D8 Audit: audit log filters by activity, user and date, per document or organisation-wide; activity card on the document page; direct appointment of readers on a document (also Rahasia), audited; appointees only read (policy fix) (78 tests, E2E 23/23)
- D9 AI via the Prisma AI Gateway: summary and questions about the version shown with quoted source sections, change summary on the compare page, metadata suggestion in the upload form, "Tanya AI" over the metadata the caller may see; Rahasia never sent; every use audited without storing questions or answers (85 tests, E2E 24/24 with the mock Gateway)
- D10 Demo data: PT Nusantara Niaga Distribusi with 9 users, 18 folders and 67 documents (81 versions, real generated PDF/DOCX files) in every status, Terbatas and Rahasia, appointment, followers, expiring documents, notifications and audit; seed stores the files and replaces the previous demo with its files (89 tests, E2E 24/24)
- D11 Verification: typecheck, lint, 89 tests, build, E2E 24/24 with the mock Gateway; `scripts/sweep.mjs` rewritten for DMS: 33 pages x 3 widths x 2 themes for owner, manager and staff (layout, accessible names, labels, ids, console), EN/ZH interface text, 447 access probes as a manager and two staff (HTML and RSC payload of lists, search, folders, dashboard, reviews, notifications, trash, audit and the pages and files of Rahasia, Terbatas and other people's draft documents) with positive controls, anonymous redirects and security headers: clean. Fixed: dashboard overflow on phones (grid without an explicit column); document and folder titles marked as record data

## Next exact task
Waiting for the Product Owner: D12 deploy needs explicit approval (Vercel project `prisma-documents`, Neon database, private Blob store, production env as Sensitive incl. `BLOB_READ_WRITE_TOKEN` available at build for the one-shot demo seed, Gateway `document-management` tenant_mode SQL and the `svc-documents` key). Finalisation F.1/F.2 after that. Verification: `DEMO_PASSWORD=... node scripts/sweep.mjs <outDir>` against a seeded production build (with the mock Gateway for the AI panels).

## Open items
- Not verifiable before D12: whether private Blob links open PDFs inline for the preview (local driver does). If not, previews must be streamed through the app instead (small change in `/api/files`).
- No scheduler: expiry reminders appear when the owner opens the app, and the trash is emptied when an owner/admin opens it (DMS-D-017). A daily Vercel cron would need a `CRON_SECRET` (D12 decision).
- Finalisation (Product Owner, 2026-12-05): F.1 add-user role-select fix in the five live apps; F.2 confirm the Terbatas rule (DMS-D-011).
