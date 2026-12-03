import type { FastifyInstance } from 'fastify';
import { bearerToken, type Authenticate, type UserContext } from './authenticate.js';
import { AuthError } from './token-verifier.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Défini sur toute route protégée, une fois le jeton validé. */
    auth: UserContext;
  }
}

/** Routes accessibles sans jeton. Tout le reste est protégé par défaut. */
const PUBLIC_PATHS = new Set(['/health']);

/**
 * Hook REST : exige un jeton Entra valide sur toutes les routes sauf PUBLIC_PATHS,
 * et expose le contexte utilisateur dans `request.auth`.
 */
export function registerRestAuth(app: FastifyInstance, authenticate: Authenticate): void {
  app.decorateRequest('auth');

  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    if (PUBLIC_PATHS.has(path)) return;

    try {
      request.auth = await authenticate(bearerToken(request.headers.authorization));
    } catch (err) {
      if (!(err instanceof AuthError)) throw err;
      if (err.statusCode === 401) reply.header('WWW-Authenticate', 'Bearer');
      return reply.code(err.statusCode).send({
        statusCode: err.statusCode,
        error: err.statusCode === 401 ? 'Unauthorized' : 'Forbidden',
        message: err.message,
        code: err.code,
      });
    }
  });
}
