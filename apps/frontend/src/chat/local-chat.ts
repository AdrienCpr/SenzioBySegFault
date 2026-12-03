export type Accent = 'violet' | 'ocean' | 'rose' | 'menthe'
export type TextSize = 'small' | 'medium' | 'large'
export type PresenceVisibility = 'all' | 'conversations' | 'hidden'

export type Identity = { id: string; name: string; email: string }

export type Profile = {
  name: string
  bio: string
  avatar: string | null
  accent: Accent
  textSize: TextSize
  presenceVisibility: PresenceVisibility
}

export type Member = {
  id: string
  name: string
  subject: string
  color: string
  online: boolean
  avatar?: string | null
}

export type Conversation = {
  id: string
  title: string
  kind: 'group' | 'private'
  members: string[]
  unread: number
  createdAt: number
}

export type Message = {
  id: string
  conversationId: string
  authorId: string
  text: string
  sentAt: number
  replyTo?: string
  pending?: boolean
  reactions?: Record<string, string[]>
}

export type ChatData = {
  profile: Profile
  conversations: Conversation[]
  messages: Message[]
}

export const accents: { value: Accent; label: string }[] = [
  { value: 'violet', label: 'Violet' },
  { value: 'ocean', label: 'Océan' },
  { value: 'rose', label: 'Rose' },
  { value: 'menthe', label: 'Menthe' },
]

export const members: Member[] = [
  { id: 'lea', name: 'Léa Martin', subject: 'Cloud & infrastructure', color: '#096e90', online: true },
  { id: 'amir', name: 'Amir Rahmani', subject: 'Développement backend', color: '#853976', online: true },
  { id: 'jade', name: 'Jade Moreau', subject: 'Design & frontend', color: '#704bb6', online: false },
  { id: 'hugo', name: 'Hugo Petit', subject: 'Tests & qualité', color: '#a35c36', online: false },
]

export const emojis = ['👍', '❤️', '🎉', '🚀', '👀', '😊']

function initialData(identity: Identity): ChatData {
  const now = Date.now()
  function at(hour: number, minute: number, yesterday = false) {
    return now - (660 - hour * 60 - minute + (yesterday ? 1440 : 0)) * 60_000
  }

  const conversations: Conversation[] = [
    { id: 'equipe', title: 'Équipe Senzio', kind: 'group', members: ['me', 'lea', 'amir', 'jade'], unread: 2, createdAt: at(9, 0, true) },
    { id: 'frontend', title: 'Atelier Frontend', kind: 'group', members: ['me', 'jade', 'lea'], unread: 1, createdAt: at(8, 30) },
    { id: 'direct-lea', title: 'Léa Martin', kind: 'private', members: ['me', 'lea'], unread: 0, createdAt: at(8, 55) },
    { id: 'infra', title: 'Infra & déploiement', kind: 'group', members: ['me', 'lea', 'amir', 'hugo'], unread: 0, createdAt: at(8, 15) },
    { id: 'direct-hugo', title: 'Hugo Petit', kind: 'private', members: ['me', 'hugo'], unread: 0, createdAt: at(10, 0, true) },
  ]

  const messages: Message[] = [
    { id: 'e1', conversationId: 'equipe', authorId: 'lea', text: 'Petit point avant la démo : on vérifie le parcours de connexion demain matin ?', sentAt: at(17, 42, true) },
    { id: 'e2', conversationId: 'equipe', authorId: 'amir', text: 'Oui, je prépare les données pour qu’on puisse passer d’un salon à l’autre facilement.', sentAt: at(17, 45, true) },
    { id: 'e3', conversationId: 'equipe', authorId: 'jade', text: 'Hello ! J’ai revu les bulles et le contraste en mode sombre. La maquette est prête pour une première relecture. ✨', sentAt: at(10, 17) },
    { id: 'e4', conversationId: 'equipe', authorId: 'me', text: 'Super, je vérifie le comportement sur téléphone et tablette.', sentAt: at(10, 22), replyTo: 'e3' },
    { id: 'e5', conversationId: 'equipe', authorId: 'amir', text: 'J’ai ajouté un cas avec plusieurs messages à la suite pour vérifier le défilement.', sentAt: at(10, 25), reactions: { '👍': ['jade'] } },
    { id: 'e6', conversationId: 'equipe', authorId: 'lea', text: 'Le cluster de staging est prêt. On peut faire le point ensemble à 14 h. 🚀', sentAt: at(10, 31) },
    { id: 'f1', conversationId: 'frontend', authorId: 'jade', text: 'J’ai mis à jour les couleurs d’accent sur la maquette.', sentAt: at(10, 18) },
    { id: 'f2', conversationId: 'frontend', authorId: 'lea', text: 'Tu peux me dire ce que ça donne sur une petite largeur ?', sentAt: at(10, 28) },
    { id: 'l1', conversationId: 'direct-lea', authorId: 'lea', text: 'Dis-moi quand tu es disponible pour regarder la reco ensemble.', sentAt: at(10, 12) },
    { id: 'i1', conversationId: 'infra', authorId: 'amir', text: 'Les checks CI sont au vert. La prochaine étape est la revue.', sentAt: at(9, 54) },
    { id: 'h1', conversationId: 'direct-hugo', authorId: 'hugo', text: 'Je t’envoie mon retour sur le parcours mobile demain.', sentAt: at(16, 20, true) },
  ]

  return {
    profile: { name: identity.name, bio: '', avatar: null, accent: 'violet', textSize: 'medium', presenceVisibility: 'all' },
    conversations,
    messages,
  }
}

export function createLocalChat(identity: Identity) {
  const storageKey = `senzio:chat:v1:${identity.id}`

  return {
    load(): ChatData {
      // TODO CHAT-01 : charger les conversations et l'historique via REST avec le jeton de l'API Senzio.
      try {
        const value = localStorage.getItem(storageKey)
        const saved = value ? JSON.parse(value) as Partial<ChatData> : null
        if (saved?.profile && Array.isArray(saved.conversations) && Array.isArray(saved.messages)) {
          return {
            profile: { ...initialData(identity).profile, ...saved.profile },
            conversations: saved.conversations,
            messages: saved.messages,
          }
        }
      } catch {
        // La messagerie reste utilisable quand le stockage du navigateur est indisponible.
      }
      return initialData(identity)
    },
    save(data: ChatData): boolean {
      // TODO : connecter les modifications profil, préférences et conversations aux routes REST.
      try {
        localStorage.setItem(storageKey, JSON.stringify(data))
        return true
      } catch {
        return false
      }
    },
    async connect(): Promise<boolean> {
      // TODO CHAT-02 : authentifier Socket.IO, rejoindre les salons et rattraper les messages à la reprise.
      return navigator.onLine
    },
    async send(pending: Message[]): Promise<string[]> {
      // TODO CHAT-02 : attendre les accusés de réception et conserver message.id comme identifiant d'envoi.
      return navigator.onLine ? pending.map((message) => message.id) : []
    },
  }
}

export function sortMessages(messages: Message[]) {
  return [...messages].sort((a, b) => a.sentAt - b.sentAt || a.id.localeCompare(b.id))
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toLocaleUpperCase('fr') || 'SZ'
}
