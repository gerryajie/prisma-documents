# Prisma Documents

Prisma Documents by PT Prisma Centra Nusantara is the sixth and last application of the Prisma ecosystem (D-045). It is a document management system: folders with department and user access, automatic document numbers per category, version history with a single-reviewer approval flow (Draf → Ditinjau → Berlaku / Ditolak), full-text search in Indonesian and English, expiry reminders, trash and archive, and a complete audit trail of uploads, previews and downloads. AI (summaries and questions about one document) runs through the Prisma AI Gateway.

- Product spec: `../prisma-platform/docs/04-product-prds/document-management/PRD.md` (PRS-PRD-DMS-001)
- Architecture: `../prisma-platform/docs/02-architecture/ADR/ADR-0002-application-template.md` (template: `prisma-hr`, DMS-D-001)
- Work status: [PROGRESS.md](PROGRESS.md) · [TASKS.md](TASKS.md) · [DECISIONS.md](DECISIONS.md)
- Languages: Bahasa Indonesia, English, 简体中文 (D-035). Mark UI text with `t('…')`/`msg('…')`; `tests/i18n.test.ts` fails on untranslated strings. `python3 scripts/i18n-sync.py missing|apply <json>|prune` maintains `src/i18n/messages/{en,zh}.ts`.

## Stack
Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Drizzle ORM · PostgreSQL (Neon in production, full-text search with the `indonesian` and `english` configurations) · Vercel Blob private store for files (from D3) · Vitest · Puppeteer (E2E).

## Local development
Requires Node 22+, pnpm, a local PostgreSQL and (for E2E) Google Chrome.

```bash
pnpm install
cp .env.example .env.local        # fill in local values; .env.local is gitignored, never commit secrets
# create the databases prisma_documents and prisma_documents_test
pnpm db:migrate                   # DATABASE_URL (guarded against destructive statements)
DATABASE_URL=<TEST_DATABASE_URL> pnpm db:migrate   # the local *_test database
pnpm dev -p 3111                  # http://localhost:3111
```

Files: without `BLOB_READ_WRITE_TOKEN` uploads are stored in `.storage/` (gitignored; `LOCAL_STORAGE_DIR` to change it). Production uses the private Blob store; on Vercel the local driver refuses to run.

Local ports used across the Prisma apps: CRM and Inventory 3107, Procurement 3108, Projects 3109, HR 3110, Documents 3111, mock AI Gateway 3199.

## Quality gates
```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
PORT=3111 pnpm start & CHROME=/usr/bin/google-chrome pnpm e2e   # browser E2E against the production build
```
Demo data (DMS-D-020): `DEMO_PASSWORD=... pnpm db:seed` builds the fictional demo organisation (9 users, 67 documents with generated PDF/DOCX files) in the local database and storage, replacing the previous demo and its files.

The AI step of the E2E needs the mock Gateway (`node scripts/mock-ai-gateway.mjs 3199`) and the server started with `AI_GATEWAY_URL=http://localhost:3199 AI_GATEWAY_API_KEY=mock`; without it the step is skipped.
Integration tests run against the local `*_test` database only; the E2E creates throwaway organizations in the dev database.

## Security model (summary)
- Tenant context comes only from the server-side session; every repository query filters by `tenant_id`, and composite foreign keys `(tenant_id, id)` enforce isolation in the database. A file's storage key must start with its tenant id (database check, DMS-NFR-001).
- Sessions: random token in an httpOnly, SameSite=Lax cookie `dms_session` (Secure in production); only its SHA-256 hash is stored. Login is rate-limited per email.
- Roles (`owner`, `admin` = document admin, `manager` = department head and reviewer, `staff`) are checked server-side, not only by hiding navigation. From D2 one access-policy function (folder grants, document grants, confidentiality, role) decides every list, search, preview, download and AI call (DMS-NFR-003).
- Files live in a private Vercel Blob store. The browser uploads straight to a presigned link for one server-issued key; the server then checks the content type, size and quota before anything is saved (DMS-D-012). Files are served only through `/api/files/<version>`, which checks access, audits the preview or download and redirects to a 5-minute link. Confidential documents are never sent to the AI (DMS-Q-001).
- Security headers include a Content-Security-Policy, `X-Frame-Options: DENY` and `nosniff` (`/api/files` uses `SAMEORIGIN` so the preview can be framed by the app). No secret is exposed to client code.

