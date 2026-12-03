import type { Conversation, FileMeta, Membership, Message, PendingMessage, UserProfile } from './local-chat.ts'

export type CreateConversation =
  | { type: 'privee'; participant_id: string }
  | { type: 'groupe'; titre: string; member_ids: string[] }

type ConversationPage = { items: Conversation[]; next_cursor: string | null }
type MessagePage = { items: Message[]; has_more: boolean }
type Collection<T> = T[] | { items: T[]; next_cursor?: string | null }
type Follow = { notifications_actives: boolean }
type Request = <T>(path: string, method?: string, data?: object, signal?: AbortSignal) => Promise<T>

export class ChatApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function createChatApi(baseUrl: URL, getAccessToken: () => Promise<string>) {
  const base = baseUrl.href.replace(/\/$/, '')
  const request: Request = async (path, method = 'GET', data, signal) => {
    const token = await getAccessToken()
    const form = data instanceof FormData
    const response = await fetch(base + path, {
      method, signal, redirect: 'error', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(data && !form && { 'Content-Type': 'application/json' }) },
      body: form ? data : data ? JSON.stringify(data) : undefined,
    })
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { message?: string } | null
      throw new ChatApiError(response.status, error?.message ?? `Le serveur a répondu ${response.status}.`)
    }
    const body = await response.text()
    return body ? JSON.parse(body) : undefined
  }

  const roomPath = (id: string) => `/conversations/${encodeURIComponent(id)}`
  const memberPath = (id: string, user: string) => `${roomPath(id)}/members/${encodeURIComponent(user)}`
  const filePath = (id: string) => `/files/${encodeURIComponent(id)}`

  async function collect<T>(path: string, signal?: AbortSignal): Promise<T[]> {
    const items: T[] = []
    let after: string | null = null
    const seen = new Set<string>()
    do {
      const page: Collection<T> = await request<Collection<T>>(
        `${path}?limit=100${after ? '&after=' + encodeURIComponent(after) : ''}`, 'GET', undefined, signal,
      )
      if (Array.isArray(page)) return [...items, ...page]
      items.push(...page.items)
      after = page.next_cursor ?? null
      if (after && seen.has(after)) throw new Error('Le serveur a renvoyé un curseur déjà utilisé.')
      if (after) seen.add(after)
    } while (after)
    return items
  }

  return {
    currentUser: (signal?: AbortSignal) => request<UserProfile>('/me', 'GET', undefined, signal),
    contacts: (signal?: AbortSignal) => collect<UserProfile>('/users', signal),
    conversations: (cursor?: string | null, signal?: AbortSignal) => request<ConversationPage>(
      '/conversations' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), 'GET', undefined, signal,
    ),
    messages: (id: string, options: { before?: string; after?: string } = {}, signal?: AbortSignal) => {
      const search = new URLSearchParams(options).toString()
      return request<MessagePage>(roomPath(id) + '/messages' + (search ? '?' + search : ''), 'GET', undefined, signal)
    },
    createConversation: (body: CreateConversation) => request<Conversation>('/conversations', 'POST', body),
    members: (id: string, signal?: AbortSignal) => collect<Membership>(roomPath(id) + '/members', signal),
    follow: (id: string, signal?: AbortSignal) => request<Follow>(roomPath(id) + '/follow', 'GET', undefined, signal),
    rename: (id: string, titre: string) => request<Conversation>(roomPath(id), 'PATCH', { titre }),
    addMembers: (id: string, user_ids: string[]) => request<void>(roomPath(id) + '/members', 'POST', { user_ids }),
    changeRole: (id: string, user: string, role: 'admin' | 'membre') => request<Membership>(memberPath(id, user), 'PATCH', { role }),
    removeMember: (id: string, user: string) => request<void>(memberPath(id, user), 'DELETE'),
    transfer: (id: string, new_owner_id: string) => request<void>(roomPath(id) + '/ownership', 'POST', { new_owner_id }),
    updateFollow: (id: string, update: { notifications_actives?: boolean; last_read_message_id?: string }) =>
      request<Follow>(roomPath(id) + '/follow', 'PATCH', update),
    send: (pending: PendingMessage, signal?: AbortSignal) => request<Message>(roomPath(pending.conversation_id) + '/messages', 'POST', {
      client_send_id: pending.id_envoi_client,
      texte: pending.texte,
      ...(pending.repond_a_id && { reply_to_id: pending.repond_a_id }),
    }, signal),
    react: (id: string, emoji: string, add: boolean) => request<void>(
      `/messages/${encodeURIComponent(id)}/reactions/${encodeURIComponent(emoji)}`, add ? 'PUT' : 'DELETE',
    ),
    uploadAvatar: (file: File) => {
      const form = new FormData()
      form.append('usage', 'avatar')
      form.append('file', file)
      return request<FileMeta>('/files', 'POST', form)
    },
    avatarStatus: (id: string) => request<FileMeta>(filePath(id)),
    setAvatar: (avatar_file_id: string | null) => request<UserProfile>('/me', 'PATCH', { avatar_file_id }),
    avatarUrl: (id: string, signal?: AbortSignal) => request<{ url: string; expires_at: string }>(
      filePath(id) + '/download', 'GET', undefined, signal,
    ),
  }
}

export type ChatApi = ReturnType<typeof createChatApi>

export function describeError(error: unknown) {
  return error instanceof ChatApiError ? error.message : 'Le service de messagerie est indisponible. Réessaie dans un instant.'
}
