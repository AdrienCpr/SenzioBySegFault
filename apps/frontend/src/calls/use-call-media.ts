import { useLayoutEffect, useRef, useState } from 'preact/hooks'

export type InputKind = 'audio' | 'video'

type Capture = {
  stream: MediaStream | null
  pending: symbol | null
}

type InputState = {
  stream: MediaStream | null
  deviceId: string
  pending: boolean
  error: string | null
}

const initialInput: InputState = { stream: null, deviceId: '', pending: false, error: null }
const inputNames = { audio: 'microphone', video: 'caméra' }

function stopTracks(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop())
}

function release(capture: Capture) {
  const stream = capture.stream
  capture.pending = null
  capture.stream = null
  stopTracks(stream)
}

function explainError(error: unknown, kind: InputKind) {
  const name = inputNames[kind]
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
    case 'SecurityError':
      return "Accès refusé. Autorise l’accès dans les réglages du site, puis réessaie."
    case 'NotFoundError':
    case 'OverconstrainedError':
      return `Aucun périphérique compatible pour le réglage « ${name} ». Branche un appareil ou choisis le périphérique par défaut.`
    case 'NotReadableError':
      return `Le périphérique « ${name} » est inaccessible. Vérifie s’il est déjà utilisé par une autre application.`
    default:
      return `Impossible d’activer le périphérique « ${name} ». Réessaie.`
  }
}

export function useCallMedia() {
  const mediaDevices = navigator.mediaDevices
  const supported = typeof mediaDevices?.getUserMedia === 'function'
  const captures = useRef<Record<InputKind, Capture>>({
    audio: { stream: null, pending: null },
    video: { stream: null, pending: null },
  })
  const deviceRevision = useRef(0)
  const [inputs, setInputs] = useState({ audio: initialInput, video: initialInput })
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])

  function update(kind: InputKind, changes: Partial<InputState>) {
    setInputs((previous) => ({ ...previous, [kind]: { ...previous[kind], ...changes } }))
  }

  async function refreshDevices() {
    if (!mediaDevices?.enumerateDevices) return
    const revision = ++deviceRevision.current
    try {
      const available = await mediaDevices.enumerateDevices()
      if (revision !== deviceRevision.current) return
      setDevices(available)
    } catch {
      if (revision === deviceRevision.current) setDevices([])
    }
  }

  useLayoutEffect(() => {
    const { audio, video } = captures.current
    function onMediaChange() { void refreshDevices() }
    function onPageHide() {
      release(audio)
      release(video)
      setInputs({ audio: initialInput, video: initialInput })
    }

    onMediaChange()
    mediaDevices?.addEventListener('devicechange', onMediaChange)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      deviceRevision.current++
      mediaDevices?.removeEventListener('devicechange', onMediaChange)
      window.removeEventListener('pagehide', onPageHide)
      release(audio)
      release(video)
    }
  }, [mediaDevices])

  async function activate(kind: InputKind, deviceId: string) {
    if (!supported) return
    const capture = captures.current[kind]
    const request = Symbol()
    capture.pending = request
    update(kind, { pending: true, error: null })
    try {
      const constraint = deviceId ? { deviceId: { exact: deviceId } } : true
      const stream = await mediaDevices.getUserMedia({ [kind]: constraint })
      if (capture.pending !== request) {
        stopTracks(stream)
        return
      }

      const track = stream.getTracks().find((item) => item.kind === kind && item.readyState === 'live')
      if (!track) {
        stopTracks(stream)
        throw new DOMException('No live track', 'NotFoundError')
      }
      const previous = capture.stream
      capture.stream = stream
      capture.pending = null
      stopTracks(previous)
      track.addEventListener('ended', () => {
        if (capture.stream !== stream) return
        capture.stream = null
        stopTracks(stream)
        update(kind, { stream: null, error: capture.pending ? null : `Le périphérique « ${inputNames[kind]} » a été déconnecté.` })
        void refreshDevices()
      }, { once: true })
      update(kind, { stream, deviceId, pending: false })
      void refreshDevices()
    } catch (error) {
      if (capture.pending !== request) return
      capture.pending = null
      update(kind, { pending: false, error: explainError(error, kind) })
    }
  }

  function toggle(kind: InputKind) {
    const capture = captures.current[kind]
    if (capture.stream || capture.pending) {
      release(capture)
      update(kind, { stream: null, pending: false, error: null })
    } else {
      void activate(kind, inputs[kind].deviceId)
    }
  }

  function select(kind: InputKind, deviceId: string) {
    if (captures.current[kind].stream) {
      void activate(kind, deviceId)
    } else {
      update(kind, { deviceId, error: null })
    }
  }

  return { devices, inputs, select, supported, toggle }
}
