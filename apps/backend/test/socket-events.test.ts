// Test d'intégration des événements Socket.IO (CHAT-02) : nécessite PostgreSQL.
//   TEST_DATABASE_URL=postgres://senzio:senzio@localhost:5432/senzio npm test
// Vrai serveur sur un port libre, vrais clients socket.io-client. Le jeton de test est l'id utilisateur.
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { io as ioClient, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import { AuthError, type Authenticate } from '../src/entrypoints/index.js';
import type { Utilisateur } from '../src/modules/identity/index.js';

const url = process.env.TEST_DATABASE_URL;

const authenticate: Authenticate = async (token) => {
  if (!token) throw new AuthError(401, 'invalid_token', 'Jeton absent.');
  return { user: { id: token } as Utilisateur };
};

type Received = Array<[string, any]>;
type TestSocket = Socket & { received: Received };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!url)('événements Socket.IO (CHAT-02)', () => {
  const pool = new pg.Pool({ connectionString: url });
  const crees: string[] = [];
  const sockets: TestSocket[] = [];
  let app: FastifyInstance;
  let baseUrl: string;

  beforeAll(async () => {
    const client = await pool.connect();
    try {
      await migrate(client);
    } finally {
      client.release();
    }
    app = buildApp({ db: pool, authenticate, rateLimit: { max: 10_000, timeWindow: '1 minute' } });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await app.close();
    const convs = `SELECT id FROM conversations WHERE creee_par_id = ANY($1::uuid[])`;
    await pool.query(`DELETE FROM messages WHERE conversation_id IN (${convs})`, [crees]);
    await pool.query(`DELETE FROM adhesions WHERE conversation_id IN (${convs})`, [crees]);
    await pool.query(`DELETE FROM conversations WHERE creee_par_id = ANY($1::uuid[])`, [crees]);
    await pool.query(`DELETE FROM utilisateurs WHERE id = ANY($1::uuid[])`, [crees]);
    await pool.end();
  });

  async function utilisateur(prenom: string): Promise<string> {
    const { rows } = await pool.query(
      `INSERT INTO utilisateurs (entra_tenant_id, entra_object_id, prenom, nom)
       VALUES (gen_random_uuid(), gen_random_uuid(), $1, 'Test') RETURNING id`,
      [prenom],
    );
    crees.push(rows[0].id);
    return rows[0].id;
  }

  async function creer(userId: string, corps: object): Promise<{ id: string }> {
    const reponse = await app.inject({
      method: 'POST',
      url: '/api/v1/conversations',
      headers: { authorization: `Bearer ${userId}` },
      payload: corps,
    });
    return reponse.json();
  }

  function connecter(token?: string): Promise<TestSocket> {
    const socket = ioClient(baseUrl, {
      auth: token ? { token } : {},
      transports: ['websocket'],
      reconnection: false,
    }) as TestSocket;
    socket.received = [];
    socket.onAny((event: string, data: unknown) => socket.received.push([event, data]));
    sockets.push(socket);
    return new Promise((resolve, reject) => {
      socket.on('connect', () => resolve(socket));
      socket.on('connect_error', reject);
    });
  }

  const emettre = (socket: TestSocket, event: string, data: unknown) =>
    socket.timeout(3000).emitWithAck(event, data);

  const recu = (socket: TestSocket, event: string, predicat: (data: any) => boolean = () => true) =>
    socket.received.some(([e, d]) => e === event && predicat(d));

  async function attendre(socket: TestSocket, event: string, predicat: (data: any) => boolean = () => true) {
    for (let i = 0; i < 100 && !recu(socket, event, predicat); i++) await sleep(20);
    return recu(socket, event, predicat);
  }

  it('refuse une connexion sans jeton', async () => {
    await expect(connecter()).rejects.toMatchObject({ data: { statusCode: 401 } });
  });

  it('envoie un message, le diffuse aux membres et pas aux autres, sans doublon au renvoi', async () => {
    const alice = await utilisateur('Alice');
    const bob = await utilisateur('Bob');
    const dave = await utilisateur('Dave');
    const conv = await creer(alice, { type: 'privee', participant_id: bob });
    const [sa, sb, sd] = [await connecter(alice), await connecter(bob), await connecter(dave)];

    const idEnvoi = crypto.randomUUID();
    const ack = await emettre(sa, 'send_message', { conversation_id: conv.id, id_envoi_client: idEnvoi, texte: 'Salut' });
    expect(ack).toMatchObject({
      ok: true,
      message: { conversation_id: conv.id, auteur_id: alice, id_envoi_client: idEnvoi, texte: 'Salut' },
    });
    // id_envoi_client est diffusé : l'expéditeur retrouve sa copie en attente même sans accusé.
    expect(await attendre(sb, 'new_message', (m) => m.id === ack.message.id && m.id_envoi_client === idEnvoi)).toBe(true);

    const renvoi = await emettre(sa, 'send_message', { conversation_id: conv.id, id_envoi_client: idEnvoi, texte: 'Salut' });
    expect(renvoi.message.id).toBe(ack.message.id);
    await sleep(200);
    expect(sb.received.filter(([e]) => e === 'new_message')).toHaveLength(1);
    expect(recu(sd, 'new_message')).toBe(false);

    const intrus = await emettre(sd, 'send_message', { conversation_id: conv.id, id_envoi_client: crypto.randomUUID(), texte: 'x' });
    expect(intrus).toEqual({ ok: false, error: expect.objectContaining({ code: 'not_found' }) });
  });

  it('valide le contenu, la réponse et refuse une conversation archivée', async () => {
    const alice = await utilisateur('Alice');
    const bob = await utilisateur('Bob');
    const conv = await creer(alice, { type: 'privee', participant_id: bob });
    const groupe = await creer(alice, { type: 'groupe', titre: 'G' });
    const sa = await connecter(alice);
    const envoyer = (corps: object) =>
      emettre(sa, 'send_message', { conversation_id: conv.id, id_envoi_client: crypto.randomUUID(), ...corps });

    expect((await envoyer({ texte: '   ' })).error.code).toBe('invalid_message');
    expect((await envoyer({ texte: 42 })).error.code).toBe('invalid_payload');
    const autre = await emettre(sa, 'send_message', { conversation_id: groupe.id, id_envoi_client: crypto.randomUUID(), texte: 'G' });
    expect((await envoyer({ texte: 'x', repond_a_id: autre.message.id })).error.code).toBe('invalid_reply');

    await pool.query(`UPDATE conversations SET archivee_le = now() WHERE id = $1`, [conv.id]);
    expect((await envoyer({ texte: 'x' })).error.code).toBe('conversation_archived');
  });

  it('relaie typing aux autres sockets du salon rejoint, et seulement après join_room', async () => {
    const alice = await utilisateur('Alice');
    const bob = await utilisateur('Bob');
    const dave = await utilisateur('Dave');
    const conv = await creer(alice, { type: 'privee', participant_id: bob });
    const [sa, sb, sd] = [await connecter(alice), await connecter(bob), await connecter(dave)];

    expect((await emettre(sd, 'join_room', { conversation_id: conv.id })).error.code).toBe('not_found');
    expect((await emettre(sb, 'typing', { conversation_id: conv.id, typing: true })).error.code).toBe('not_found');

    expect(await emettre(sa, 'join_room', { conversation_id: conv.id })).toEqual({ ok: true });
    expect(await emettre(sb, 'join_room', { conversation_id: conv.id })).toEqual({ ok: true });
    expect(await emettre(sb, 'typing', { conversation_id: conv.id, typing: true })).toEqual({ ok: true });
    expect(await attendre(sa, 'typing', (d) => d.user_id === bob && d.typing === true)).toBe(true);
    expect(recu(sb, 'typing')).toBe(false);

    sb.disconnect();
    expect(await attendre(sa, 'typing', (d) => d.user_id === bob && d.typing === false)).toBe(true);
  });

  it('annonce user_status aux contacts seulement, en tenant compte de plusieurs onglets', async () => {
    const alice = await utilisateur('Alice');
    const bob = await utilisateur('Bob');
    const dave = await utilisateur('Dave');
    await creer(alice, { type: 'groupe', titre: 'Promo', member_ids: [bob] });

    const sa = await connecter(alice);
    const sd = await connecter(dave);
    const sb = await connecter(bob);
    expect(await attendre(sa, 'user_status', (d) => d.user_id === bob && d.online)).toBe(true);
    expect(await attendre(sb, 'user_status', (d) => d.user_id === alice && d.online)).toBe(true);

    const sb2 = await connecter(bob);
    sb2.disconnect();
    await sleep(200);
    expect(recu(sa, 'user_status', (d) => d.user_id === bob && !d.online)).toBe(false);

    sb.disconnect();
    expect(await attendre(sa, 'user_status', (d) => d.user_id === bob && !d.online)).toBe(true);
    expect(recu(sd, 'user_status')).toBe(false);
  });
});
