import { useState } from 'preact/hooks'
import { Dialog } from './dialog.tsx'
import { sortMessages } from './local-chat.ts'
import type { Conversation, Member, Message } from './local-chat.ts'
import { Avatar, Icon } from './visuals.tsx'

export function searchKey(value: string) {
  return value.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{Diacritic}/gu, '')
}

export function NewConversation({ contacts, onClose, onCreate }: {
  contacts: Member[]
  onClose: () => void
  onCreate?: (kind: Conversation['kind'], title: string, selected: string[]) => void
}) {
  const [kind, setKind] = useState<Conversation['kind']>('private')
  const [title, setTitle] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const valid = selected.length > 0 && (kind === 'private' || title.trim().length > 0)

  if (!onCreate) return <Dialog title="Nouvelle conversation" onClose={onClose}>
    <div class="dialog-body">
      <p class="muted">L’annuaire et la création de conversations seront disponibles une fois le service de messagerie connecté.</p>
    </div>
  </Dialog>

  return <Dialog title="Nouvelle conversation" onClose={onClose}>
    <form class="dialog-body" onSubmit={(event) => {
      event.preventDefault()
      if (valid) onCreate(kind, title.trim(), selected)
    }}>
      <label class="field">Type de conversation
        <select value={kind} onChange={(event) => {
          setKind(event.currentTarget.value === 'private' ? 'private' : 'group')
          setSelected([])
        }}>
          <option value="private">Discussion privée</option>
          <option value="group">Salon de groupe</option>
        </select>
      </label>
      {kind === 'group' && <label class="field">Nom du salon
        <input value={title} onInput={(event) => setTitle(event.currentTarget.value)} maxLength={70} required />
      </label>}
      <fieldset class="contact-picker">
        <legend>{kind === 'private' ? 'Choisis un contact' : 'Ajoute des membres'}</legend>
        {contacts.length === 0 && <p class="muted">Aucun contact disponible.</p>}
        {contacts.map((member) => <label key={member.id}>
          <Avatar member={member} size="small" presence />
          <span>{member.name}</span>
          <input type={kind === 'private' ? 'radio' : 'checkbox'} name="contacts" checked={selected.includes(member.id)}
            onChange={(event) => setSelected(kind === 'private' ? [member.id] : event.currentTarget.checked
              ? [...selected, member.id]
              : selected.filter((id) => id !== member.id))} />
        </label>)}
      </fieldset>
      <div class="dialog-actions">
        <button type="button" class="button" onClick={onClose}>Annuler</button>
        <button type="submit" class="button button-primary" disabled={!valid}>{kind === 'private' ? 'Ouvrir la discussion' : 'Créer le salon'}</button>
      </div>
    </form>
  </Dialog>
}

export function SearchDialog({ conversations, messages, people, onClose, onSelect }: {
  conversations: Conversation[]
  messages: Message[]
  people: Record<string, Member>
  onClose: () => void
  onSelect: (id: string, messageId?: string) => void
}) {
  const [query, setQuery] = useState('')
  const key = searchKey(query.trim())
  const matchingRooms = key ? conversations.filter((item) => searchKey(item.title).includes(key)) : []
  const matchingMessages = key ? sortMessages(messages.filter((item) => searchKey(item.text).includes(key))).reverse().slice(0, 30) : []

  return <Dialog title="Rechercher" onClose={onClose}>
    <div class="dialog-body">
      <label class="search-field"><Icon name="search" />
        <input type="search" aria-label="Rechercher dans les salons et messages" autoFocus value={query}
          placeholder="Chercher un salon ou un message…" onInput={(event) => setQuery(event.currentTarget.value)} />
      </label>
      {key && matchingRooms.length + matchingMessages.length === 0 && <p class="muted" role="status">Aucun résultat.</p>}
      {matchingRooms.length > 0 && <section class="search-results">
        <h3>Salons</h3>
        {matchingRooms.map((item) => <button class="result" type="button" key={item.id} onClick={() => onSelect(item.id)}>
          <Icon name={item.kind === 'group' ? 'hash' : 'user'} /><strong>{item.title}</strong>
        </button>)}
      </section>}
      {matchingMessages.length > 0 && <section class="search-results">
        <h3>Messages</h3>
        {matchingMessages.map((message) => <button class="result" type="button" key={message.id}
          onClick={() => onSelect(message.conversationId, message.id)}>
          <Icon name="chat" /><span class="min-width">
            <strong>{conversations.find((room) => room.id === message.conversationId)?.title} · {people[message.authorId]?.name}</strong>
            <span>{message.text}</span>
          </span>
        </button>)}
      </section>}
    </div>
  </Dialog>
}

export function UnreadDialog({ conversations, onClose, onSelect, onReadAll }: {
  conversations: Conversation[]
  onClose: () => void
  onSelect: (id: string) => void
  onReadAll: () => void
}) {
  const unread = conversations.filter((item) => item.unread > 0)
  return <Dialog title="Notifications" onClose={onClose}>
    <div class="dialog-body">
      {unread.length === 0
        ? <p class="muted">Aucune notification.</p>
        : <div class="search-results">
          {unread.map((item) => <button type="button" class="result" key={item.id} onClick={() => onSelect(item.id)}>
            <Icon name="chat" /><strong>{item.title}</strong><span class="unread-count">{item.unread}</span>
          </button>)}
        </div>}
      {unread.length > 0 && <div class="dialog-actions">
        <button type="button" class="button" onClick={onReadAll}>Tout marquer comme lu</button>
      </div>}
    </div>
  </Dialog>
}
