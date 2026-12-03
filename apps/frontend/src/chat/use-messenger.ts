import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { ChatApiError, describeError } from './chat-api.ts'
import type { ChatApi, CreateConversation } from './chat-api.ts'
import { clearLegacyChat, loadPreferences, savePreferences } from './local-chat.ts'
import type { Conversation, FileMeta, Identity, Message, PendingMessage, UserProfile } from './local-chat.ts'

type History = { id: string; messages: Message[]; hasMore: boolean }

function mergeMessages(messages: Message[], additions: Message[]) {
  return [...new Map([...messages, ...additions].map((message) => [message.id, message])).values()]
}

export function useMessenger(identity: Identity, api: ChatApi | undefined, current: string | undefined) {
  const [preferences, setPreferences] = useState(() => loadPreferences(identity.id))
  const [stored, setStored] = useState(true)
  const [networkAvailable, setNetworkAvailable] = useState(navigator.onLine)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [contacts, setContacts] = useState<UserProfile[]>([])
  const [user, setUser] = useState<UserProfile>()
  const [avatar, setAvatar] = useState<string | null>(null)
  const [pendingAvatar, setPendingAvatar] = useState<FileMeta>()
  const [cursor, setCursor] = useState<string | null>(null)
  const [history, setHistory] = useState<History>()
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [queue, setQueue] = useState<PendingMessage[]>([])
  const [sendError, setSendError] = useState<{ id: string; text: string }>()
  const [serviceError, setServiceError] = useState<string>()
  const [closing, setClosing] = useState(false)
  const ending = useRef(false)
  const historySyncing = useRef(false)
  const departures = useRef(new Map<string, number>())
  const revision = useRef(0)
  const avatarId = user?.avatar_file_id
  const pending = queue[0]
  const activeHistory = history?.id === current ? history : undefined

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
    const snapshot = revision.current
    void api.conversations(null, signal).then((page) => {
      if (signal.aborted) return
      setConversations(page.items.filter((room) => (departures.current.get(room.id) ?? 0) <= snapshot))
      setCursor(page.next_cursor)
      setServiceError(undefined)
    }).catch((error: unknown) => {
      if (!signal.aborted) setServiceError(describeError(error))
    })
    void api.currentUser(signal).then((profile) => {
      if (!signal.aborted) setUser(profile)
    }).catch(() => undefined)
    void api.contacts(signal).then((profiles) => {
      if (!signal.aborted) setContacts(profiles)
    }).catch(() => undefined)
    return () => controller.abort()
  }, [api, closing, networkAvailable])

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
    if (!api || !current || !networkAvailable || closing) {
      historySyncing.current = false
      setLoadingHistory(false)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    historySyncing.current = true
    setLoadingHistory(true)
    void api.messages(current, {}, signal).then((page) => {
      if (!signal.aborted) setHistory({ id: current, messages: page.items, hasMore: page.has_more })
    }).catch((error: unknown) => {
      if (signal.aborted) return
      if (error instanceof ChatApiError && error.status === 404) forgetGroup(current)
      else setServiceError(describeError(error))
    }).finally(() => {
      if (!signal.aborted) {
        historySyncing.current = false
        setLoadingHistory(false)
      }
    })
    return () => controller.abort()
  }, [api, closing, current, networkAvailable])

  useEffect(() => {
    if (!api || !pending || !networkAvailable || closing || historySyncing.current || loadingHistory || sendError?.id === pending.id) return
    const controller = new AbortController()
    const { signal } = controller
    const snapshot = revision.current
    void api.send(pending, signal).then((message) => {
      if (signal.aborted || (departures.current.get(message.conversation_id) ?? 0) > snapshot) return
      setHistory((previous) => previous?.id === message.conversation_id
        ? { ...previous, messages: mergeMessages(previous.messages, [message]) } : previous)
      setConversations((list) => list.map((room) => room.id === message.conversation_id
        ? { ...room, derniere_activite: message.envoye_le, dernier_message: message } : room))
      setQueue((items) => items.filter((item) => item.id !== pending.id))
    }).catch((error: unknown) => {
      if (!signal.aborted && navigator.onLine) setSendError({ id: pending.id, text: describeError(error) })
    })
    return () => controller.abort()
  }, [api, closing, networkAvailable, pending, sendError, loadingHistory])

  useEffect(() => {
    if (networkAvailable) setSendError(undefined)
  }, [networkAvailable])

  function forgetGroup(id: string) {
    departures.current.set(id, ++revision.current)
    setConversations((list) => list.filter((room) => room.id !== id))
    setHistory((previous) => previous?.id === id ? undefined : previous)
    setQueue((items) => items.filter((message) => message.conversation_id !== id))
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
    if (!api || !current || !first || loadingHistory) return
    setLoadingHistory(true)
    try {
      const page = await api.messages(current, { before: first.id })
      if (ending.current) return
      setHistory((previous) => previous?.id === current ? {
        id: current, messages: mergeMessages(page.items, previous.messages), hasMore: page.has_more,
      } : previous)
    } catch (error) {
      if (!ending.current) setServiceError(describeError(error))
    } finally {
      if (!ending.current) setLoadingHistory(false)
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
      auteur_id: user.id, envoye_le: new Date().toISOString(), pending: true,
    }
    setQueue((items) => [...items, message])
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
      setHistory((previous) => previous && {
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
      await api.updateFollow(id, { last_read_message_id: messageId })
      if (!ending.current) setConversations((list) => list.map((room) =>
        room.id === id && (!room.dernier_message || room.dernier_message.id === messageId) ? { ...room, non_lus: 0 } : room,
      ))
    } catch {
      // Le compteur reste celui renvoyé par le serveur si le suivi est indisponible.
    }
  }

  async function updateAvatar(file?: File | null) {
    if (!api) throw new Error('Le service de fichiers est indisponible.')
    if (file === null) {
      const updated = await api.setAvatar(null)
      if (!ending.current) { setUser(updated); setPendingAvatar(undefined) }
      return
    }
    const uploaded = file ? await api.uploadAvatar(file) : pendingAvatar && await api.avatarStatus(pendingAvatar.id)
    if (!uploaded || ending.current) return
    if (uploaded.etat === 'refuse' || uploaded.etat === 'retire') {
      setPendingAvatar(undefined)
      throw new Error('Cette photo a été refusée.')
    }
    setPendingAvatar(uploaded)
    if (uploaded.etat === 'valide') {
      const updated = await api.setAvatar(uploaded.id)
      if (!ending.current) { setUser(updated); setPendingAvatar(undefined) }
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
    setPendingAvatar(undefined)
    setHistory(undefined)
    setQueue([])
    setCursor(null)
    setSendError(undefined)
    setServiceError(undefined)
  }

  return {
    preferences, setPreferences, stored, networkAvailable, conversations, contacts, user, avatar, pendingAvatar,
    cursor, history: activeHistory, loadingHistory, queue, sendError, serviceError, updateConversation, forgetGroup,
    loadMoreConversations, loadOlder, createConversation, sendMessage, react, markRead, updateAvatar, clearSession,
    retrySending: () => setSendError(undefined),
  }
}