## Deployment (Vercel + Neon + Blob)
Live at https://prisma-documents.vercel.app (Vercel project `prisma-documents`, Neon `prisma-documents-db` in sin1, private Blob store `prisma-documents-files` in sin1). Every push to `main` deploys to production. All production variables are Sensitive: the Neon and Blob integration variables, `DEMO_PASSWORD`, `DEMO_OWNER_EMAIL`, `DEMO_OWNER_NAME`, `AI_GATEWAY_URL`, `AI_GATEWAY_APP_ID=document-management`, `AI_GATEWAY_API_KEY` (from `scripts/provision-gateway-key.py`, run by the Product Owner) and `SEED_DEMO_ON_BUILD`. The demo is seeded only by the build whose commit starts with `SEED_DEMO_ON_BUILD`; other builds leave the data alone. Demo logins use the fictional `@nusantaraniaga.example` accounts. The build runs `pnpm vercel-build` (`db:migrate`, the one-shot demo seed, then `build`). Destructive migrations are refused unless explicitly allowed for one approved deployment (ADR-0002 §5).

## Registration of new organisations (PRS-ARC-002 A1)
`REGISTRATION_MODE` decides who may register an organisation; the login and register pages and the server action all check it.

| Value | Behaviour | For |
|---|---|---|
| `open` (default when empty) | Anyone | Demo servers |
| `first` | Only while no organisation exists, then closed | Single-tenant: the customer creates its owner account once |
| `code` | Only with `REGISTRATION_CODE` (Sensitive); closed while it is not set. Wrong codes are rate-limited like logins | Multi-tenant sold through sales |
| `closed` | Nobody | Organisations created by the implementation team |

Unknown values count as `closed`, so a typo never opens registration.

## Sign-in with Akun PCN (PRS-ARC-003)
`AUTH_MODE=sso` sends everyone to Akun PCN (OpenID Connect, code flow with PKCE, `openid-client`); `local` (default) keeps this app's own email/password sign-in for demo servers and development. With `sso`, registration and password changes happen at PCN, and `REGISTRATION_MODE` no longer applies. The users page cannot add people or reset passwords; roles, departments and deactivation stay here.

- Settings: `SSO_ISSUER_URL` (`https://<pcn-host>/sso`), `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET` (Sensitive, from PCN Admin → Aplikasi SSO, return address `<APP_URL>/auth/callback`, post-logout address `<APP_URL>/login`), optional `SSO_ALLOWED_TENANT` (single-tenant server) and `APP_URL`.
- First sign-in creates the organisation (linked by `tenants.pcn_tenant_id`, default categories, AI Gateway registration) and the person (`users.pcn_account_id`): the customer's owner at PCN becomes owner, everyone else staff. Name and email follow PCN on every sign-in; the role does not.
- Every 5 minutes a session asks PCN (`/sso/status`) whether the person may still use the app; "no" ends the session, an unreachable PCN is tolerated for 30 minutes after the last good answer.
- Logout also ends the PCN session (RP-initiated logout).

## Logo
The official PT Prisma Centra Nusantara logo with this app's slate badge (DMS-D-004): `src/app/favicon.ico`, `icon.png`, `apple-icon.png` (browser tab, home screen) and `public/brand/app-icon.png` (`src/components/brand/brand-mark.tsx`). Generated by `prisma-platform/tools/brand/make-app-icons.py documents <dir>`.
