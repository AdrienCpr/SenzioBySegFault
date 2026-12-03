import { useCallback, useEffect, useMemo, useState } from 'preact/hooks'
import { createLocalChat } from './local-chat.ts'
import type { ChatData, Identity, Message } from './local-chat.ts'

function newId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16).padStart(8, '0')).join('')
}

export function useMessenger(identity: Identity) {
  const gateway = useMemo(() => createLocalChat(identity), [identity])
  const [data, setData] = useState<ChatData>(() => gateway.load())
  const [networkAvailable, setNetworkAvailable] = useState(navigator.onLine)
  const [stored, setStored] = useState(true)

  useEffect(() => {
    setStored(gateway.saveProfile(data.profile))
  }, [data.profile, gateway])

  useEffect(() => {
    function updateNetwork() {
      setNetworkAvailable(navigator.onLine)
      // TODO CHAT-02 : rétablir la connexion Socket.IO et reprendre les envois après authentification.
    }

    window.addEventListener('offline', updateNetwork)
    window.addEventListener('online', updateNetwork)
    return () => {
      window.removeEventListener('offline', updateNetwork)
      window.removeEventListener('online', updateNetwork)
    }
  }, [])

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

  function sendMessage(conversationId: string, text: string, replyTo?: string) {
    // TODO CHAT-02 : transmettre le message au serveur et attendre son accusé de réception.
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

  return { data, setData, networkAvailable, stored, readConversation, markAllRead, sendMessage, react }
}
