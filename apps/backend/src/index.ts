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

// Derrière Traefik / Nginx : TRUST_PROXY=true (ou liste d'adresses / CIDR des proxys de confiance),
// sinon la limite de débit s'appliquerait à l'IP du proxy et donc à tous les utilisateurs ensemble.
const trustProxy = process.env.TRUST_PROXY === 'true' ? true : process.env.TRUST_PROXY || false;

const app = buildApp({ authenticate, trustProxy });

app.listen({ port, host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
