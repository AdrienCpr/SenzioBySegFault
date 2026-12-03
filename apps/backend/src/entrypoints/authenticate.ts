import type { Db } from '../shared/index.js';
import { AccountSuspendedError, syncUserFromEntra, type Utilisateur } from '../modules/identity/index.js';
import { AuthError, type TokenVerifier } from './token-verifier.js';

/** Contexte utilisateur construit à l'entrée (REST ou Socket.IO), puis transmis aux modules. */
export interface UserContext {
  user: Utilisateur;
}

export type Authenticate = (token: string | undefined) => Promise<UserContext>;

/**
 * Logique commune REST et Socket.IO : vérifier le jeton, synchroniser l'utilisateur,
 * refuser les comptes suspendus.
 */
export function createAuthenticate(deps: { verifyToken: TokenVerifier; db: Db }): Authenticate {
  return async (token) => {
    if (!token) throw new AuthError(401, 'invalid_token', 'Jeton absent.');
    const identity = await deps.verifyToken(token);
    try {
      return { user: await syncUserFromEntra(deps.db, identity) };
    } catch (err) {
      if (err instanceof AccountSuspendedError) {
        throw new AuthError(403, 'account_suspended', err.message);
      }
      throw err;
    }
  };
}

/** Extrait le jeton d'un en-tête `Authorization: Bearer <jeton>`. */
export function bearerToken(header: string | undefined): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return match?.[1];
}
