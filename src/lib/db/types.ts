import type { QueryResultRow } from 'pg';

export interface DatabaseResult<T extends QueryResultRow = QueryResultRow> {
  rows: T[];
  rowCount: number | null;
}

export interface DatabaseExecutor {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<DatabaseResult<T>>;
}

export interface DatabaseClient extends DatabaseExecutor {
  release(): void;
}

export interface DatabasePool {
  connect(): Promise<DatabaseClient>;
}
