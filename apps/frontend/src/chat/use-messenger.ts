import { useCallback, useEffect, useMemo, useState } from 'preact/hooks'
import { createLocalChat, members } from './local-chat.ts'
import type { ChatData, Conversation, Identity, Message } from './local-chat.ts'

export type Connection = 'online' | 'offline' | 'reconnecting'

function newId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16).padStart(8, '0')).join('')
}

export function useMessenger(identity: Identity) {
  const gateway = useMemo(() => createLocalChat(identity), [identity])
  const [data, setData] = useState<ChatData>(() => gateway.load())
  const [connection, setConnection] = useState<Connection>(navigator.onLine ? 'online' : 'offline')
  const [stored, setStored] = useState(true)

  useEffect(() => {
    setStored(gateway.save(data))
  }, [data, gateway])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let attempt = 0

    function offline() {
      attempt += 1
      clearTimeout(timer)
      setConnection('offline')
    }

    function retry(id: number, delay: number) {
      timer = setTimeout(async () => {
        if (id !== attempt) return
        if (!navigator.onLine) {
          offline()
          return
        }
        const connected = await gateway.connect().catch(() => false)
        if (id !== attempt) return
        if (connected) setConnection('online')
        else retry(id, Math.min(delay * 2, 15_000))
      }, delay)
    }

    function online() {
      clearTimeout(timer)
      setConnection('reconnecting')
      retry(++attempt, 450)
    }

    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    return () => {
      attempt += 1
      clearTimeout(timer)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
    }
  }, [gateway])

  useEffect(() => {
    if (connection !== 'online') return
    const pending = data.messages.filter((message) => message.pending)
    if (pending.length === 0) return

    let cancelled = false
    void gateway.send(pending).then((ids) => {
      if (cancelled || ids.length === 0) return
      const sent = new Set(ids)
      setData((current) => ({
        ...current,
        messages: current.messages.map((message) =>
          sent.has(message.id) ? { ...message, pending: false } : message,
        ),
      }))
    })
    return () => { cancelled = true }
  }, [connection, data.messages, gateway])

  const readConversation = useCallback((id: string) => {
    setData((current) => current.conversations.some((item) => item.id === id && item.unread > 0) ? {
      ...current,
      conversations: current.conversations.map((item) => item.id === id ? { ...item, unread: 0 } : item),
    } : current)
  }, [])

  function markAllRead() {
    setData((current) => ({
      ...current,
      conversations: current.conversations.map((item) => ({ ...item, unread: 0 })),
    }))
  }

  function createConversation(kind: Conversation['kind'], title: string, selected: string[]) {
    const existing = kind === 'private' ? data.conversations.find((item) =>
      item.kind === 'private' && item.members.includes(selected[0] ?? ''),
    ) : undefined
    if (existing) return existing.id

    const id = newId()
    const conversation: Conversation = {
      id,
      kind,
      title: kind === 'group' ? title : members.find((member) => member.id === selected[0])?.name ?? '',
      members: ['me', ...selected],
      unread: 0,
      createdAt: Date.now(),
    }
    setData((current) => ({ ...current, conversations: [conversation, ...current.conversations] }))
    return id
  }

  function sendMessage(conversationId: string, text: string, replyTo?: string) {
    const message: Message = {
      id: newId(),
      conversationId,
      authorId: 'me',
      text,
      replyTo,
      sentAt: Date.now(),
      pending: true,
    }
    setData((current) => ({ ...current, messages: [...current.messages, message] }))
    return message.id
  }

  function react(messageId: string, emoji: string) {
    setData((current) => ({
      ...current,
      messages: current.messages.map((message) => {
        if (message.id !== messageId) return message
        const currentReactions = message.reactions?.[emoji] ?? []
        const group = currentReactions.includes('me')
          ? currentReactions.filter((author) => author !== 'me')
          : [...currentReactions, 'me']
        const reactions = { ...message.reactions, [emoji]: group }
        if (group.length === 0) delete reactions[emoji]
        return { ...message, reactions }
      }),
    }))
  }

  return { data, setData, connection, stored, readConversation, markAllRead, createConversation, sendMessage, react }
}
