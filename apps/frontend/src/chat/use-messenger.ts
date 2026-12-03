import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { ChatApiError, describeError, isTransientError } from './chat-api.ts'
import type { ChatApi, CreateConversation } from './chat-api.ts'
import { clearLegacyChat, loadPreferences, savePreferences, toMicrosecondTimestamp } from './local-chat.ts'
import type { Conversation, Identity, PendingMessage, UserProfile } from './local-chat.ts'
import { mergeMessages, recoverHistory } from './message-history.ts'
import type { History } from './message-history.ts'
import { useOutbox } from './use-outbox.ts'
import { usePresence } from './use-presence.ts'

export function useMessenger(identity: Identity, api: ChatApi | undefined, current: string | undefined) {
  const [preferences, setPreferences] = useState(() => loadPreferences(identity.id))
  const [stored, setStored] = useState(true)
  const [networkAvailable, setNetworkAvailable] = useState(navigator.onLine)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [contacts, setContacts] = useState<UserProfile[]>([])
  const [user, setUser] = useState<UserProfile>()
  const [avatar, setAvatar] = useState<string | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [histories, setHistories] = useState<ReadonlyMap<string, History>>(() => new Map())
  const [loadingHistoryRoom, setLoadingHistoryRoom] = useState<string>()
  const [loadingOlderRoom, setLoadingOlderRoom] = useState<string>()
  const [directoryError, setDirectoryError] = useState<string>()
  const [listRetry, setListRetry] = useState(0)
  const [reconnections, setReconnections] = useState(0)
  const [serviceError, setServiceError] = useState<string>()
  const [closing, setClosing] = useState(false)
  const ending = useRef(false)
  const olderRequest = useRef<AbortController | undefined>(undefined)
  const departures = useRef(new Map<string, number>())
  const revision = useRef(0)
  const avatarId = user?.avatar_file_id
  const historySnapshot = useRef(histories)
  historySnapshot.current = histories
  const activeHistory = current ? histories.get(current) : undefined
  const loadingHistory = !!current && (loadingHistoryRoom === current || loadingOlderRoom === current)
  const presence = usePresence(closing ? undefined : api?.presenceConnection, () => {
    setReconnections((number) => number + 1)
  })
  const outbox = useOutbox(api, networkAvailable && !closing, (message) => {
    if (ending.current) return
    changeHistory(message.conversation_id, (previous) => previous && {
      ...previous, messages: mergeMessages(previous.messages, [message]),
    })
    setConversations((list) => list.map((room) => {
      if (room.id !== message.conversation_id) return room
      const order = message.envoye_le.localeCompare(room.derniere_activite) ||
        message.id.localeCompare(room.dernier_message?.id ?? '')
      return order >= 0 ? { ...room, derniere_activite: message.envoye_le, dernier_message: message } : room
    }))
  })

  function changeHistory(id: string, update: (previous: History | undefined) => History | undefined) {
    setHistories((list) => {
      const previous = list.get(id)
      const next = update(previous)
      if (previous === next) return list
      const updated = new Map(list)
      if (next) updated.set(id, next)
      else updated.delete(id)
      return updated
    })
  }

  useLayoutEffect(() => {
    if (ending.current) return
    setStored(savePreferences(identity.id, preferences))
  }, [identity.id, preferences])

  useEffect(() => {
    function updateNetwork() { setNetworkAvailable(navigator.onLine) }
    window.addEventListener('offline', updateNetwork)
    window.addEventListener('online', updateNetwork)
    return () => {
      window.removeEventListener('offline', updateNetwork)
      window.removeEventListener('online', updateNetwork)
    }
  }, [])

  useEffect(() => {
    if (!api || !networkAvailable || closing) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout> | undefined
    let delay = 1_000
    let recovering = false

    function loadIdentity() {
      if (!api) return
      void api.currentUser(signal).then((profile) => {
        if (!signal.aborted) setUser(profile)
      }).catch(() => undefined)
      void api.contacts(signal).then((profiles) => {
        if (!signal.aborted) setContacts(profiles)
      }).catch(() => undefined)
    }

    async function reload() {
      if (!api || signal.aborted) return
      const snapshot = revision.current
      try {
        const page = await api.conversations(null, signal)
        if (signal.aborted) return
        const visible = page.items.filter((room) => (departures.current.get(room.id) ?? 0) <= snapshot)
        setConversations((list) => page.next_cursor
          ? [...new Map([...list, ...visible].map((room) => [room.id, room])).values()]
          : visible)
        setCursor(page.next_cursor)
        setDirectoryError(undefined)
        if (recovering) loadIdentity()
      } catch (error) {
        if (signal.aborted) return
        setDirectoryError(describeError(error))
        if (isTransientError(error)) {
          recovering = true
          timer = setTimeout(() => { void reload() }, delay)
          delay = Math.min(delay * 2, 30_000)
        }
      }
    }

    void reload()
    loadIdentity()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [api, closing, listRetry, networkAvailable, reconnections])

  useEffect(() => {
    setAvatar(null)
    if (!api || !avatarId || closing) return
    const controller = new AbortController()
    void api.avatarUrl(avatarId, controller.signal).then(({ url }) => {
      if (!controller.signal.aborted) setAvatar(url)
    }).catch(() => undefined)
    return () => controller.abort()
  }, [api, avatarId, closing])

  useEffect(() => {
    olderRequest.current?.abort()
    olderRequest.current = undefined
    setLoadingOlderRoom(undefined)
    if (!api || !current || !networkAvailable || closing) {
      setLoadingHistoryRoom(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const snapshot = historySnapshot.current.get(current)
    const revisionAtStart = revision.current
    setLoadingHistoryRoom(current)
    void recoverHistory(api, current, snapshot, signal).then(({ history, replace }) => {
      if (signal.aborted || (departures.current.get(current) ?? 0) > revisionAtStart) return
      changeHistory(current, (previous) => ({
        ...history,
        messages: mergeMessages(
          replace && snapshot?.after ? [] : previous?.messages ?? [],
          history.messages,
        ),
      }))
    }).catch((error: unknown) => {
      if (signal.aborted) return
      if (error instanceof ChatApiError && error.status === 404) forgetGroup(current)
      else setServiceError(describeError(error))
    }).finally(() => {
      if (!signal.aborted) {
        setLoadingHistoryRoom(undefined)
      }
    })
    return () => controller.abort()
  }, [api, closing, current, networkAvailable, reconnections])

  function forgetGroup(id: string) {
    departures.current.set(id, ++revision.current)
    setConversations((list) => list.filter((room) => room.id !== id))
    changeHistory(id, () => undefined)
    outbox.forgetRoom(id)
  }

  function updateConversation(room: Conversation) {
    if (ending.current || room.archivee_le) return
    setConversations((list) => [...list.filter((item) => item.id !== room.id), room])
  }

  async function loadMoreConversations() {
    if (!api || !cursor) return
    const snapshot = revision.current
    try {
      const page = await api.conversations(cursor)
      if (ending.current) return
      setConversations((list) => [...new Map([...list, ...page.items.filter((room) => (departures.current.get(room.id) ?? 0) <= snapshot)]
        .map((room) => [room.id, room])).values()])
      setCursor(page.next_cursor)
    } catch (error) {
      if (!ending.current) setServiceError(describeError(error))
    }
  }

  async function loadOlder() {
    const first = activeHistory?.messages[0]
    if (!api || !current || !first || loadingHistory || olderRequest.current) return
    const controller = new AbortController()
    const { signal } = controller
    olderRequest.current = controller
    setLoadingOlderRoom(current)
    try {
      const page = await api.messages(current, { before: first.id }, signal)
      if (ending.current || signal.aborted) return
      changeHistory(current, (previous) => previous && {
        ...previous, messages: mergeMessages(page.items, previous.messages), hasMore: page.has_more,
      })
    } catch (error) {
      if (!ending.current && !signal.aborted) setServiceError(describeError(error))
    } finally {
      if (olderRequest.current === controller) {
        olderRequest.current = undefined
        setLoadingOlderRoom(undefined)
      }
    }
  }

  async function createConversation(body: CreateConversation) {
    if (!api) throw new Error('Messagerie indisponible.')
    const room = await api.createConversation(body)
    updateConversation(room)
    return room
  }

  function sendMessage(conversation_id: string, texte: string, repond_a_id?: string) {
    if (!api || !user || ending.current) return false
    const id = crypto.randomUUID()
    const message: PendingMessage = {
      id, id_envoi_client: id, conversation_id, texte, repond_a_id,
      auteur_id: user.id, envoye_le: toMicrosecondTimestamp(new Date()), pending: true,
    }
    outbox.enqueue(message)
    return true
  }

  async function react(messageId: string, emoji: string) {
    const message = activeHistory?.messages.find((item) => item.id === messageId)
    if (!api || !user || !message || message.retire_le) return
    const summary = message.reactions?.find((item) => item.emoji === emoji)
    const add = !summary?.user_ids.includes(user.id)
    try {
      await api.react(messageId, emoji, add)
      if (ending.current) return
      changeHistory(message.conversation_id, (previous) => previous && {
        ...previous,
        messages: previous.messages.map((item) => {
          if (item.id !== messageId) return item
          const reactions = item.reactions ?? []
          const ids = new Set(reactions.find((value) => value.emoji === emoji)?.user_ids ?? [])
          if (add) ids.add(user.id)
          else ids.delete(user.id)
          const other = reactions.filter((value) => value.emoji !== emoji)
          return { ...item, reactions: ids.size ? [...other, { emoji, count: ids.size, user_ids: [...ids] }] : other }
        }),
      })
    } catch (error) {
      if (!ending.current) setServiceError(describeError(error))
    }
  }

  async function markRead(id: string, messageId: string) {
    if (!api || !networkAvailable || ending.current) return
    try {
      await api.updateFollow(id, { dernier_message_lu_id: messageId })
      if (!ending.current) setConversations((list) => list.map((room) =>
        room.id === id && (!room.dernier_message || room.dernier_message.id === messageId) ? { ...room, non_lus: 0 } : room,
      ))
    } catch {
      // Le compteur reste celui renvoyé par le serveur si le suivi est indisponible.
    }
  }

  function clearSession() {
    ending.current = true
    setClosing(true)
    clearLegacyChat(identity.id)
    setConversations([])
    setContacts([])
    setUser(undefined)
    setAvatar(null)
    setHistories(new Map())
    outbox.clear()
    setCursor(null)
    setServiceError(undefined)
    setDirectoryError(undefined)
  }

  return {
    preferences, setPreferences, stored, networkAvailable, conversations, contacts, user, avatar,
    cursor, history: activeHistory, loadingHistory, outbox, serviceError, directoryError, updateConversation, forgetGroup,
    loadMoreConversations, loadOlder, createConversation, sendMessage, react, markRead, clearSession,
    presence: networkAvailable ? presence : undefined,
    retryConversations: () => setListRetry((number) => number + 1),
  }
}
