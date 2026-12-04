// Infrastructure partagée : PostgreSQL, stockage objet, métriques, logs.
export {
  closePool,
  createPool,
  getPool,
  isUuid,
  withTransaction,
  type ConnectionSource,
  type Db,
  type Queryable,
} from './db.js';
