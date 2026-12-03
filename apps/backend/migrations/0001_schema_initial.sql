-- [DB-01] Schéma initial de Senzio, traduit du MCD V1 (docs/architecture/mcd-v1.md).
-- Les noms des tables, des colonnes et des valeurs reprennent ceux du MCD.
--
-- Règle générale : les comptes ne sont jamais supprimés (ils sont suspendus), les conversations
-- sont archivées et les messages retirés. Les clés étrangères vers utilisateurs sont donc en
-- NO ACTION ; les données qui n'existent que par leur parent (adhésions, réactions, mentions,
-- appels…) suivent la suppression du parent en CASCADE.
--
-- Les listes de valeurs sont des colonnes text + CHECK (plus simples à faire évoluer qu'un type ENUM).
-- gen_random_uuid() est natif depuis PostgreSQL 13 : pas besoin de l'extension pgcrypto.

-- ---------------------------------------------------------------------------------------------
-- Utilisateur
-- ---------------------------------------------------------------------------------------------
CREATE TABLE utilisateurs (
    id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entra_tenant_id    uuid        NOT NULL,                   -- claim « tid » du jeton Entra ID
    entra_object_id    uuid        NOT NULL,                   -- claim « oid » du jeton Entra ID
    prenom             text        NOT NULL,
    nom                text        NOT NULL,
    email              text,
    role_plateforme    text        NOT NULL DEFAULT 'membre',
    etat_compte        text        NOT NULL DEFAULT 'actif',
    type_profil        text,                                   -- affichage : étudiant, enseignant…
    avatar_fichier_id  uuid,                                   -- clé étrangère ajoutée après la table fichiers
    cree_le            timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT utilisateurs_identite_entra_unique UNIQUE (entra_tenant_id, entra_object_id),
    CONSTRAINT utilisateurs_role_plateforme_check CHECK (role_plateforme IN ('membre', 'administrateur')),
    CONSTRAINT utilisateurs_etat_compte_check CHECK (etat_compte IN ('actif', 'suspendu'))
);

-- ---------------------------------------------------------------------------------------------
-- Conversation : privée (paire ordonnée de deux utilisateurs) ou groupe (titre + adhésions)
-- ---------------------------------------------------------------------------------------------
CREATE TABLE conversations (
    id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    type               text        NOT NULL,
    titre              text,
    creee_par_id       uuid        NOT NULL REFERENCES utilisateurs (id),
    participant_1_id   uuid        REFERENCES utilisateurs (id),
    participant_2_id   uuid        REFERENCES utilisateurs (id),
    creee_le           timestamptz NOT NULL DEFAULT now(),
    archivee_le        timestamptz,

    CONSTRAINT conversations_type_check CHECK (type IN ('privee', 'groupe')),
    -- Privée : paire ordonnée (participant_1_id < participant_2_id), donc deux personnes
    -- distinctes, pas de titre, et le créateur fait partie de la paire.
    -- Groupe : titre non vide et pas de paire.
    CONSTRAINT conversations_forme_check CHECK (
        (type = 'privee'
            AND titre IS NULL
            AND participant_1_id IS NOT NULL
            AND participant_2_id IS NOT NULL
            AND participant_1_id < participant_2_id
            AND creee_par_id IN (participant_1_id, participant_2_id))
        OR
        (type = 'groupe'
            AND titre IS NOT NULL
            AND btrim(titre) <> ''
            AND participant_1_id IS NULL
            AND participant_2_id IS NULL)
    ),
    CONSTRAINT conversations_archivage_check CHECK (archivee_le IS NULL OR archivee_le >= creee_le),
    -- Une seule conversation privée par paire, même archivée (les groupes ont des NULL : non concernés).
    CONSTRAINT conversations_paire_privee_unique UNIQUE (participant_1_id, participant_2_id),
    -- Cible des clés étrangères composites qui imposent le type de conversation (adhésions et appels).
    CONSTRAINT conversations_id_type_unique UNIQUE (id, type)
);

CREATE INDEX conversations_participant_2_idx ON conversations (participant_2_id);

-- ---------------------------------------------------------------------------------------------
-- Adhésion : appartenance à un groupe, avec historique (une ligne par période)
-- ---------------------------------------------------------------------------------------------
CREATE TABLE adhesions (
    id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id    uuid        NOT NULL,
    -- Colonne technique fixée à 'groupe' : avec la clé étrangère composite,
    -- une adhésion ne peut viser qu'un groupe.
    type_conversation  text        NOT NULL DEFAULT 'groupe',
    utilisateur_id     uuid        NOT NULL REFERENCES utilisateurs (id),
    role               text        NOT NULL DEFAULT 'membre',
    entree_le          timestamptz NOT NULL DEFAULT now(),
    sortie_le          timestamptz,

    CONSTRAINT adhesions_conversation_fkey
        FOREIGN KEY (conversation_id, type_conversation)
        REFERENCES conversations (id, type) ON DELETE CASCADE,
    CONSTRAINT adhesions_groupe_seulement_check CHECK (type_conversation = 'groupe'),
    CONSTRAINT adhesions_role_check CHECK (role IN ('proprietaire', 'admin', 'membre')),
    CONSTRAINT adhesions_periode_check CHECK (sortie_le IS NULL OR sortie_le >= entree_le)
);

-- Une seule adhésion ouverte par utilisateur et par groupe.
CREATE UNIQUE INDEX adhesions_ouverte_unique
    ON adhesions (conversation_id, utilisateur_id) WHERE sortie_le IS NULL;
-- Au plus un propriétaire actif par groupe (le « au moins un » est garanti par l'API,
-- qui verrouille le groupe pendant les transferts et les départs).
CREATE UNIQUE INDEX adhesions_proprietaire_unique
    ON adhesions (conversation_id) WHERE role = 'proprietaire' AND sortie_le IS NULL;
-- « Mes groupes » : adhésions ouvertes d'un utilisateur.
CREATE INDEX adhesions_utilisateur_ouverte_idx
    ON adhesions (utilisateur_id) WHERE sortie_le IS NULL;

-- ---------------------------------------------------------------------------------------------
-- Message
-- ---------------------------------------------------------------------------------------------
CREATE TABLE messages (
    id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id    uuid        NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    auteur_id          uuid        NOT NULL REFERENCES utilisateurs (id),
    repond_a_id        uuid,
    texte              text,                                   -- NULL si le message n'est qu'une pièce jointe
    id_envoi_client    uuid        NOT NULL,                   -- identifiant d'envoi généré par le navigateur
    envoye_le          timestamptz NOT NULL DEFAULT now(),
    modifie_le         timestamptz,
    retire_le          timestamptz,

    -- Cibles des clés étrangères composites (réponse, repère de lecture, pièce jointe du même auteur).
    CONSTRAINT messages_conversation_id_unique UNIQUE (conversation_id, id),
    CONSTRAINT messages_id_auteur_unique UNIQUE (id, auteur_id),
    -- Renvoi après coupure : le même identifiant d'envoi ne crée pas de doublon.
    CONSTRAINT messages_envoi_client_unique UNIQUE (auteur_id, id_envoi_client),
    -- La réponse vise un message de la même conversation.
    CONSTRAINT messages_repond_a_fkey
        FOREIGN KEY (conversation_id, repond_a_id)
        REFERENCES messages (conversation_id, id),
    CONSTRAINT messages_repond_a_soi_check CHECK (repond_a_id <> id),
    CONSTRAINT messages_texte_check CHECK (texte IS NULL OR btrim(texte) <> ''),
    CONSTRAINT messages_modification_check CHECK (modifie_le IS NULL OR modifie_le >= envoye_le),
    CONSTRAINT messages_retrait_check CHECK (retire_le IS NULL OR retire_le >= envoye_le)
);

-- Historique paginé d'une conversation (du plus récent au plus ancien).
CREATE INDEX messages_conversation_envoi_idx ON messages (conversation_id, envoye_le DESC, id DESC);
CREATE INDEX messages_repond_a_idx ON messages (repond_a_id) WHERE repond_a_id IS NOT NULL;

-- ---------------------------------------------------------------------------------------------
-- Suivi de conversation : dernier message lu et notifications, un par utilisateur et conversation
-- ---------------------------------------------------------------------------------------------
CREATE TABLE suivis_conversation (
    conversation_id        uuid    NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    utilisateur_id         uuid    NOT NULL REFERENCES utilisateurs (id),
    dernier_message_lu_id  uuid,
    notifications_actives  boolean NOT NULL DEFAULT true,

    PRIMARY KEY (conversation_id, utilisateur_id),
    -- Le repère de lecture appartient à la même conversation.
    CONSTRAINT suivis_conversation_dernier_lu_fkey
        FOREIGN KEY (conversation_id, dernier_message_lu_id)
        REFERENCES messages (conversation_id, id)
);

CREATE INDEX suivis_conversation_utilisateur_idx ON suivis_conversation (utilisateur_id);

-- ---------------------------------------------------------------------------------------------
-- Réaction : plusieurs emojis différents par personne et par message
-- ---------------------------------------------------------------------------------------------
CREATE TABLE reactions (
    id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id         uuid        NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    utilisateur_id     uuid        NOT NULL REFERENCES utilisateurs (id),
    emoji              text        NOT NULL,
    ajoutee_le         timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT reactions_unique UNIQUE (message_id, utilisateur_id, emoji),
    CONSTRAINT reactions_emoji_check CHECK (char_length(emoji) BETWEEN 1 AND 32)
);

-- ---------------------------------------------------------------------------------------------
-- Mention : une personne est mentionnée au plus une fois par message
-- ---------------------------------------------------------------------------------------------
CREATE TABLE mentions (
    message_id         uuid NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    utilisateur_id     uuid NOT NULL REFERENCES utilisateurs (id),

    PRIMARY KEY (message_id, utilisateur_id)
);

CREATE INDEX mentions_utilisateur_idx ON mentions (utilisateur_id);

-- ---------------------------------------------------------------------------------------------
-- Fichier : pièce jointe d'un message ou photo de profil (octets dans Cloud Storage / MinIO)
-- ---------------------------------------------------------------------------------------------
CREATE TABLE fichiers (
    id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    televerse_par_id   uuid        NOT NULL REFERENCES utilisateurs (id),
    message_id         uuid,
    usage              text        NOT NULL,
    etat               text        NOT NULL DEFAULT 'en_attente',
    cle_objet          text        NOT NULL,
    nom_original       text        NOT NULL,
    type_mime          text,
    taille_octets      bigint,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    televerse_le       timestamptz,
    valide_le          timestamptz,

    CONSTRAINT fichiers_cle_objet_unique UNIQUE (cle_objet),
    -- Cible de la clé étrangère composite de l'avatar (le fichier doit appartenir au profil).
    CONSTRAINT fichiers_id_televerseur_unique UNIQUE (id, televerse_par_id),
    -- Une pièce jointe est rattachée à un message écrit par la personne qui l'a téléversée.
    -- Pas de CASCADE : supprimer la ligne laisserait l'objet orphelin dans le bucket.
    CONSTRAINT fichiers_message_fkey
        FOREIGN KEY (message_id, televerse_par_id)
        REFERENCES messages (id, auteur_id),
    CONSTRAINT fichiers_usage_check CHECK (usage IN ('avatar', 'piece_jointe')),
    CONSTRAINT fichiers_etat_check CHECK (etat IN ('en_attente', 'valide', 'refuse', 'retire')),
    CONSTRAINT fichiers_taille_check CHECK (taille_octets IS NULL OR taille_octets >= 0),
    -- Seule une pièce jointe se rattache à un message, et seulement après validation :
    -- une pièce jointe retirée reste liée à son message, mais elle a forcément été validée avant.
    CONSTRAINT fichiers_piece_jointe_check CHECK (
        message_id IS NULL
        OR (usage = 'piece_jointe' AND etat IN ('valide', 'retire') AND valide_le IS NOT NULL)
    ),
    CONSTRAINT fichiers_validation_check CHECK (etat <> 'valide' OR valide_le IS NOT NULL)
);

CREATE INDEX fichiers_message_idx ON fichiers (message_id) WHERE message_id IS NOT NULL;
CREATE INDEX fichiers_televerse_par_idx ON fichiers (televerse_par_id);

-- Avatar courant : un fichier téléversé par le propriétaire du profil.
-- (Usage « avatar » et état « valide » sont vérifiés par l'API au moment du choix.)
ALTER TABLE utilisateurs
    ADD CONSTRAINT utilisateurs_avatar_fichier_fkey
        FOREIGN KEY (avatar_fichier_id, id)
        REFERENCES fichiers (id, televerse_par_id);

-- ---------------------------------------------------------------------------------------------
-- Appel : tentative d'appel dans une conversation privée
-- ---------------------------------------------------------------------------------------------
CREATE TABLE appels (
    id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id    uuid        NOT NULL,
    -- Colonne technique fixée à 'privee' : avec la clé étrangère composite,
    -- un appel ne vise qu'une conversation privée.
    type_conversation  text        NOT NULL DEFAULT 'privee',
    initiateur_id      uuid        NOT NULL REFERENCES utilisateurs (id),
    type_media         text        NOT NULL,
    lance_le           timestamptz NOT NULL DEFAULT now(),     -- lancement (ça sonne)
    demarre_le         timestamptz,                            -- décroché ; reste NULL si manqué
    termine_le         timestamptz,
    issue              text,                                   -- renseignée à la clôture

    CONSTRAINT appels_conversation_fkey
        FOREIGN KEY (conversation_id, type_conversation)
        REFERENCES conversations (id, type) ON DELETE CASCADE,
    CONSTRAINT appels_privee_seulement_check CHECK (type_conversation = 'privee'),
    CONSTRAINT appels_type_media_check CHECK (type_media IN ('audio', 'video')),
    CONSTRAINT appels_issue_check
        CHECK (issue IN ('abouti', 'refuse', 'manque', 'annule', 'interrompu')),
    CONSTRAINT appels_demarrage_check CHECK (demarre_le IS NULL OR demarre_le >= lance_le),
    CONSTRAINT appels_fin_check CHECK (termine_le IS NULL OR termine_le >= lance_le),
    -- Un appel peut se terminer sans avoir été décroché ; s'il l'a été, la fin vient après le décroché.
    CONSTRAINT appels_fin_apres_demarrage_check
        CHECK (termine_le IS NULL OR demarre_le IS NULL OR termine_le >= demarre_le),
    -- L'issue et l'heure de fin sont posées ensemble, à la clôture.
    CONSTRAINT appels_cloture_check CHECK ((termine_le IS NULL) = (issue IS NULL)),
    -- Un appel abouti a été décroché ; un appel refusé, manqué ou annulé ne l'a pas été.
    CONSTRAINT appels_issue_demarrage_check CHECK (
        issue IS NULL
        OR (issue = 'abouti' AND demarre_le IS NOT NULL)
        OR (issue IN ('refuse', 'manque', 'annule') AND demarre_le IS NULL)
        OR issue = 'interrompu'
    )
);

CREATE INDEX appels_conversation_lancement_idx ON appels (conversation_id, lance_le DESC);

-- ---------------------------------------------------------------------------------------------
-- Métriques QoS WebRTC (hors MCD V1) : mesures getStats() remontées par chaque participant,
-- lues par le worker QoS.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE metriques_qos_appel (
    id                 bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    appel_id           uuid        NOT NULL REFERENCES appels (id) ON DELETE CASCADE,
    utilisateur_id     uuid        NOT NULL REFERENCES utilisateurs (id),
    mesuree_le         timestamptz NOT NULL DEFAULT now(),
    via_relais_turn    boolean     NOT NULL,                   -- relais coturn ou pair-à-pair
    rtt_ms             real,                                   -- temps aller-retour
    gigue_ms           real,
    perte_paquets_pct  real,
    debit_kbps         integer,

    CONSTRAINT metriques_qos_appel_rtt_check CHECK (rtt_ms IS NULL OR rtt_ms >= 0),
    CONSTRAINT metriques_qos_appel_gigue_check CHECK (gigue_ms IS NULL OR gigue_ms >= 0),
    CONSTRAINT metriques_qos_appel_perte_check
        CHECK (perte_paquets_pct IS NULL OR perte_paquets_pct BETWEEN 0 AND 100),
    CONSTRAINT metriques_qos_appel_debit_check CHECK (debit_kbps IS NULL OR debit_kbps >= 0)
);

CREATE INDEX metriques_qos_appel_appel_mesure_idx ON metriques_qos_appel (appel_id, mesuree_le);
