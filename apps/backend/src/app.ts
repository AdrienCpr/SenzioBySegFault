import Fastify, { type FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import { registerRestAuth, registerSocketAuth, AuthError, type Authenticate } from './entrypoints/index.js';

export interface AppOptions {
  /** Vérifie le jeton et renvoie le contexte utilisateur. Par défaut : tout est refusé (401). */
  authenticate?: Authenticate;
}

declare module 'fastify' {
  interface FastifyInstance {
    io: Server;
  }
}

const refuseTout: Authenticate = async () => {
  throw new AuthError(401, 'invalid_token', 'Authentification non configurée.');
};

/**
 * Construit l'application Fastify (sans la démarrer) pour pouvoir la tester.
 * Les modules métier (src/modules/*) seront enregistrés ici au fil des tickets.
 * Toutes les routes exigent un jeton Entra, sauf /health. Socket.IO partage le même serveur HTTP.
 */
export function buildApp(options: AppOptions = {}): FastifyInstance {
  const authenticate = options.authenticate ?? refuseTout;
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });

  app.get('/health', async () => ({ status: 'ok' }));

  registerRestAuth(app, authenticate);

  const io = new Server(app.server);
  registerSocketAuth(io, authenticate);
  app.decorate('io', io);
  app.addHook('onClose', async () => {
    await io.close();
  });

  return app;
}
