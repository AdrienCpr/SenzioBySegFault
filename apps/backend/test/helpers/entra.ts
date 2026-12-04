import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload } from 'jose';

export const TENANT_ID = '11111111-1111-4111-8111-111111111111';
export const CLIENT_ID = '22222222-2222-4222-8222-222222222222';
export const OID = '33333333-3333-4333-8333-333333333333';

/** Fabrique de faux jetons Entra signés avec une clé de test (aucun appel réseau). */
export async function createEntraFixture() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const other = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const jwks = createLocalJWKSet({ keys: [jwk] });

  async function sign(
    claims: JWTPayload = {},
    { key = privateKey, expiresIn = '1h' }: { key?: typeof privateKey; expiresIn?: string } = {},
  ): Promise<string> {
    return new SignJWT({
      tid: TENANT_ID,
      oid: OID,
      scp: 'access_as_user',
      given_name: 'Ada',
      family_name: 'Lovelace',
      email: 'ada@isen.fr',
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(claims.iss ?? `https://login.microsoftonline.com/${TENANT_ID}/v2.0`)
      .setAudience(claims.aud ?? CLIENT_ID)
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(key);
  }

  return { jwks, sign, wrongKey: other.privateKey };
}
