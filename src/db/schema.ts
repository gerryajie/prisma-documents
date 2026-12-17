import { sql } from 'drizzle-orm';
import {
  bigint, boolean, check, customType, date, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid, type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';

/*
 * HebatAI Documents schema (PRS-PRD-DMS-001 §10, ADR-0002 §2).
 * Tenant isolation at the database layer: every business table has tenant_id NOT NULL, and every reference
 * between tenant tables is a COMPOSITE foreign key (tenant_id, x_id) -> parent(tenant_id, id), so a row can
 * never point at another tenant's row even if application code has a bug.
 * File bytes never live here: a version stores the private storage key (prefixed with the tenant id, DMS-NFR-001/002),
 * its checksum and the extracted text for search and AI.
 */

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date());
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

export const userRole = pgEnum('user_role', ['owner', 'admin', 'manager', 'staff']);
/** DMS-FR-007. Confidential documents are only visible to owner, admin and the users named on the document. */
export const confidentiality = pgEnum('confidentiality', ['internal', 'restricted', 'confidential']);
/** DMS-FR-012: view < contribute (upload, edit drafts) < manage (access, review, archive). */
export const grantLevel = pgEnum('grant_level', ['view', 'contribute', 'manage']);
/**
 * DMS-FR-011: draft -> in_review -> approved | rejected (back to an editable draft by uploading again).
 * An approved version becomes `superseded` once a newer version is approved.
 */
export const versionStatus = pgEnum('version_status', ['draft', 'in_review', 'approved', 'rejected', 'superseded']);
/** DMS-FR-019 in-app notifications. */
export const notificationKind = pgEnum('notification_kind', [
  'review_requested', 'version_approved', 'version_rejected', 'new_version', 'expiry_reminder',
]);

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** Set once the tenant is registered in the HebatAI Gateway (ADR-0001); null = not yet registered. */
  aiRegisteredAt: timestamp('ai_registered_at', { withTimezone: true }),
  /** DMS-FR-026: upload limit per file and storage quota for the organisation. */
  maxFileMb: smallint('max_file_mb').notNull().default(25),
  storageQuotaMb: integer('storage_quota_mb').notNull().default(1024),
  /** PRS-ARC-003: the organisation's id at Akun HebatAI (pcn_tenant_id); set when it was created by SSO sign-in. */
  pcnTenantId: text('pcn_tenant_id').unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check('tenants_max_file_range', sql`${t.maxFileMb} BETWEEN 1 AND 100`),
  check('tenants_quota_range', sql`${t.storageQuotaMb} BETWEEN 10 AND 1048576`),
]);

/** DMS-FR-004: departments are the unit of folder access. */
export const departments = pgTable('departments', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** PRS-ARC-002 A4: `hr-department:<id>` when the department mirrors one in HebatAI HR (renamed there, not here); null = local. */
  sourceKey: text('source_key'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique('departments_tenant_id_unique').on(t.tenantId, t.id),
  uniqueIndex('departments_tenant_name_unique').on(t.tenantId, sql`lower(${t.name})`),
  uniqueIndex('departments_tenant_source_unique').on(t.tenantId, t.sourceKey),
]);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: userRole('role').notNull().default('staff'),
  /** DMS-FR-003: a user's department receives the department's folder grants. */
  departmentId: uuid('department_id'),
  isActive: boolean('is_active').notNull().default(true),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  /** PRS-ARC-003: the person's Akun HebatAI id (ID token `sub`); null for local accounts. */
  pcnAccountId: text('pcn_account_id').unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('users_email_unique').on(t.email), // one user belongs to exactly one organization
  unique('users_tenant_id_unique').on(t.tenantId, t.id),
  index('idx_users_tenant').on(t.tenantId),
  foreignKey({ columns: [t.tenantId, t.departmentId], foreignColumns: [departments.tenantId, departments.id], name: 'users_department_fk' }),
]);

