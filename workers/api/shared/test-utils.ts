import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MIGRATION_PATH = new URL('../../../migrations/001_initial.sql', import.meta.url);

/**
 * Creates an in-memory SQLite database with the Tsuzuki schema applied.
 * Foreign keys are enabled so ON DELETE CASCADE behaves like in Cloudflare D1.
 * Supports D1-compatible .batch() and .prepare().bind() methods for tests.
 */
export function createSQLite(): any {
  let db: any;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec(readFileSync(MIGRATION_PATH, 'utf-8'));
    db.pragma = (p: string) => db.exec(`PRAGMA ${p};`);
  } catch {
    const Database = require('better-sqlite3');
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.exec(readFileSync(MIGRATION_PATH, 'utf-8'));
  }

  const originalPrepare = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    const stmt = originalPrepare(sql);
    stmt.bind = (...args: any[]) => ({
      run: () => stmt.run(...args),
      all: () => stmt.all(...args),
      get: () => stmt.get(...args),
      first: () => stmt.get(...args),
    });
    return stmt;
  };

  db.batch = (statements: any[]) => {
    for (const statement of statements) {
      if (statement && typeof statement.run === 'function') {
        statement.run();
      }
    }
  };

  return db;
}
