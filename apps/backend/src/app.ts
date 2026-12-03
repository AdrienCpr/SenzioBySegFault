import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { conversationRoutes } from './entrypoints/index.js';
import { closePool, type ConnectionSource } from './shared/index.js';

export interface AppOptions {
  /**
   * Identifiant de l'utilisateur authentifié (utilisateurs.id), fourni par l'authentification
   * (AUTH-02, ex. `(request) => request.auth.user.id`). Sans lui, les routes /api/v1 ne sont pas
   * enregistrées : aucune route métier n'est exposée sans authentification.
   */
  currentUserId?: (request: FastifyRequest) => string;
  /** Pool PostgreSQL des routes métier. Par défaut le pool partagé (DATABASE_URL). */
  db?: ConnectionSource;
}

/**
 * Construit l'application Fastify (sans la démarrer) pour pouvoir la tester.
 * Les modules métier (src/modules/*) seront enregistrés ici au fil des tickets.
 */
export function buildApp(options: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });

  app.get('/health', async () => ({ status: 'ok' }));

  if (options.currentUserId) {
    app.register(conversationRoutes, {
      prefix: '/api/v1',
      currentUserId: options.currentUserId,
      db: options.db,
    });
  }

  // Ferme les connexions PostgreSQL à l'arrêt du serveur (le pool n'est créé qu'au premier usage).
  app.addHook('onClose', async () => {
    await closePool();
  });

  return app;
}
