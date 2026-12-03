import { describe, expect, it } from 'vitest';
import { createTokenVerifier } from '../src/entrypoints/token-verifier.js';
import { CLIENT_ID, OID, TENANT_ID, createEntraFixture } from './helpers/entra.js';

describe('vérification du jeton Entra (AUTH-02)', async () => {
  const fx = await createEntraFixture();
  const verify = createTokenVerifier({ tenantId: TENANT_ID, clientId: CLIENT_ID, jwks: fx.jwks });

  it("accepte un jeton valide et renvoie l'identité", async () => {
    await expect(verify(await fx.sign())).resolves.toEqual({
      tenantId: TENANT_ID,
      objectId: OID,
      givenName: 'Ada',
      familyName: 'Lovelace',
      displayName: undefined,
      email: 'ada@isen.fr',
    });
  });

  it("accepte l'audience au format api://<client-id>", async () => {
    const token = await fx.sign({ aud: `api://${CLIENT_ID}` });
    await expect(verify(token)).resolves.toMatchObject({ objectId: OID });
  });

  it.each([
    ['signature invalide (autre clé)', async () => fx.sign({}, { key: fx.wrongKey })],
    ['jeton expiré', async () => fx.sign({}, { expiresIn: '-1h' })],
    ['audience incorrecte (ex. Microsoft Graph)', async () => fx.sign({ aud: '00000003-0000-0000-c000-000000000000' })],
    ['émetteur incorrect', async () => fx.sign({ iss: 'https://login.microsoftonline.com/autre/v2.0' })],
    ['tid d’un autre tenant', async () => fx.sign({ tid: '99999999-9999-4999-8999-999999999999' })],
    ['oid absent', async () => fx.sign({ oid: undefined })],
    ['oid qui n’est pas un uuid', async () => fx.sign({ oid: 'pas-un-uuid' })],
  ])('refuse en 401 : %s', async (_nom, makeToken) => {
    await expect(verify(await makeToken())).rejects.toMatchObject({ statusCode: 401, code: 'invalid_token' });
  });

  it('refuse un jeton non signé ou illisible', async () => {
    await expect(verify('n.importe.quoi')).rejects.toMatchObject({ statusCode: 401 });
    await expect(verify('abc')).rejects.toMatchObject({ statusCode: 401 });
  });

  it('refuse en 403 un jeton sans le scope access_as_user', async () => {
    await expect(verify(await fx.sign({ scp: 'User.Read' }))).rejects.toMatchObject({
      statusCode: 403,
      code: 'insufficient_scope',
    });
    await expect(verify(await fx.sign({ scp: undefined }))).rejects.toMatchObject({ statusCode: 403 });
  });

  describe('mode common (tous les comptes Microsoft)', () => {
    const verifyAny = createTokenVerifier({ tenantId: 'common', clientId: CLIENT_ID, jwks: fx.jwks });
    const AUTRE_TENANT = '99999999-9999-4999-8999-999999999999';
    // Tenant des comptes Microsoft personnels (outlook.com, live.com…).
    const PERSONNEL = '9188040d-6c67-4c5b-b112-36a304b66dad';
    const issuer = (tid: string) => `https://login.microsoftonline.com/${tid}/v2.0`;

    it.each([
      ['un autre tenant', AUTRE_TENANT],
      ['un compte Microsoft personnel', PERSONNEL],
      ['le tenant par défaut', TENANT_ID],
    ])('accepte %s', async (_nom, tid) => {
      const token = await fx.sign({ tid, iss: issuer(tid) });
      await expect(verifyAny(token)).resolves.toMatchObject({ tenantId: tid, objectId: OID });
    });

    it("refuse un jeton dont l'émetteur ne correspond pas à son tid", async () => {
      const token = await fx.sign({ tid: AUTRE_TENANT, iss: issuer(TENANT_ID) });
      await expect(verifyAny(token)).rejects.toMatchObject({ statusCode: 401 });
    });

    it('garde les autres contrôles (signature, audience, scope)', async () => {
      const tid = AUTRE_TENANT;
      const claims = { tid, iss: issuer(tid) };
      await expect(verifyAny(await fx.sign(claims, { key: fx.wrongKey }))).rejects.toMatchObject({ statusCode: 401 });
      await expect(verifyAny(await fx.sign({ ...claims, aud: 'autre' }))).rejects.toMatchObject({ statusCode: 401 });
      await expect(verifyAny(await fx.sign({ ...claims, scp: 'User.Read' }))).rejects.toMatchObject({ statusCode: 403 });
    });
  });
});
