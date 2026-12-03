import { useEffect, useRef, useState } from 'preact/hooks'
import { io } from 'socket.io-client'
import type { ChatApi } from './chat-api.ts'

type UserStatus = { user_id: string; online: boolean }

function isUserStatus(value: unknown): value is UserStatus {
  return typeof value === 'object' && value !== null &&
    'user_id' in value && typeof value.user_id === 'string' && value.user_id.length > 0 &&
    'online' in value && typeof value.online === 'boolean'
}

export function usePresence(connection: ChatApi['presenceConnection'] | undefined, onReconnect: () => void) {
  const [statuses, setStatuses] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const reconnect = useRef(onReconnect)
  reconnect.current = onReconnect

  useEffect(() => {
    function clear() { setStatuses((current) => current.size ? new Map() : current) }
    clear()
    if (!connection) return

    let active = true
    let connectedBefore = false
    const socket = io(connection.origin, {
      autoConnect: false,
      auth: (callback) => {
        void connection.getAccessToken().then((token) => {
          if (active) callback({ token })
        }).catch(() => {
          if (active) callback({})
        })
      },
    })
    socket.on('connect', () => {
      if (connectedBefore) reconnect.current()
      connectedBefore = true
    })
    // CHAT-02 : l’événement serveur porte l’identifiant REST de l’utilisateur et son état.
    socket.on('user_status', (status: unknown) => {
      if (!socket.connected || !isUserStatus(status)) return
      setStatuses((current) => new Map(current).set(status.user_id, status.online))
    })
    socket.on('disconnect', clear)
    socket.connect()

    return () => {
      active = false
      socket.removeAllListeners()
      socket.disconnect()
    }
  }, [connection])

  return statuses
}
