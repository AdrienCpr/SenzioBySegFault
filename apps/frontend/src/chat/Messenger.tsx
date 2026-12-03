import { useEffect, useState } from 'preact/hooks'
import { NewConversation, SearchDialog, UnreadDialog, searchKey } from './chat-dialogs.tsx'
import { sortMessages } from './local-chat.ts'
import type { Identity, Member, Message } from './local-chat.ts'
import { ConversationAvatar, MessageThread, presenceLabel } from './message-thread.tsx'
import { Settings } from './settings.tsx'
import { useMessenger } from './use-messenger.ts'
import { Ambience, Avatar, Icon, Logo } from './visuals.tsx'

const shortTime = new Intl.DateTimeFormat('fr', { hour: '2-digit', minute: '2-digit' })
const shortDate = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'short' })

export function Messenger({ identity, error, logout }: { identity: Identity; error: string | null; logout: () => Promise<void> }) {
  const chat = useMessenger(identity)
  const { profile, contacts, conversations, messages } = chat.data
  const [current, setCurrent] = useState(conversations[0]?.id)
  const [view, setView] = useState<'chat' | 'settings'>('chat')
  const [mobileView, setMobileView] = useState<'list' | 'thread'>('list')
  const [details, setDetails] = useState(() => matchMedia('(min-width: 1151px)').matches)
  const [dialog, setDialog] = useState<'new' | 'search' | 'unread' | null>(null)
  const [filter, setFilter] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [replies, setReplies] = useState<Record<string, Message | undefined>>({})
  const [jump, setJump] = useState<{ id: string } | null>(null)
  const room = conversations.find((item) => item.id === current)
  const unread = conversations.reduce((total, item) => total + item.unread, 0)
  const visiblePresence = profile.presenceVisibility !== 'hidden'
  const me: Member = {
    id: 'me', name: profile.name, subject: profile.bio, avatar: profile.avatar,
    color: 'var(--accent-deep)', online: null,
  }
  const people = Object.fromEntries([...contacts, me].map((person) => [person.id, person]))
  const lastMessages = new Map<string, Message>()
  for (const message of messages) {
    if ((lastMessages.get(message.conversationId)?.sentAt ?? 0) <= message.sentAt) lastMessages.set(message.conversationId, message)
  }
  const recent = [...conversations].sort((a, b) => (lastMessages.get(b.id)?.sentAt ?? b.createdAt) - (lastMessages.get(a.id)?.sentAt ?? a.createdAt))
  const rooms = recent.filter((item) => searchKey(item.title).includes(searchKey(filter.trim())))
  const today = new Date().toDateString()

  useEffect(() => {
    function searchShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !dialog) {
        event.preventDefault()
        setDialog('search')
      }
    }

    window.addEventListener('keydown', searchShortcut)
    return () => window.removeEventListener('keydown', searchShortcut)
  }, [dialog])

  useEffect(() => {
    function onWidthChange(event: MediaQueryListEvent) { setDetails(event.matches) }
    const wide = matchMedia('(min-width: 1151px)')
    wide.addEventListener('change', onWidthChange)
    return () => wide.removeEventListener('change', onWidthChange)
  }, [])

  useEffect(() => {
    if (view === 'chat' && current && (mobileView === 'thread' || matchMedia('(min-width: 761px)').matches)) {
      chat.readConversation(current)
    }
  }, [view, current, mobileView, chat.readConversation])

  function openRoom(id: string, messageId?: string) {
    setCurrent(id)
    setJump(messageId ? { id: messageId } : null)
    setView('chat')
    setMobileView('thread')
    setDialog(null)
    chat.readConversation(id)
  }

  function send() {
    if (!room) return
    const text = drafts[room.id]?.trim()
    if (!text) return
    chat.sendMessage(room.id, text, replies[room.id]?.id)
    setDrafts((value) => ({ ...value, [room.id]: '' }))
    setReplies((value) => ({ ...value, [room.id]: undefined }))
    setJump(null)
  }

  return <div class="senzio-shell" data-accent={profile.accent} data-text-size={profile.textSize}>
    <Ambience />
    <header class="panel topbar">
      <div class="topbar-status" role="status">
        <span class={`status-dot ${chat.networkAvailable ? 'is-online' : ''}`} />
        <span>{chat.networkAvailable ? 'Réseau disponible' : 'Réseau indisponible'}</span>
      </div>
      <a class="brand" href="#messagerie" onClick={(event) => { event.preventDefault(); setView('chat'); setMobileView('list') }}><Logo /><span>Senzio</span></a>
      <div class="topbar-actions">
        <button class="icon-button" type="button" aria-label="Rechercher" title="Rechercher (Ctrl/⌘ K)" onClick={() => setDialog('search')}><Icon name="search" /></button>
        <button class="icon-button notification-button" type="button" aria-label={unread ? `Notifications, ${unread} non lues` : 'Notifications'}
          title="Notifications" onClick={() => setDialog('unread')}><Icon name="bell" />{unread > 0 && <span class="notification-dot" />}</button>
        <button class="icon-button profile-button" type="button" aria-label="Mon profil" title="Mon profil" onClick={() => setView('settings')}>
          <Avatar member={me} size="small" presence={profile.presenceVisibility === 'all'} />
        </button>
      </div>
    </header>
    {(error || !chat.stored) && <p class="app-notice" role="alert">{error ?? 'Le stockage du navigateur est indisponible. Tes modifications peuvent être perdues au rechargement.'}</p>}
    {view === 'settings' ? <Settings identity={identity} profile={profile} me={me}
      onChange={(updates) => chat.setData((value) => ({ ...value, profile: { ...value.profile, ...updates } }))}
      onBack={() => setView('chat')} onLogout={() => { void logout() }} /> :
      <main class="workspace" id="messagerie" data-mobile-view={mobileView} data-details={details && !!room}>
        <aside class="panel sidebar" aria-label="Liste des salons">
          <header class="sidebar-head">
            <div><h2>Messages</h2><p>Tes conversations</p></div>
            <button type="button" class="icon-button add-room" aria-label="Nouvelle conversation" title="Nouvelle conversation"
              onClick={() => setDialog('new')}><Icon name="plus" /></button>
          </header>
          <label class="search-field sidebar-search"><Icon name="search" />
            <input type="search" aria-label="Filtrer les salons" placeholder="Rechercher un salon…" value={filter}
              onInput={(event) => setFilter(event.currentTarget.value)} />
          </label>
          <nav class="room-list" aria-label="Conversations">
            {rooms.length === 0 && <p class="muted room-empty">{filter.trim() ? 'Aucun salon trouvé.' : 'Aucune conversation.'}</p>}
            {rooms.map((item) => {
              const last = lastMessages.get(item.id)
              const time = last && (new Date(last.sentAt).toDateString() === today ? shortTime : shortDate).format(last.sentAt)
              return <button type="button" class="room" key={item.id} aria-current={item.id === current ? 'true' : undefined}
                onClick={() => openRoom(item.id)}>
                <ConversationAvatar conversation={item} people={people} />
                <span class="room-text"><strong>{item.title}</strong><span>{last?.text ?? 'Aucun message'}</span></span>
                <span class="room-meta">{last && <time dateTime={new Date(last.sentAt).toISOString()}>{time}</time>}
                  {item.unread > 0 && <span class="unread-count" aria-label={item.unread + ' non lus'}>{item.unread}</span>}
                </span>
              </button>
            })}
          </nav>
        </aside>
        {room ? <MessageThread key={room.id} conversation={room} people={people} networkAvailable={chat.networkAvailable} showDetails={details}
          messages={sortMessages(messages.filter((message) => message.conversationId === room.id))}
          draft={drafts[room.id] ?? ''} reply={replies[room.id]} jump={jump} mobileView={mobileView}
          onDraft={(value) => setDrafts((all) => ({ ...all, [room.id]: value }))}
          onReply={(message) => setReplies((all) => ({ ...all, [room.id]: message }))}
          onSend={send} onReact={chat.react} onJump={(id) => setJump({ id })}
          onBack={() => { setDetails(false); setMobileView('list') }} onToggleDetails={() => setDetails(!details)} />
          : <section class="panel thread inbox-empty" aria-label="Messagerie">
            <span class="inbox-empty-icon"><Icon name="chat" /></span>
            <h1>{conversations.length > 0 ? 'Choisis une conversation' : 'Aucune conversation'}</h1>
            {conversations.length === 0 && <p>Les conversations apparaîtront ici une fois le service de messagerie connecté.</p>}
          </section>}
        {room && details && <aside class="panel details" id="conversation-details" aria-label="Détails de la conversation">
          <header class="details-head"><h2>Détails</h2><button class="icon-button" type="button" aria-label="Fermer les détails"
            onClick={() => setDetails(false)}><Icon name="x" /></button></header>
          <div class="details-room">
            <ConversationAvatar conversation={room} people={people} /><strong>{room.title}</strong>
            <span><Icon name={room.kind === 'group' ? 'users' : 'lock'} /> {room.kind === 'group' ? 'Salon de groupe' : 'Discussion privée'}</span>
          </div>
          <section class="members">
            <h3>Membres <span>{room.members.length}</span></h3>
            <ul>{room.members.map((id) => {
              const person = people[id]
              if (!person) return null
              const masked = id === 'me' && !visiblePresence
              return <li key={id}><Avatar member={person} presence={!masked} />
                <div class="min-width"><strong>{person.name}{id === 'me' && ' (toi)'}</strong>
                  <span>{masked ? 'Statut masqué' : presenceLabel(person)}</span>
                  {id === 'me' && person.subject && <span title={person.subject}>{person.subject}</span>}
                </div>
              </li>
            })}</ul>
          </section>
        </aside>}
      </main>}
    <nav class="panel dock" aria-label="Navigation principale">
      <button class="dock-button" type="button" aria-current={view === 'chat' ? 'page' : undefined}
        onClick={() => { setView('chat'); setMobileView('list') }}><Icon name="chat" /><span>Messages</span></button>
      <button class="dock-button" type="button" aria-current={view === 'settings' ? 'page' : undefined}
        onClick={() => setView('settings')}><Icon name="settings" /><span>Paramètres</span></button>
      <button class="dock-button" type="button" onClick={() => { void logout() }}><Icon name="logout" /><span>Déconnexion</span></button>
    </nav>
    {/* TODO CHAT-01 : connecter la création de conversations à l’API avant de fournir onCreate. */}
    {dialog === 'new' && <NewConversation contacts={contacts} onClose={() => setDialog(null)} />}
    {dialog === 'search' && <SearchDialog conversations={conversations} messages={messages} people={people}
      onClose={() => setDialog(null)} onSelect={openRoom} />}
    {dialog === 'unread' && <UnreadDialog conversations={conversations} onClose={() => setDialog(null)}
      onSelect={openRoom} onReadAll={chat.markAllRead} />}
  </div>
}
