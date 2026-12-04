import type { ComponentChildren } from 'preact'
import { useEffect, useId, useRef } from 'preact/hooks'
import { Icon } from './visuals.tsx'

export function Dialog({ title, onClose, children, className = '' }: {
  title: string
  onClose: () => void
  children: ComponentChildren
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    const previous = document.activeElement
    dialog?.showModal()
    return () => {
      dialog?.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])

  return <dialog ref={ref} aria-labelledby={titleId} class={`chat-dialog ${className}`.trim()}
    onCancel={(event) => { event.preventDefault(); onClose() }}>
    <header class="dialog-head">
      <h2 id={titleId}>{title}</h2>
      <button class="icon-button" type="button" aria-label="Fermer" onClick={onClose}><Icon name="x" /></button>
    </header>
    {children}
  </dialog>
}