export const sessions = pgTable('sessions', {
  /** SHA-256 of the random session token; the raw token only exists in the httpOnly cookie. */
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  /** PRS-ARC-003 §2.3: last successful Akun HebatAI status check for this session (SSO sign-ins only). */
  ssoCheckedAt: timestamp('sso_checked_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('idx_sessions_user').on(t.userId), index('idx_sessions_expires').on(t.expiresAt)]);

/** Login attempts for DB-backed rate limiting (no extra infrastructure, ADR-0002 §3). */
export const loginAttempts = pgTable('login_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull(),
  success: boolean('success').notNull(),
  createdAt: createdAt(),
}, (t) => [index('idx_login_attempts_email_time').on(t.email, t.createdAt)]);

/**
 * DMS-FR-005: nested folders, at most 5 levels (`depth` 1..5, kept by the application and checked here).
 * Names are unique (case-insensitive) among siblings; a root folder has no parent.
 */
export const folders = pgTable('folders', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  parentId: uuid('parent_id'),
  name: text('name').notNull(),
  /** Owning department (shown in the tree; managers of it may manage the folder). */
  departmentId: uuid('department_id'),
  depth: smallint('depth').notNull().default(1),
  createdBy: uuid('created_by').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t): PgTableExtraConfigValue[] => [
  unique('folders_tenant_id_unique').on(t.tenantId, t.id),
  uniqueIndex('folders_sibling_name_unique').on(t.tenantId, sql`coalesce(${t.parentId}, '00000000-0000-0000-0000-000000000000'::uuid)`, sql`lower(${t.name})`),
  foreignKey({ columns: [t.tenantId, t.parentId], foreignColumns: [t.tenantId, t.id], name: 'folders_parent_fk' }),
  foreignKey({ columns: [t.tenantId, t.departmentId], foreignColumns: [departments.tenantId, departments.id], name: 'folders_department_fk' }),
  foreignKey({ columns: [t.tenantId, t.createdBy], foreignColumns: [users.tenantId, users.id], name: 'folders_created_by_fk' }),
  index('idx_folders_parent').on(t.tenantId, t.parentId),
  check('folders_depth_range', sql`${t.depth} BETWEEN 1 AND 5`),
  check('folders_root_depth', sql`(${t.parentId} IS NULL) = (${t.depth} = 1)`),
  check('folders_not_own_parent', sql`${t.parentId} IS NULL OR ${t.parentId} <> ${t.id}`),
]);

/** DMS-FR-012: access to a folder (and, by inheritance, its subfolders) for a whole department or one user. */
export const folderGrants = pgTable('folder_grants', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  folderId: uuid('folder_id').notNull(),
  departmentId: uuid('department_id'),
  userId: uuid('user_id'),
  level: grantLevel('level').notNull(),
  createdAt: createdAt(),
}, (t) => [
  foreignKey({ columns: [t.tenantId, t.folderId], foreignColumns: [folders.tenantId, folders.id], name: 'folder_grants_folder_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.departmentId], foreignColumns: [departments.tenantId, departments.id], name: 'folder_grants_department_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.userId], foreignColumns: [users.tenantId, users.id], name: 'folder_grants_user_fk' }).onDelete('cascade'),
  uniqueIndex('folder_grants_department_unique').on(t.tenantId, t.folderId, t.departmentId).where(sql`${t.departmentId} IS NOT NULL`),
  uniqueIndex('folder_grants_user_unique').on(t.tenantId, t.folderId, t.userId).where(sql`${t.userId} IS NOT NULL`),
  check('folder_grants_one_principal', sql`(${t.departmentId} IS NULL) <> (${t.userId} IS NULL)`),
]);

/** DMS-FR-006: document categories; `code` prefixes the document number (e.g. SOP-2026-0007). */
export const categories = pgTable('categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  name: text('name').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique('categories_tenant_id_unique').on(t.tenantId, t.id),
  unique('categories_tenant_code_unique').on(t.tenantId, t.code),
  uniqueIndex('categories_tenant_name_unique').on(t.tenantId, sql`lower(${t.name})`),
  check('categories_code_format', sql`${t.code} ~ '^[A-Z][A-Z0-9]{1,5}$'`),
]);

/** Gap-free document numbers per tenant, category and year (incremented under a row lock). */
export const documentCounters = pgTable('document_counters', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  categoryId: uuid('category_id').notNull(),
  year: smallint('year').notNull(),
  value: integer('value').notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.tenantId, t.categoryId, t.year] }),
  foreignKey({ columns: [t.tenantId, t.categoryId], foreignColumns: [categories.tenantId, categories.id], name: 'document_counters_category_fk' }).onDelete('cascade'),
]);

