/**
 * ADR-0002 §5 / PRS-NFR-021: refuse destructive SQL in pending migrations unless explicitly allowed for one
 * approved deployment (ALLOW_DESTRUCTIVE_MIGRATION=true). Conservative by design: false positives are cheap,
 * a dropped production table is not.
 */
const DESTRUCTIVE: { label: string; re: RegExp }[] = [
  { label: 'DROP', re: /\bDROP\s+(TABLE|SCHEMA|TYPE|VIEW|MATERIALIZED\s+VIEW|INDEX|SEQUENCE|FUNCTION|EXTENSION|DATABASE)\b/i },
  { label: 'ALTER ... DROP', re: /\bALTER\s+TABLE\b[^;]*\bDROP\b/i },
  { label: 'ALTER COLUMN TYPE', re: /\bALTER\s+TABLE\b[^;]*\bALTER\s+COLUMN\b[^;]*\b(SET\s+DATA\s+)?TYPE\b/i },
  { label: 'RENAME', re: /\bRENAME\b/i },
  { label: 'TRUNCATE', re: /\bTRUNCATE\b/i },
  { label: 'DELETE', re: /\bDELETE\s+FROM\b/i },
  { label: 'UPDATE', re: /\bUPDATE\s+\S+\s+SET\b/i },
];

export interface GuardFinding { migration: string; label: string; statement: string }

/** Strips `--` comments so commented-out SQL never triggers (or hides) a finding. */
function stripComments(sql: string): string {
  return sql.split('\n').map((line) => line.replace(/--.*$/, '')).join('\n');
}

export function findDestructiveStatements(migrations: { tag: string; sql: string }[]): GuardFinding[] {
  const findings: GuardFinding[] = [];
  for (const { tag, sql } of migrations) {
    for (const raw of stripComments(sql).split(/;|--> statement-breakpoint/)) {
      const statement = raw.trim();
      if (!statement) continue;
      for (const { label, re } of DESTRUCTIVE) {
        if (re.test(statement)) { findings.push({ migration: tag, label, statement: statement.slice(0, 160) }); break; }
      }
    }
  }
  return findings;
}
