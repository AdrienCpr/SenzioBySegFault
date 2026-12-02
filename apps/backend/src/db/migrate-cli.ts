// Point d'entrée : `npm run db:migrate` (dev) ou `node dist/db/migrate-cli.js` (image Docker).
import 'dotenv/config';
import pg from 'pg';
import { migrate } from './migrate.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL est absent (voir apps/backend/.env.example).');
  process.exit(1);
}

const client = new pg.Client({ connectionString });
try {
  await client.connect();
  const { applied, skipped } = await migrate(client);
  for (const name of applied) console.log(`appliquée : ${name}`);
  console.log(`${applied.length} migration(s) appliquée(s), ${skipped.length} déjà à jour.`);
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
