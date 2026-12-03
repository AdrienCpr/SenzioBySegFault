// [AUTH-03] Contrôle d'accès aux conversations et aux messages.
//
// Règles (docs/architecture/mcd-v1.md, « Accès et lecture ») :
// - une conversation privée est accessible à ses deux participants ;
// - un groupe est accessible à ses membres dont l'adhésion est ouverte (sortie_le IS NULL) ;
// - dans un groupe, l'historique visible commence à la dernière entrée du membre ;
// - un compte suspendu n'a accès à rien, et un administrateur de la plateforme
//   n'a aucun accès particulier aux conversations dont il n'est pas membre.
//
// Les fonctions renvoient `null` quand l'accès est refusé, sans distinguer « n'existe pas »
// et « pas le droit » : l'API répond 404 dans les deux cas, pour ne rien révéler.

import { isUuid, type Queryable } from '../../shared/index.js';

export type ConversationType = 'privee' | 'groupe';
export type GroupRole = 'proprietaire' | 'admin' | 'membre';

export interface ConversationAccess {
  conversationId: string;
  type: ConversationType;
  /** Rôle dans le groupe ; `null` pour une conversation privée. */
  role: GroupRole | null;
  /**
   * Premier instant visible de l'historique : date de la dernière entrée dans le groupe.
   * `null` pour une conversation privée (tout l'historique est visible).
   * Les requêtes d'historique doivent filtrer `envoye_le >= visibleFrom`.
   */
  visibleFrom: Date | null;
  archived: boolean;
}

export interface VisibleMessage {
  messageId: string;
  conversationId: string;
  sentAt: Date;
  retracted: boolean;
}

/**
 * Droits de `userId` sur la conversation, ou `null` s'il n'y a pas accès
 * (conversation inconnue, pas dans la paire, plus membre, compte suspendu…).
 */
export async function getConversationAccess(
  db: Queryable,
  userId: string,
  conversationId: string,
): Promise<ConversationAccess | null> {
  if (!isUuid(userId) || !isUuid(conversationId)) return null;

  const { rows } = await db.query<{
    type: ConversationType;
    role: GroupRole | null;
    entree_le: Date | null;
    archivee_le: Date | null;
  }>(
    `SELECT c.type, a.role, a.entree_le, c.archivee_le
       FROM conversations c
       JOIN utilisateurs u ON u.id = $1::uuid AND u.etat_compte = 'actif'
       LEFT JOIN adhesions a
              ON a.conversation_id = c.id
             AND a.utilisateur_id = $1::uuid
             AND a.sortie_le IS NULL
      WHERE c.id = $2::uuid
        AND (
              (c.type = 'privee' AND $1::uuid IN (c.participant_1_id, c.participant_2_id))
           OR (c.type = 'groupe' AND a.id IS NOT NULL)
            )`,
    [userId, conversationId],
  );

  const row = rows[0];
  if (!row) return null;
  return {
    conversationId,
    type: row.type,
    role: row.type === 'groupe' ? row.role : null,
    visibleFrom: row.type === 'groupe' ? row.entree_le : null,
    archived: row.archivee_le !== null,
  };
}

/** Lire une conversation : il suffit d'y avoir accès. */
export function canRead(access: ConversationAccess | null): access is ConversationAccess {
  return access !== null;
}

/** Publier (message, réaction, pièce jointe) : accès, et conversation non archivée. */
export function canPost(access: ConversationAccess | null): access is ConversationAccess {
  return access !== null && !access.archived;
}

/** Gérer un groupe (renommer, ajouter ou retirer des membres) : propriétaire ou admin du groupe. */
export function canManageGroup(access: ConversationAccess | null): access is ConversationAccess {
  return access !== null && (access.role === 'proprietaire' || access.role === 'admin');
}

/** Transférer la propriété d'un groupe : propriétaire uniquement. */
export function isGroupOwner(access: ConversationAccess | null): access is ConversationAccess {
  return access !== null && access.role === 'proprietaire';
}

/**
 * Le message si `userId` peut le voir, sinon `null`.
 * Sert à valider un curseur de pagination, une réponse (`repond_a_id`) ou un repère de lecture :
 * le message doit appartenir à une conversation accessible et, dans un groupe,
 * avoir été envoyé depuis la dernière entrée du membre.
 * Un message retiré reste visible (il garde sa position) : `retracted` l'indique.
 */
export async function getVisibleMessage(
  db: Queryable,
  userId: string,
  messageId: string,
): Promise<VisibleMessage | null> {
  if (!isUuid(userId) || !isUuid(messageId)) return null;

  const { rows } = await db.query<{
    conversation_id: string;
    envoye_le: Date;
    retire_le: Date | null;
  }>(
    `SELECT m.conversation_id, m.envoye_le, m.retire_le
       FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
       JOIN utilisateurs u ON u.id = $1::uuid AND u.etat_compte = 'actif'
       LEFT JOIN adhesions a
              ON a.conversation_id = c.id
             AND a.utilisateur_id = $1::uuid
             AND a.sortie_le IS NULL
      WHERE m.id = $2::uuid
        AND (
              (c.type = 'privee' AND $1::uuid IN (c.participant_1_id, c.participant_2_id))
           OR (c.type = 'groupe' AND a.id IS NOT NULL AND m.envoye_le >= a.entree_le)
            )`,
    [userId, messageId],
  );

  const row = rows[0];
  if (!row) return null;
  return {
    messageId,
    conversationId: row.conversation_id,
    sentAt: row.envoye_le,
    retracted: row.retire_le !== null,
  };
}
