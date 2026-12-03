// Infrastructure partagée : PostgreSQL, stockage objet, métriques, logs.
export { closePool, getPool, isUuid, withTransaction, type Queryable } from './db.js';
