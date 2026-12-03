import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { emojis } from './local-chat.ts'
import type { Conversation, Member, Message } from './local-chat.ts'
import type { Connection } from './use-messenger.ts'
import { Avatar, Icon } from './visuals.tsx'

const clock = new Intl.DateTimeFormat('fr', { hour: '2-digit', minute: '2-digit' })
const calendar = new Intl.DateTimeFormat('fr', { dateStyle: 'long' })
export const presenceLabel = (member: Member | undefined) => member?.online ? 'En ligne' : 'Hors ligne'

function dayLabel(time: number) {
  const date = new Date(time).toDateString()
  const today = new Date()
  if (date === today.toDateString()) return 'Aujourd’hui'
  today.setDate(today.getDate() - 1)
  return date === today.toDateString() ? 'Hier' : calendar.format(time)
}

export function ConversationAvatar({ conversation, people }: { conversation: Conversation; people: Record<string, Member> }) {
  const peer = people[conversation.members.find((id) => id !== 'me') ?? '']
  return conversation.kind === 'private' && peer
    ? <Avatar member={peer} presence />
    : <span class="avatar group-avatar" aria-hidden="true"><Icon name="hash" /></span>
}

export function MessageThread({ conversation, people, messages, draft, reply, jump, connection, showDetails,
  onDraft, onReply, onSend, onReact, onJump, onBack, onToggleDetails, mobileView }: {
  conversation: Conversation
  people: Record<string, Member>
  messages: Message[]
  draft: string
  reply?: Message
  jump: { id: string } | null
  connection: Connection
  showDetails: boolean
  mobileView: 'list' | 'thread'
  onDraft: (value: string) => void
  onReply: (message?: Message) => void
  onSend: () => void
  onReact: (id: string, emoji: string) => void
  onJump: (id: string) => void
  onBack: () => void
  onToggleDetails: () => void
}) {
  const feed = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const peer = people[conversation.members.find((id) => id !== 'me') ?? '']
  const byId = new Map(messages.map((message) => [message.id, message]))
  const latestId = messages.at(-1)?.id

  useLayoutEffect(() => {
    if (jump) document.getElementById('message-' + jump.id)?.scrollIntoView({ block: 'center' })
    else if (feed.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [conversation.id, latestId, jump, mobileView])

  return <section class="panel thread" aria-label="Fil de discussion">
    <header class="thread-head">
      <button class="icon-button mobile-back" type="button" aria-label="Retour aux salons" onClick={onBack}><Icon name="arrowLeft" /></button>
      <ConversationAvatar conversation={conversation} people={people} />
      <div class="min-width thread-identity">
        <h1>{conversation.title}</h1>
        <p>{conversation.kind === 'private' ? presenceLabel(peer) : conversation.members.length + ' membres'}</p>
      </div>
      <button class="icon-button details-toggle" type="button" aria-label={showDetails ? 'Masquer les détails' : 'Afficher les détails'}
        aria-expanded={showDetails} aria-controls={showDetails ? 'conversation-details' : undefined}
        onClick={onToggleDetails}><Icon name="sidebar" /></button>
    </header>
    {connection !== 'online' && <p class="network-banner" role="status">
      <Icon name={connection === 'offline' ? 'offline' : 'refresh'} />
      {connection === 'offline' ? 'Hors ligne. Tes messages restent en attente jusqu’à la reconnexion.' : 'Reconnexion en cours…'}
    </p>}
    <div class="message-feed" ref={feed} role="log" aria-label="Messages">
      {messages.length === 0 && <div class="thread-empty"><Icon name="chat" /><p>Écris le premier message.</p></div>}
      {messages.map((message, index) => {
        const author = people[message.authorId]
        const previous = messages[index - 1]
        const day = dayLabel(message.sentAt)
        const own = message.authorId === 'me'
        const quoted = message.replyTo ? byId.get(message.replyTo) : undefined
        return <div key={message.id}>
          {(!previous || dayLabel(previous.sentAt) !== day) && <div class="day-divider"><span>{day}</span></div>}
          <article id={'message-' + message.id} class={`message ${own ? 'outgoing' : 'incoming'} ${jump?.id === message.id ? 'highlighted' : ''}`}>
            {!own && author && <Avatar member={author} size="small" />}
            <div class="message-content">
              <div class="message-meta">
                {!own && <strong>{author?.name ?? 'Membre Senzio'}</strong>}
                <time dateTime={new Date(message.sentAt).toISOString()}>{clock.format(message.sentAt)}</time>
                {own && <span class="delivery" aria-label={message.pending ? 'En attente' : 'Enregistré localement'}
                  title={message.pending ? 'En attente' : 'Enregistré localement'}><Icon name={message.pending ? 'clock' : 'check'} /></span>}
              </div>
              <div class="bubble">
                {quoted && <button class="quoted-message" type="button" onClick={() => onJump(quoted.id)}>
                  <strong>{people[quoted.authorId]?.name ?? 'Membre Senzio'}</strong><span>{quoted.text}</span>
                </button>}
                <p>{message.text}</p>
              </div>
              <div class="message-actions">
                {Object.entries(message.reactions ?? {}).map(([emoji, authors]) =>
                  <button class="reaction" type="button" key={emoji} aria-pressed={authors.includes('me')}
                    aria-label={`Réaction ${emoji}, ${authors.length}`} onClick={() => onReact(message.id, emoji)}>{emoji} {authors.length}</button>)}
                <button class="icon-button mini" type="button" aria-label="Répondre au message" title="Répondre"
                  onClick={() => { onReply(message); input.current?.focus() }}><Icon name="reply" /></button>
                <button class="icon-button mini" type="button" aria-label="Réagir avec un cœur" title="Réagir"
                  aria-pressed={message.reactions?.['❤️']?.includes('me') ?? false}
                  onClick={() => onReact(message.id, '❤️')}><Icon name="heart" /></button>
              </div>
            </div>
          </article>
        </div>
      })}
    </div>
    <form class="composer" onSubmit={(event) => {
      event.preventDefault()
      if (draft.trim()) {
        setEmojiOpen(false)
        onSend()
      }
    }}>
      {reply && <div class="composer-reply">
        <Icon name="reply" />
        <div class="min-width"><strong>Réponse à {people[reply.authorId]?.name ?? 'un message'}</strong><span>{reply.text}</span></div>
        <button class="icon-button mini" type="button" aria-label="Annuler la réponse" onClick={() => onReply()}><Icon name="x" /></button>
      </div>}
      {emojiOpen && <div class="emoji-picker" role="group" aria-label="Ajouter un emoji">
        {emojis.map((emoji) => <button class="icon-button" key={emoji} type="button" onClick={() => {
          onDraft((draft + emoji).slice(0, 3000))
          setEmojiOpen(false)
          input.current?.focus()
        }}>{emoji}</button>)}
      </div>}
      <div class="composer-controls">
        <button class="icon-button" type="button" title="Émojis" aria-label="Émojis" aria-expanded={emojiOpen}
          onClick={() => setEmojiOpen(!emojiOpen)}><Icon name="smile" /></button>
        <textarea ref={input} value={draft} aria-label="Écrire un message" placeholder="Écris ton message…" rows={1}
          maxLength={3000} onInput={(event) => onDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
            if (event.key === 'Escape') setEmojiOpen(false)
          }} />
        <button class="button button-primary send-button" type="submit" title="Envoyer" aria-label="Envoyer" disabled={!draft.trim()}>
          <Icon name="send" /><span>Envoyer</span>
        </button>
      </div>
    </form>
  </section>
}
