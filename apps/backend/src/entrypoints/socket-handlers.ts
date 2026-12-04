// [CHAT-02] Événements Socket.IO temps réel. Contrat : docs/API/senzio-socketio.md.
//
// Client → serveur (dernier argument : callback d'accusé de réception, facultatif)
//   join_room    { conversation_id }                                     → { ok: true }
//   leave_room   { conversation_id }                                     → { ok: true }
//   send_message { conversation_id, id_envoi_client, texte, repond_a_id? } → { ok: true, message }
//   typing       { conversation_id, typing }                             → { ok: true }
//   En cas d'erreur : { ok: false, error: { code, message } }.
//
// Serveur → client
//   new_message  Message (même format que l'API REST), à tous les membres connectés de la conversation
//   typing       { conversation_id, user_id, typing }, aux autres sockets du salon
//   user_status  { user_id, online }, aux contacts (personnes qui partagent une conversation)
//
// Le socket est déjà authentifié (socket-auth.ts) : socket.data.auth.user.id est l'utilisateur.

import type { Server, Socket } from 'socket.io';
import { PresenceTracker } from '../modules/realtime/index.js';
import {
  ConversationError,
  getContactIds,
  getConversationAccess,
  getConversationMemberIds,
  sendMessage,
} from '../modules/rooms/index.js';
import { getPool, isUuid, type ConnectionSource } from '../shared/index.js';

export interface SocketHandlersOptions {
  /** Pool PostgreSQL. Par défaut le pool partagé (DATABASE_URL). */
  db?: ConnectionSource;
  /** Événements autorisés par socket et par fenêtre de 10 secondes (défaut : 100). */
  maxEventsPer10s?: number;
  /** Journal des erreurs inattendues (par défaut console.error). */
  logError?: (err: unknown) => void;
}

type Ack = (response: { ok: true; [key: string]: unknown } | { ok: false; error: { code: string; message: string } }) => void;

/** Salon personnel d'un utilisateur : toutes ses connexions (onglets, appareils). */
export const userRoom = (userId: string) => `user:${userId}`;
/** Salon d'une conversation ouverte à l'écran (indicateur « en train d'écrire »). */
export const conversationRoom = (conversationId: string) => `conversation:${conversationId}`;

/** Données d'entrée invalides : refusées avec le code `invalid_payload`. */
class PayloadError extends Error {}

function payloadObject(payload: unknown): Record<string, unknown> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new PayloadError('Données attendues : un objet JSON.');
  }
  return payload as Record<string, unknown>;
}

function uuidField(payload: Record<string, unknown>, name: string): string {
  const value = payload[name];
  if (!isUuid(value)) throw new PayloadError(`${name} doit être un UUID.`);
  return value.toLowerCase();
}

