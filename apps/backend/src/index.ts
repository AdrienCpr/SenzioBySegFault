import 'dotenv/config';
import { buildApp } from './app.js';
import { createAuthenticate, createTokenVerifier } from './entrypoints/index.js';
import { createPool } from './shared/index.js';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';

const authenticate = createAuthenticate({
  verifyToken: createTokenVerifier({
    tenantId: requireEnv('AZURE_TENANT_ID'),
    clientId: requireEnv('AZURE_API_CLIENT_ID'),
  }),
  db: createPool(),
});

const app = buildApp({ authenticate });

app.listen({ port, host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
