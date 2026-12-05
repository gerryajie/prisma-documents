import { describe, expect, it } from 'vitest';
import { findDestructiveStatements } from '@/db/migration-guard';

const scan = (sql: string) => findDestructiveStatements([{ tag: 't', sql }]).map((f) => f.label);

describe('migration guard (ADR-0002 §5)', () => {
  it('allows additive DDL, including FK clauses mentioning ON DELETE / ON UPDATE', () => {
    expect(scan(`CREATE TABLE "x" ("id" uuid PRIMARY KEY);--> statement-breakpoint
      ALTER TABLE "x" ADD COLUMN "y" text;
      ALTER TABLE "a" ADD CONSTRAINT "fk" FOREIGN KEY ("b") REFERENCES "c"("id") ON DELETE cascade ON UPDATE no action;
      CREATE INDEX "i" ON "x" ("y");`)).toEqual([]);
  });

  it.each([
    ['DROP TABLE "leads";', 'DROP'],
    ['ALTER TABLE "leads" DROP COLUMN "notes";', 'ALTER ... DROP'],
    ['ALTER TABLE "deals" ALTER COLUMN "value" SET DATA TYPE integer;', 'ALTER COLUMN TYPE'],
    ['ALTER TABLE "deals" RENAME COLUMN "a" TO "b";', 'RENAME'],
    ['TRUNCATE "users";', 'TRUNCATE'],
    ['DELETE FROM "users";', 'DELETE'],
    ['UPDATE "users" SET "role" = \'owner\';', 'UPDATE'],
  ])('blocks %s', (statement, label) => {
    expect(scan(statement)).toEqual([label]);
  });

  it('ignores commented-out SQL', () => {
    expect(scan('-- DROP TABLE "leads";\nCREATE TABLE "z" ("id" uuid);')).toEqual([]);
  });
});