export function registerSocketHandlers(io: Server, options: SocketHandlersOptions = {}): PresenceTracker {
  const db = () => options.db ?? getPool();
  const maxEvents = options.maxEventsPer10s ?? 100;
  const logError = options.logError ?? ((err: unknown) => console.error(err));
  const presence = new PresenceTracker();

  /** Prévient les contacts de `userId` qu'il passe en ligne ou hors ligne. */
  async function announce(userId: string, online: boolean): Promise<void> {
    const contacts = await getContactIds(db(), userId);
    if (contacts.length > 0) {
      io.to(contacts.map(userRoom)).emit('user_status', { user_id: userId, online });
    }
  }

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.auth.user.id.toLowerCase();

    // Limite de débit par connexion : fenêtre fixe de 10 secondes.
    let windowStart = Date.now();
    let eventsInWindow = 0;
    function allowEvent(): boolean {
      const now = Date.now();
      if (now - windowStart >= 10_000) {
        windowStart = now;
        eventsInWindow = 0;
      }
      eventsInWindow += 1;
      return eventsInWindow <= maxEvents;
    }

    /**
     * Enregistre un événement client : limite de débit, validation, puis accusé de réception
     * `{ ok: true, ... }` ou `{ ok: false, error }`. Les erreurs internes ne sont pas détaillées.
     */
    function on(event: string, handle: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>) {
      socket.on(event, async (payload: unknown, ack?: unknown) => {
        const reply: Ack = typeof ack === 'function' ? (ack as Ack) : () => {};
        if (!allowEvent()) {
          reply({ ok: false, error: { code: 'rate_limited', message: 'Trop de requêtes, réessayez plus tard.' } });
          return;
        }
        try {
          reply({ ok: true, ...(await handle(payloadObject(payload))) });
        } catch (err) {
          if (err instanceof PayloadError) {
            reply({ ok: false, error: { code: 'invalid_payload', message: err.message } });
          } else if (err instanceof ConversationError) {
            reply({ ok: false, error: { code: err.code, message: err.message } });
          } else {
            logError(err);
            reply({ ok: false, error: { code: 'internal_error', message: 'Erreur interne.' } });
          }
        }
      });
    }

    // Les handlers sont enregistrés tout de suite : un événement envoyé juste après la connexion
    // n'est pas perdu pendant le calcul de la présence.
    on('join_room', async (payload) => {
      const conversationId = uuidField(payload, 'conversation_id');
      if (!(await getConversationAccess(db(), userId, conversationId))) {
        throw new ConversationError('not_found', 'Conversation introuvable');
      }
      await socket.join(conversationRoom(conversationId));
      return {};
    });

    on('leave_room', async (payload) => {
      await socket.leave(conversationRoom(uuidField(payload, 'conversation_id')));
      return {};
    });

    on('send_message', async (payload) => {
      const conversationId = uuidField(payload, 'conversation_id');
      const sendId = uuidField(payload, 'id_envoi_client');
      if (typeof payload.texte !== 'string') throw new PayloadError('texte doit être une chaîne.');
      const reply = payload.repond_a_id;
      if (reply !== undefined && reply !== null && !isUuid(reply)) {
        throw new PayloadError('repond_a_id doit être un UUID ou null.');
      }

      const { created, message } = await sendMessage(db(), userId, {
        conversation_id: conversationId,
        id_envoi_client: sendId,
        texte: payload.texte,
        repond_a_id: reply ?? null,
      });

      // Diffusé une seule fois, à la première réception : un renvoi reçoit l'accusé sans rediffusion.
      // Chaque membre le reçoit sur toutes ses connexions, même sans avoir ouvert la conversation
      // (liste des conversations, non-lus). L'expéditeur aussi : le client dédoublonne par id.
      if (created) {
        const members = await getConversationMemberIds(db(), conversationId);
        if (members.length > 0) io.to(members.map(userRoom)).emit('new_message', message);
      }
      return { message };
    });

    on('typing', async (payload) => {
      const conversationId = uuidField(payload, 'conversation_id');
      if (typeof payload.typing !== 'boolean') throw new PayloadError('typing doit être un booléen.');
      // Seulement dans un salon rejoint avec join_room (accès vérifié à ce moment-là).
      const room = conversationRoom(conversationId);
      if (!socket.rooms.has(room)) throw new ConversationError('not_found', 'Conversation non rejointe');
      socket.to(room).emit('typing', { conversation_id: conversationId, user_id: userId, typing: payload.typing });
      return {};
    });

    // Fermeture d'un onglet en pleine saisie : les autres ne restent pas sur « en train d'écrire ».
    socket.on('disconnecting', () => {
      for (const room of socket.rooms) {
        if (room.startsWith('conversation:')) {
          socket.to(room).emit('typing', {
            conversation_id: room.slice('conversation:'.length),
            user_id: userId,
            typing: false,
          });
        }
      }
    });

    socket.on('disconnect', () => {
      if (presence.disconnect(userId)) announce(userId, false).catch(logError);
    });

    // Présence : salon personnel, annonce aux contacts si c'est la première connexion,
    // puis état actuel des contacts déjà en ligne pour ce nouveau socket.
    void socket.join(userRoom(userId));
    const firstConnection = presence.connect(userId);
    getContactIds(db(), userId)
      .then((contacts) => {
        // Socket déjà fermé pendant la requête : ne pas l'annoncer en ligne après coup.
        if (!socket.connected) return;
        if (firstConnection && contacts.length > 0) {
          io.to(contacts.map(userRoom)).emit('user_status', { user_id: userId, online: true });
        }
        for (const contact of contacts) {
          if (presence.isOnline(contact)) socket.emit('user_status', { user_id: contact, online: true });
        }
      })
      .catch(logError);
  });

  return presence;
}
