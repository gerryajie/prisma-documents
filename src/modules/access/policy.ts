import type { Role } from '@/modules/shared/policy';

/**
 * THE access policy of HebatAI Documents (DMS-FR-012, DMS-NFR-003, DMS-D-010/011). Pure functions: the repository
 * (`./repository.ts`) loads folders and grants, everything that decides "may this user see or do this" lives here,
 * and every list, page, preview, download, search, notification and AI call goes through it.
 */
export type Level = 'view' | 'contribute' | 'manage';
export type Confidentiality = 'internal' | 'restricted' | 'confidential';

export const LEVELS: readonly Level[] = ['view', 'contribute', 'manage'];
const RANK: Record<Level, number> = { view: 1, contribute: 2, manage: 3 };

/** The organisation role is the upper bound (PRD §9): staff never manage a folder or approve. */
export const ROLE_CAP: Record<Role, Level> = { owner: 'manage', admin: 'manage', manager: 'manage', staff: 'contribute' };

export const atLeast = (level: Level | null | undefined, min: Level): boolean => !!level && RANK[level] >= RANK[min];
export const maxLevel = (a: Level | null | undefined, b: Level | null | undefined): Level | null =>
  !a ? (b ?? null) : !b ? a : RANK[a] >= RANK[b] ? a : b;
const minLevel = (a: Level, b: Level): Level => (RANK[a] <= RANK[b] ? a : b);

export interface Principal { userId: string; role: Role; departmentId: string | null }
export interface FolderNode { id: string; parentId: string | null; departmentId: string | null }
export interface FolderGrant { folderId: string; departmentId: string | null; userId: string | null; level: Level }

export const seesEverything = (p: Pick<Principal, 'role'>) => p.role === 'owner' || p.role === 'admin';

/** Level this principal gets on one folder from its own grants and owning department (before inheritance). */
function ownLevel(p: Principal, folder: FolderNode, grants: FolderGrant[]): Level | null {
  let level: Level | null = null;
  for (const g of grants) {
    if (g.folderId !== folder.id) continue;
    if (g.userId === p.userId || (g.departmentId !== null && g.departmentId === p.departmentId)) level = maxLevel(level, g.level);
  }
  // Members of the owning department contribute; its manager manages (DMS-D-010).
  if (p.departmentId && folder.departmentId === p.departmentId) level = maxLevel(level, p.role === 'manager' ? 'manage' : 'contribute');
  return level;
}

/**
 * Effective level per folder id. A folder inherits its parent's level (DMS-FR-012); grants on a subfolder can only
 * raise it. Folders not reachable from a root (impossible by construction) get no access. Missing key = no access.
 */
export function folderLevels(p: Principal, folders: FolderNode[], grants: FolderGrant[]): Map<string, Level> {
  const out = new Map<string, Level>();
  if (seesEverything(p)) { for (const f of folders) out.set(f.id, 'manage'); return out; }
  const children = new Map<string | null, FolderNode[]>();
  for (const f of folders) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f]);
  const cap = ROLE_CAP[p.role];
  const relevant = grants.filter((g) => g.userId === p.userId || (g.departmentId !== null && g.departmentId === p.departmentId));
  const stack: { folder: FolderNode; inherited: Level | null }[] = (children.get(null) ?? []).map((folder) => ({ folder, inherited: null }));
  while (stack.length) {
    const { folder, inherited } = stack.pop()!;
    const raw = maxLevel(inherited, ownLevel(p, folder, relevant));
    const level = raw ? minLevel(raw, cap) : null;
    if (level) out.set(folder.id, level);
    for (const child of children.get(folder.id) ?? []) stack.push({ folder: child, inherited: raw });
  }
  return out;
}

/**
 * Level on one document (DMS-FR-012): Internal follows the folder, Terbatas needs at least Kontribusi on the folder,
 * Rahasia only owner/admin. The document's owner always sees it; users appointed on the document read it (Lihat, or
 * what the confidentiality already gives them) once it has
 * an effective version (DMS-D-011). A document without an effective version (only drafts so far) is for Kontribusi
 * and up, because readers only see effective documents (PRD §9).
 */
export function documentLevel(p: Principal, folderLevel: Level | null | undefined,
  doc: { confidentiality: Confidentiality; ownerId: string; currentVersionId: string | null }, appointed: boolean): Level | null {
  if (seesEverything(p)) return 'manage';
  if (doc.ownerId === p.userId) return maxLevel(folderLevel, 'view');
  const contributor = atLeast(folderLevel, 'contribute');
  if (!doc.currentVersionId && !contributor) return null;
  const base = doc.confidentiality === 'confidential' ? null : doc.confidentiality === 'restricted' ? (contributor ? folderLevel! : null) : folderLevel ?? null;
  // An appointment only lets someone read (DMS-D-018): it never lifts them above what the confidentiality allows.
  return appointed ? maxLevel(base, 'view') : base;
}

/** Effective and replaced versions are for every reader; drafts, reviews and rejections for Kontribusi+ and the uploader. */
export function versionVisible(level: Level | null, version: { status: string; uploadedBy: string }, userId: string): boolean {
  if (!level) return false;
  if (version.status === 'approved' || version.status === 'superseded') return true;
  return atLeast(level, 'contribute') || version.uploadedBy === userId;
}

/** Nearest ancestor the principal can see (or null = show as a root), so the tree never reveals hidden folder names. */
export function visibleParent(folder: FolderNode, byId: Map<string, FolderNode>, levels: Map<string, Level>): string | null {
  let parent = folder.parentId;
  const seen = new Set<string>();
  while (parent && !levels.has(parent) && !seen.has(parent)) { seen.add(parent); parent = byId.get(parent)?.parentId ?? null; }
  return parent && levels.has(parent) ? parent : null;
}
