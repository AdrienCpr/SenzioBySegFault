import pg from 'pg';

/** Sous-ensemble de pg.Pool dont les modules ont besoin (facilite les tests). */
export type Db = Pick<pg.Pool, 'query'>;

export function createPool(connectionString = process.env.DATABASE_URL): pg.Pool {
  if (!connectionString) throw new Error('DATABASE_URL est obligatoire.');
  return new pg.Pool({ connectionString });
}
