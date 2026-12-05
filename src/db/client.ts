import 'server-only';
import { Pool as NeonPool } from '@neondatabase/serverless';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

let cached: Database | undefined;

/** True for Neon hosts: use the serverless (WebSocket) driver on Vercel, node-postgres everywhere else. */
export function isNeonUrl(url: string): boolean {
  try { return new URL(url).hostname.endsWith('.neon.tech'); } catch { return false; }
}

export function createDatabase(url: string): Database {
  if (isNeonUrl(url)) {
    // Both drivers expose the node-postgres query API; drizzle's query builder is identical.
    return drizzleNeon(new NeonPool({ connectionString: url }), { schema }) as unknown as Database;
  }
  return drizzlePg(new pg.Pool({ connectionString: url, max: 5 }), { schema });
}

/**
 * Lazily created process-wide database handle (no connection at build time).
 * Only repositories (src/modules/**\/repository.ts) and auth may import this (lint rule, ADR-0002 §2).
 */
export function getDb(): Database {
  if (!cached) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not configured');
    cached = createDatabase(url);
  }
  return cached;
}
