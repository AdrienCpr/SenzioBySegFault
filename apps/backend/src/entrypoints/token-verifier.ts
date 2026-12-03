import { createRemoteJWKSet, decodeJwt, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { EntraIdentity } from '../modules/identity/index.js';

export const REQUIRED_SCOPE = 'access_as_user';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AuthErrorCode = 'invalid_token' | 'insufficient_scope' | 'account_suspended';

/** Erreur d'authentification : 401 (jeton invalide) ou 403 (jeton valide mais accès refusé). */
export class AuthError extends Error {
  constructor(
    readonly statusCode: 401 | 403,
    readonly code: AuthErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

/** Valeur de `tenantId` qui accepte tous les comptes Microsoft (pro, scolaires, personnels). */
export const ANY_TENANT = 'common';

export interface TokenVerifierOptions {
  /**
   * `common` : accepte les comptes de n'importe quel tenant et les comptes Microsoft personnels.
   * Un GUID (« ID de l'annuaire (locataire) ») : n'accepte que ce tenant.
   */
  tenantId: string;
  /** ID d'application (client) de l'enregistrement « Senzio API ». */
  clientId: string;
  /** Surchargeable dans les tests ; par défaut, les clés publiques Microsoft du tenant. */
  jwks?: JWTVerifyGetKey;
}

export type TokenVerifier = (token: string) => Promise<EntraIdentity>;

/**
 * Vérifie un jeton d'accès Entra ID v2 : signature (clés Microsoft, RS256), émetteur, audience = notre API,
 * expiration, scope `access_as_user`. Renvoie l'identité lue dans les claims.
 * En mode `common`, l'émetteur attendu est celui du tenant déclaré dans le jeton (`tid`) : l'identité
 * reste donc la paire (tid, oid), ce qui sépare les utilisateurs de tenants différents.
 * Prérequis côté Entra : `requestedAccessTokenVersion: 2` et claims optionnels given_name,
 * family_name, email activés pour le jeton d'accès.
 */
export function createTokenVerifier(options: TokenVerifierOptions): TokenVerifier {
  const { tenantId, clientId } = options;
  const anyTenant = tenantId.toLowerCase() === ANY_TENANT;
  // Les clés publiques du point d'accès « common » valident les jetons de tous les tenants.
  const jwks =
    options.jwks ??
    createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`));

  return async (token) => {
    // Lecture (non vérifiée) du tenant annoncé, pour savoir quel émetteur exiger ; la signature
    // et l'émetteur sont ensuite vérifiés par jwtVerify.
    let claimedTenant: unknown;
    try {
      claimedTenant = decodeJwt(token).tid;
    } catch {
      throw new AuthError(401, 'invalid_token', 'Jeton invalide.');
    }
    if (typeof claimedTenant !== 'string' || !UUID.test(claimedTenant)) {
      throw new AuthError(401, 'invalid_token', 'Jeton invalide.');
    }
    if (!anyTenant && claimedTenant.toLowerCase() !== tenantId.toLowerCase()) {
      throw new AuthError(401, 'invalid_token', 'Jeton émis par un autre tenant.');
    }

    let payload;
    try {
      ({ payload } = await jwtVerify(token, jwks, {
        algorithms: ['RS256'],
        issuer: `https://login.microsoftonline.com/${claimedTenant.toLowerCase()}/v2.0`,
        // Jeton v2 : aud = client ID. On accepte aussi la forme api://<client-id> (jeton v1).
        audience: [clientId, `api://${clientId}`],
        requiredClaims: ['exp', 'tid', 'oid'],
        clockTolerance: 5,
      }));
    } catch (err) {
      const message = err instanceof errors.JWTExpired ? 'Jeton expiré.' : 'Jeton invalide.';
      throw new AuthError(401, 'invalid_token', message);
    }

    const tid = payload.tid;
    const oid = payload.oid;
    if (typeof tid !== 'string' || typeof oid !== 'string' || !UUID.test(tid) || !UUID.test(oid)) {
      throw new AuthError(401, 'invalid_token', 'Jeton invalide.');
    }
    if (!anyTenant && tid.toLowerCase() !== tenantId.toLowerCase()) {
      throw new AuthError(401, 'invalid_token', 'Jeton émis par un autre tenant.');
    }

    // `scp` : liste de scopes séparés par des espaces (jeton délégué). Un jeton d'application n'en a pas.
    const scopes = typeof payload.scp === 'string' ? payload.scp.split(' ') : [];
    if (!scopes.includes(REQUIRED_SCOPE)) {
      throw new AuthError(403, 'insufficient_scope', `Le scope ${REQUIRED_SCOPE} est requis.`);
    }

    const text = (claim: unknown) => (typeof claim === 'string' && claim.trim() ? claim.trim() : undefined);
    return {
      tenantId: tid.toLowerCase(),
      objectId: oid.toLowerCase(),
      givenName: text(payload.given_name),
      familyName: text(payload.family_name),
      displayName: text(payload.name),
      email: text(payload.email),
    };
  };
}
