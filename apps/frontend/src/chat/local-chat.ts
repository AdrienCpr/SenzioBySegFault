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
  online: boolean | null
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
  contacts: Member[]
  conversations: Conversation[]
  messages: Message[]
}

export const accents: { value: Accent; label: string }[] = [
  { value: 'violet', label: 'Violet' },
  { value: 'ocean', label: 'Océan' },
  { value: 'rose', label: 'Rose' },
  { value: 'menthe', label: 'Menthe' },
]

export const emojis = ['👍', '❤️', '🎉', '🚀', '👀', '😊']

export function createLocalChat(identity: Identity) {
  const profileKey = `senzio:profile:v1:${identity.id}`
  const legacyChatKey = `senzio:chat:v1:${identity.id}`
  const defaults: Profile = {
    name: identity.name, bio: '', avatar: null, accent: 'violet', textSize: 'medium', presenceVisibility: 'all',
  }

  return {
    load(): ChatData {
      let savedProfile: Partial<Profile> | undefined
      try {
        const value = localStorage.getItem(profileKey)
        // Seul le profil de la maquette est repris, car ses salons n'ont pas d'identifiant serveur.
        const legacy = value === null ? localStorage.getItem(legacyChatKey) : null
        savedProfile = value ? JSON.parse(value) as Partial<Profile>
          : legacy ? (JSON.parse(legacy) as { profile?: Partial<Profile> } | null)?.profile : undefined
      } catch {
        // Le profil par défaut reste disponible si le stockage du navigateur échoue.
      }
      // TODO CHAT-01 : charger les contacts, conversations et l'historique depuis le serveur.
      return { profile: { ...defaults, ...savedProfile }, contacts: [], conversations: [], messages: [] }
    },
    saveProfile(profile: Profile): boolean {
      // TODO : enregistrer les modifications du profil et les préférences via REST.
      try {
        localStorage.setItem(profileKey, JSON.stringify(profile))
        return true
      } catch {
        return false
      }
    },
  }
}

export function sortMessages(messages: Message[]) {
  return [...messages].sort((a, b) => a.sentAt - b.sentAt || a.id.localeCompare(b.id))
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toLocaleUpperCase('fr') || 'SZ'
}
