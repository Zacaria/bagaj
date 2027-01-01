import type { DatabaseSync, SQLInputValue } from "node:sqlite";

export function d1(db: DatabaseSync): D1Database {
  const scalar = (sql: string) =>
    Object.values(db.prepare(sql).get() as Record<string, unknown>)[0] as number;
  class Statement {
    constructor(
      private sql: string,
      private values: SQLInputValue[] = [],
    ) {}
    bind(...values: unknown[]) {
      return new Statement(
        this.sql,
        values.map((value) => {
          if (value === undefined) throw new TypeError("Cannot bind undefined");
          if (typeof value === "boolean") return Number(value);
          if (Array.isArray(value) || value instanceof ArrayBuffer) return new Uint8Array(value);
          return value as SQLInputValue;
        }),
      );
    }
    execute() {
      const before = scalar("SELECT total_changes()");
      const results = db
        .prepare(this.sql)
        .all(...this.values)
        .map((row) => ({ ...row }));
      const changes = scalar("SELECT total_changes()") === before ? 0 : scalar("SELECT changes()");
      return {
        results,
        success: true,
        meta: { changes, last_row_id: scalar("SELECT last_insert_rowid()") },
      };
    }
    async first() {
      return this.execute().results[0] ?? null;
    }
    async all() {
      return this.execute();
    }
    async run() {
      return this.execute();
    }
  }
  return {
    prepare: (sql: string) => new Statement(sql),
    async batch(statements: Statement[]) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((statement) => statement.execute());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async exec(sql: string) {
      db.exec(sql);
    },
  } as unknown as D1Database;
}
