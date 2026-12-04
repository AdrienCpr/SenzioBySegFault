import pg from 'pg';

/**
 * Ce dont une fonction a besoin pour interroger la base : le pool, un client
 * de transaction (`pool.connect()`) ou un client de test conviennent tous.
 */
export interface Queryable {
  query<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<R>>;
}

/** Autre nom de `Queryable`, utilisé par le module identity (AUTH-02). */
export type Db = Queryable;

/** Crée un nouveau pool. La plupart du code utilise plutôt le pool partagé de `getPool()`. */
export function createPool(connectionString = process.env.DATABASE_URL): pg.Pool {
  if (!connectionString) {
    throw new Error('DATABASE_URL est absent (voir apps/backend/.env.example).');
  }
  return new pg.Pool({ connectionString, max: Number(process.env.DATABASE_POOL_MAX ?? 10) });
}

let pool: pg.Pool | undefined;

/**
 * Pool de connexions PostgreSQL partagé par tout le backend, créé au premier appel
 * à partir de DATABASE_URL (voir apps/backend/.env.example).
 */
export function getPool(): pg.Pool {
  pool ??= createPool();
  return pool;
}

/** Ferme le pool (arrêt du serveur, fin des tests). Sans effet s'il n'a jamais été créé. */
export async function closePool(): Promise<void> {
  if (pool) {
    const current = pool;
    pool = undefined;
    await current.end();
  }
}

/** Ce qui fournit des connexions pour une transaction : `pg.Pool` en production, un pool de test sinon. */
export interface ConnectionSource extends Queryable {
  connect(): Promise<Queryable & { release(): void }>;
}

/**
 * Exécute `work` dans une transaction : COMMIT si tout se passe bien, ROLLBACK sinon.
 * À utiliser pour les règles qui touchent plusieurs lignes (transfert de propriété, départ…).
 * Par défaut sur le pool partagé ; `source` permet de passer un autre pool (tests).
 */
export async function withTransaction<T>(
  work: (client: Queryable) => Promise<T>,
  source: ConnectionSource = getPool(),
): Promise<T> {
  const client = await source.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Vrai si `value` est un UUID : évite d'envoyer à PostgreSQL une valeur qu'il refuserait. */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}
