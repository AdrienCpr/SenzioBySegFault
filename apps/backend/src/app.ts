import Fastify, { type FastifyInstance } from 'fastify';
import { closePool } from './shared/index.js';

/**
 * Construit l'application Fastify (sans la démarrer) pour pouvoir la tester.
 * Les modules métier (src/modules/*) seront enregistrés ici au fil des tickets.
 */
export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });

  app.get('/health', async () => ({ status: 'ok' }));

  // Ferme les connexions PostgreSQL à l'arrêt du serveur (le pool n'est créé qu'au premier usage).
  app.addHook('onClose', async () => {
    await closePool();
  });

  return app;
}
