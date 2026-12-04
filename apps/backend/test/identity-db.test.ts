// Test d'intégration : nécessite une base PostgreSQL (voir db-schema.test.ts).
//   TEST_DATABASE_URL=postgres://senzio:senzio@localhost:5432/senzio npm test
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { AccountSuspendedError, syncUserFromEntra } from '../src/modules/identity/index.js';
import { OID, TENANT_ID } from './helpers/entra.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('identité : UPSERT à la connexion (AUTH-02)', () => {
  const client = new pg.Client({ connectionString: url });
  const identity = { tenantId: TENANT_ID, objectId: OID, givenName: 'Ada', familyName: 'Lovelace', email: 'ada@isen.fr' };

  beforeAll(async () => {
    await client.connect();
    await migrate(client);
  });
  afterAll(async () => {
    await client.end();
  });
  beforeEach(() => client.query('BEGIN'));
  afterEach(() => client.query('ROLLBACK'));

  const count = async () =>
    Number((await client.query('SELECT count(*) FROM utilisateurs WHERE entra_object_id = $1', [OID])).rows[0].count);

  it("crée l'utilisateur à la première connexion (actif, membre)", async () => {
    const user = await syncUserFromEntra(client, identity);

    expect(user).toMatchObject({ prenom: 'Ada', nom: 'Lovelace', email: 'ada@isen.fr', etatCompte: 'actif', rolePlateforme: 'membre' });
    expect(await count()).toBe(1);
  });

  it('met à jour le profil sans dupliquer la ligne ni changer son id', async () => {
    const first = await syncUserFromEntra(client, identity);
    const second = await syncUserFromEntra(client, { ...identity, givenName: 'Augusta', email: 'augusta@isen.fr' });

    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ prenom: 'Augusta', nom: 'Lovelace', email: 'augusta@isen.fr' });
    expect(await count()).toBe(1);
  });

  it("ne remplace pas une valeur connue par un claim absent du jeton", async () => {
    await syncUserFromEntra(client, identity);
    const user = await syncUserFromEntra(client, { tenantId: TENANT_ID, objectId: OID });

    expect(user).toMatchObject({ prenom: 'Ada', nom: 'Lovelace', email: 'ada@isen.fr' });
  });

  it('crée un compte même sans given_name / family_name / email (repli sur « name »)', async () => {
    const user = await syncUserFromEntra(client, { tenantId: TENANT_ID, objectId: OID, displayName: 'Ada Lovelace' });

    expect(user).toMatchObject({ prenom: 'Ada Lovelace', nom: '', email: null });
  });

  it('refuse un compte suspendu', async () => {
    await syncUserFromEntra(client, identity);
    await client.query("UPDATE utilisateurs SET etat_compte = 'suspendu' WHERE entra_object_id = $1", [OID]);

    await expect(syncUserFromEntra(client, identity)).rejects.toBeInstanceOf(AccountSuspendedError);
  });
});