/**
 * DMS-FR-007/011/015/016. `currentVersionId` is the approved version in force (null until the first approval).
 * Archived documents stay readable; deleted ones sit in the trash for 30 days (`deletedAt`).
 */
export const documents = pgTable('documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  number: text('number').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  categoryId: uuid('category_id').notNull(),
  folderId: uuid('folder_id').notNull(),
  ownerId: uuid('owner_id').notNull(),
  departmentId: uuid('department_id'),
  confidentiality: confidentiality('confidentiality').notNull().default('internal'),
  effectiveDate: date('effective_date'),
  expiryDate: date('expiry_date'),
  currentVersionId: uuid('current_version_id'),
  /** Highest version number used so far (versions are numbered 1, 2, 3... under the document row lock). */
  latestVersionNo: smallint('latest_version_no').notNull().default(0),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdBy: uuid('created_by').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t): PgTableExtraConfigValue[] => [
  unique('documents_tenant_id_unique').on(t.tenantId, t.id),
  unique('documents_tenant_number_unique').on(t.tenantId, t.number),
  foreignKey({ columns: [t.tenantId, t.categoryId], foreignColumns: [categories.tenantId, categories.id], name: 'documents_category_fk' }),
  foreignKey({ columns: [t.tenantId, t.folderId], foreignColumns: [folders.tenantId, folders.id], name: 'documents_folder_fk' }),
  foreignKey({ columns: [t.tenantId, t.ownerId], foreignColumns: [users.tenantId, users.id], name: 'documents_owner_fk' }),
  foreignKey({ columns: [t.tenantId, t.departmentId], foreignColumns: [departments.tenantId, departments.id], name: 'documents_department_fk' }),
  foreignKey({ columns: [t.tenantId, t.createdBy], foreignColumns: [users.tenantId, users.id], name: 'documents_created_by_fk' }),
  foreignKey({ columns: [t.tenantId, t.deletedBy], foreignColumns: [users.tenantId, users.id], name: 'documents_deleted_by_fk' }),
  foreignKey({ columns: [t.tenantId, t.currentVersionId], foreignColumns: [documentVersions.tenantId, documentVersions.id], name: 'documents_current_version_fk' }),
  index('idx_documents_folder').on(t.tenantId, t.folderId),
  index('idx_documents_expiry').on(t.tenantId, t.expiryDate).where(sql`${t.expiryDate} IS NOT NULL AND ${t.deletedAt} IS NULL`),
  check('documents_dates', sql`${t.expiryDate} IS NULL OR ${t.effectiveDate} IS NULL OR ${t.expiryDate} >= ${t.effectiveDate}`),
  check('documents_deleted_consistent', sql`(${t.deletedAt} IS NULL) = (${t.deletedBy} IS NULL)`),
  check('documents_version_no_range', sql`${t.latestVersionNo} BETWEEN 0 AND 9999`),
]);

/** Metadata of a document as recorded with a version (DMS-FR-010 compares two of these). */
export interface VersionMetadata {
  title: string; description: string | null; confidentiality: 'internal' | 'restricted' | 'confidential';
  effectiveDate: string | null; expiryDate: string | null; tags: string[];
}

/**
 * DMS-FR-008..011. One row per version. At most one open (draft or in review) version per document; nobody approves
 * a version they uploaded. A restored version (DMS-FR-009) reuses the file of an older one (same key and SHA-256),
 * so neither is unique; uploading a file identical to an existing version is refused by the application (DMS-D-014).
 */
