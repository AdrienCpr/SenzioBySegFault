import { useEffect, useRef, useState } from 'preact/hooks'
import { describeError, isTransientError } from './chat-api.ts'
import type { ChatApi } from './chat-api.ts'
import type { Message, PendingMessage } from './local-chat.ts'

type Entry = { message: PendingMessage; error?: { text: string; transient: boolean } }

export function getSendableMessages(entries: readonly Entry[], active: ReadonlyMap<string, unknown>) {
  const rooms = new Set<string>()
  const ready: PendingMessage[] = []
  for (const { message, error } of entries) {
    const room = message.conversation_id
    if (rooms.has(room)) continue
    rooms.add(room)
    if (!error && !active.has(room)) ready.push(message)
  }
  return ready
}

export function useOutbox(
  api: ChatApi | undefined, available: boolean, onSent: (message: Message) => void,
) {
  const [entries, setEntries] = useState<Entry[]>([])
  const active = useRef(new Map<string, AbortController>())
  const received = useRef(onSent)
  received.current = onSent

  useEffect(() => {
    const activeSends = active.current
    if (available) setEntries((items) => items.some((item) => item.error?.transient)
      ? items.map((item) => item.error?.transient ? { message: item.message } : item)
      : items)
    return () => {
      for (const controller of activeSends.values()) controller.abort()
      activeSends.clear()
    }
  }, [api, available])

  useEffect(() => {
    if (!api || !available) return
    for (const message of getSendableMessages(entries, active.current)) {
      const room = message.conversation_id
      const controller = new AbortController()
      active.current.set(room, controller)
      const { signal } = controller
      void api.send(message, signal).then((confirmed) => {
        if (signal.aborted) return
        active.current.delete(room)
        received.current(confirmed)
        setEntries((items) => items.filter((item) => item.message.id !== message.id))
      }).catch((failure: unknown) => {
        if (signal.aborted) return
        active.current.delete(room)
        if (!navigator.onLine) return
        const rejected = { text: describeError(failure), transient: isTransientError(failure) }
        setEntries((items) => items.map((item) => item.message.id === message.id ? { ...item, error: rejected } : item))
      })
    }
  }, [api, available, entries])

  return {
    entries,
    enqueue: (message: PendingMessage) => setEntries((items) => [...items, { message }]),
    retry: (id: string) => setEntries((items) => items.map((item) => item.message.id === id
      ? { message: item.message } : item)),
    discard: (id: string) => setEntries((items) => items.filter((item) => item.message.id !== id || !item.error)),
    forgetRoom(room: string) {
      active.current.get(room)?.abort()
      active.current.delete(room)
      setEntries((items) => items.filter((item) => item.message.conversation_id !== room))
    },
    clear() {
      for (const controller of active.current.values()) controller.abort()
      active.current.clear()
      setEntries([])
    },
  }
}