export const documentVersions = pgTable('document_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  documentId: uuid('document_id').notNull(),
  versionNo: smallint('version_no').notNull(),
  /** Private storage key, always `<tenantId>/...` (DMS-NFR-001). */
  storageKey: text('storage_key').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  sha256: text('sha256').notNull(),
  changeNote: text('change_note'),
  status: versionStatus('status').notNull().default('draft'),
  uploadedBy: uuid('uploaded_by').notNull(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  /** DMS-FR-011/018: who submitted the version for review and the one reviewer who decides it. */
  submittedBy: uuid('submitted_by'),
  reviewerId: uuid('reviewer_id'),
  decidedBy: uuid('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decisionNote: text('decision_note'),
  /** Document metadata when the version was created; an open draft follows metadata edits, decided versions are frozen. */
  metadata: jsonb('metadata').$type<VersionMetadata>().notNull(),
  /** Version number this one was restored from (same file), or null for an upload. */
  restoredFrom: smallint('restored_from'),
  createdAt: createdAt(),
}, (t): PgTableExtraConfigValue[] => [
  unique('document_versions_tenant_id_unique').on(t.tenantId, t.id),
  unique('document_versions_number_unique').on(t.tenantId, t.documentId, t.versionNo),
  index('idx_document_versions_file').on(t.tenantId, t.documentId, t.sha256),
  index('idx_document_versions_storage_key').on(t.tenantId, t.storageKey),
  uniqueIndex('document_versions_one_open').on(t.tenantId, t.documentId).where(sql`${t.status} IN ('draft', 'in_review')`),
  foreignKey({ columns: [t.tenantId, t.documentId], foreignColumns: [documents.tenantId, documents.id], name: 'document_versions_document_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.uploadedBy], foreignColumns: [users.tenantId, users.id], name: 'document_versions_uploaded_by_fk' }),
  foreignKey({ columns: [t.tenantId, t.decidedBy], foreignColumns: [users.tenantId, users.id], name: 'document_versions_decided_by_fk' }),
  foreignKey({ columns: [t.tenantId, t.submittedBy], foreignColumns: [users.tenantId, users.id], name: 'document_versions_submitted_by_fk' }),
  foreignKey({ columns: [t.tenantId, t.reviewerId], foreignColumns: [users.tenantId, users.id], name: 'document_versions_reviewer_fk' }),
  index('idx_document_versions_review').on(t.tenantId, t.reviewerId).where(sql`${t.status} = 'in_review'`),
  check('document_versions_storage_key_tenant', sql`${t.storageKey} LIKE ${t.tenantId}::text || '/%'`),
  check('document_versions_size_positive', sql`${t.sizeBytes} > 0`),
  check('document_versions_sha256_format', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
  check('document_versions_not_self_decided', sql`${t.decidedBy} IS NULL OR ${t.decidedBy} <> ${t.uploadedBy}`),
  check('document_versions_not_self_reviewed', sql`${t.reviewerId} IS NULL OR ${t.reviewerId} <> ${t.uploadedBy}`),
  check('document_versions_review_consistent', sql`${t.status} <> 'in_review' OR (${t.reviewerId} IS NOT NULL AND ${t.submittedBy} IS NOT NULL AND ${t.submittedAt} IS NOT NULL)`),
  check('document_versions_restored_from_older', sql`${t.restoredFrom} IS NULL OR (${t.restoredFrom} >= 1 AND ${t.restoredFrom} < ${t.versionNo})`),
  check('document_versions_decided_consistent', sql`(${t.status} IN ('approved', 'rejected', 'superseded')) = (${t.decidedAt} IS NOT NULL)`),
]);

/**
 * DMS-FR-014 / DMS-AI-001..004: text extracted from a version (at most 2 MB, DMS-NFR-006) and its search vector.
 * Indonesian and English stemming are combined so both "perjanjian" and "agreements" match.
 */
export const documentTexts = pgTable('document_texts', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  versionId: uuid('version_id').notNull(),
  content: text('content').notNull(),
  truncated: boolean('truncated').notNull().default(false),
  searchVector: tsvector('search_vector').generatedAlwaysAs(sql`to_tsvector('indonesian', left(content, 1000000)) || to_tsvector('english', left(content, 1000000))`),
}, (t) => [
  primaryKey({ columns: [t.tenantId, t.versionId] }),
  foreignKey({ columns: [t.tenantId, t.versionId], foreignColumns: [documentVersions.tenantId, documentVersions.id], name: 'document_texts_version_fk' }).onDelete('cascade'),
  index('idx_document_texts_search').using('gin', t.searchVector),
]);

/** DMS-FR-012: users named on a confidential document (besides owner and admin). */
export const documentGrants = pgTable('document_grants', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  documentId: uuid('document_id').notNull(),
  userId: uuid('user_id').notNull(),
  createdAt: createdAt(),
}, (t) => [
  primaryKey({ columns: [t.tenantId, t.documentId, t.userId] }),
  foreignKey({ columns: [t.tenantId, t.documentId], foreignColumns: [documents.tenantId, documents.id], name: 'document_grants_document_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.userId], foreignColumns: [users.tenantId, users.id], name: 'document_grants_user_fk' }).onDelete('cascade'),
]);

/** DMS-FR-007: free tags, stored lower case. */
export const documentTags = pgTable('document_tags', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  documentId: uuid('document_id').notNull(),
  tag: text('tag').notNull(),
}, (t) => [
  primaryKey({ columns: [t.tenantId, t.documentId, t.tag] }),
  foreignKey({ columns: [t.tenantId, t.documentId], foreignColumns: [documents.tenantId, documents.id], name: 'document_tags_document_fk' }).onDelete('cascade'),
  index('idx_document_tags_tag').on(t.tenantId, t.tag),
  check('document_tags_format', sql`${t.tag} = lower(${t.tag}) AND length(${t.tag}) BETWEEN 1 AND 40`),
]);

/** DMS-FR-020: users following a document get "new version" notifications. */
export const documentFollowers = pgTable('document_followers', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  documentId: uuid('document_id').notNull(),
  userId: uuid('user_id').notNull(),
  createdAt: createdAt(),
}, (t) => [
  primaryKey({ columns: [t.tenantId, t.documentId, t.userId] }),
  foreignKey({ columns: [t.tenantId, t.documentId], foreignColumns: [documents.tenantId, documents.id], name: 'document_followers_document_fk' }).onDelete('cascade'),
  foreignKey({ columns: [t.tenantId, t.userId], foreignColumns: [users.tenantId, users.id], name: 'document_followers_user_fk' }).onDelete('cascade'),
]);

/** DMS-FR-019. `entityType`/`entityId` point at the document or version to open. */
export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull(),
  kind: notificationKind('kind').notNull(),
  actorId: uuid('actor_id'),
  entityType: text('entity_type'),
  entityId: uuid('entity_id'),
  /** Idempotency for generated reminders (e.g. one expiry_reminder per document, expiry date and threshold). */
  dedupeKey: text('dedupe_key'),
  details: jsonb('details').$type<Record<string, unknown>>(),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  foreignKey({ columns: [t.tenantId, t.userId], foreignColumns: [users.tenantId, users.id], name: 'notifications_user_fk' }).onDelete('cascade'),
  index('idx_notifications_user_unread').on(t.tenantId, t.userId, t.readAt, t.createdAt),
  uniqueIndex('notifications_dedupe_unique').on(t.tenantId, t.userId, t.dedupeKey).where(sql`${t.dedupeKey} IS NOT NULL`),
]);

/** DMS-FR-024. Views and downloads are audited too. */
export const auditEvents = pgTable('audit_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  actorId: uuid('actor_id'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id'),
  /** Must never contain secrets, passwords, file contents or download links. */
  details: jsonb('details').$type<Record<string, unknown>>(),
  createdAt: createdAt(),
}, (t) => [index('idx_audit_tenant_time').on(t.tenantId, t.createdAt), index('idx_audit_entity').on(t.tenantId, t.entityType, t.entityId)]);

/**
 * PRS-ARC-002 A4/C4: per-tenant tokens other HebatAI apps use to search documents (on behalf of a signed-in user) and to
 * send departments. Hash only; the raw token is shown once.
 */
export const integrationTokens = pgTable('integration_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull(),
  /** First characters of the raw token, to recognise it in the list. */
  tokenPrefix: text('token_prefix').notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: createdAt(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, (t) => [
  uniqueIndex('integration_tokens_hash_unique').on(t.tokenHash),
  foreignKey({ columns: [t.tenantId, t.createdBy], foreignColumns: [users.tenantId, users.id], name: 'integration_tokens_created_by_fk' }),
  index('idx_integration_tokens_tenant').on(t.tenantId),
]);
