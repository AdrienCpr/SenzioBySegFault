import type { TargetedEvent, TargetedSubmitEvent } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { accents } from './local-chat.ts'
import type { Identity, Member, PresenceVisibility, Profile, TextSize } from './local-chat.ts'
import { Avatar, Icon } from './visuals.tsx'
import type { IconName } from './visuals.tsx'

type SettingsTab = 'profile' | 'appearance' | 'account' | 'privacy'

const tabs: { key: SettingsTab; title: string; icon: IconName }[] = [
  { key: 'profile', title: 'Mon profil', icon: 'user' },
  { key: 'appearance', title: 'Apparence', icon: 'palette' },
  { key: 'account', title: 'Compte et sécurité', icon: 'lock' },
  { key: 'privacy', title: 'Confidentialité', icon: 'shield' },
]

const photoFormats = ['image/jpeg', 'image/png', 'image/webp']

async function prepareAvatar(file: File): Promise<string> {
  const src = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight))
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Le navigateur ne peut pas préparer la photo.')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/webp', 0.88)
  } finally {
    URL.revokeObjectURL(src)
  }
}

export function Settings({ identity, profile, me, onChange, onBack, onLogout }: {
  identity: Identity
  profile: Profile
  me: Member
  onChange: (patch: Partial<Profile>) => void
  onBack: () => void
  onLogout: () => void
}) {
  const [tab, setTab] = useState<SettingsTab>('profile')
  const [draft, setDraft] = useState({ name: profile.name, bio: profile.bio, avatar: profile.avatar })
  const [feedback, setFeedback] = useState('')
  const [photoError, setPhotoError] = useState('')
  const [photoLoading, setPhotoLoading] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const preview = { ...me, name: draft.name || profile.name, avatar: draft.avatar }
  const dirty = draft.name !== profile.name || draft.bio !== profile.bio || draft.avatar !== profile.avatar

  async function changePhoto(event: TargetedEvent<HTMLInputElement, Event>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setFeedback('')
    if (!photoFormats.includes(file.type)) {
      setPhotoError('Choisis une image JPG, PNG ou WebP.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError('La photo doit faire 5 Mo maximum.')
      return
    }
    setPhotoError('')
    setPhotoLoading(true)
    try {
      const avatar = await prepareAvatar(file)
      setDraft((current) => ({ ...current, avatar }))
    } catch {
      setPhotoError('Cette image ne peut pas être ouverte.')
    } finally {
      setPhotoLoading(false)
    }
  }

  function saveProfile(event: TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = draft.name.trim()
    if (!name || photoLoading) return
    const updated = { ...draft, name, bio: draft.bio.trim() }
    onChange(updated)
    setDraft(updated)
    setFeedback('Profil enregistré.')
  }

  function switchTab(next: SettingsTab) {
    setFeedback('')
    setTab(next)
  }

  return <main class="panel settings" aria-label="Paramètres">
    <aside class="settings-nav">
      <button type="button" class="button back-button" onClick={onBack}><Icon name="arrowLeft" /> Messagerie</button>
      <h2>Paramètres</h2>
      <nav aria-label="Sections des paramètres">
        {tabs.map((item) => <button key={item.key} type="button" aria-pressed={tab === item.key}
          class="settings-tab" onClick={() => switchTab(item.key)}><Icon name={item.icon} />{item.title}</button>)}
      </nav>
    </aside>
    <section class="settings-main">
      {tab === 'profile' && <form class="settings-section" onSubmit={saveProfile}>
        <h1>Mon profil</h1>
        <p class="settings-subtitle">Personnalise ton profil dans Senzio.</p>
        <div class="profile-preview">
          <div class="profile-banner" />
          <div class="profile-preview-body">
            <Avatar member={preview} size="large" presence={profile.presenceVisibility !== 'hidden'} />
            <div class="min-width"><strong>{preview.name}</strong><span>{identity.email}</span></div>
          </div>
        </div>
        <div class="settings-box">
          <div class="settings-row">
            <div><strong>Photo de profil</strong><small>JPG, PNG ou WebP, jusqu’à 5 Mo.</small></div>
            <div class="button-row">
              <input ref={fileInput} type="file" accept={photoFormats.join(',')} hidden
                onChange={(event) => { void changePhoto(event) }} />
              <button type="button" class="button" disabled={photoLoading} onClick={() => fileInput.current?.click()}>
                <Icon name="image" /> {photoLoading ? 'Chargement…' : 'Changer la photo'}
              </button>
              {draft.avatar && <button type="button" class="button button-muted"
                onClick={() => { setDraft({ ...draft, avatar: null }); setPhotoError(''); setFeedback('') }}>Retirer</button>}
            </div>
          </div>
          {photoError && <p class="form-error" role="alert">{photoError}</p>}
          <label class="field">Nom affiché
            <input maxLength={60} required value={draft.name} onInput={(event) => {
              setDraft({ ...draft, name: event.currentTarget.value })
              setFeedback('')
            }} />
          </label>
          <label class="field">Bio
            <textarea maxLength={200} rows={3} value={draft.bio} onInput={(event) => {
              setDraft({ ...draft, bio: event.currentTarget.value })
              setFeedback('')
            }} placeholder="Quelques mots sur toi" />
          </label>
        </div>
        <div class="settings-actions">
          <p role="status">{feedback}</p>
          <button type="button" class="button" disabled={!dirty || photoLoading} onClick={() => {
            setDraft({ name: profile.name, bio: profile.bio, avatar: profile.avatar })
            setPhotoError('')
            setFeedback('')
          }}>Annuler</button>
          <button type="submit" class="button button-primary" disabled={!dirty || !draft.name.trim() || photoLoading}>Enregistrer</button>
        </div>
      </form>}

      {tab === 'appearance' && <div class="settings-section">
        <h1>Apparence</h1>
        <p class="settings-subtitle">Choisis le style de ta messagerie.</p>
        <fieldset class="settings-box">
          <legend>Couleur d’accent</legend>
          <div class="accent-options">
            {accents.map((accent) => <label class="accent-option" key={accent.value}>
              <input type="radio" name="accent" value={accent.value} checked={profile.accent === accent.value}
                onChange={() => { onChange({ accent: accent.value }); setFeedback('Couleur enregistrée.') }} />
              <span class={`swatch swatch-${accent.value}`}><Icon name="check" /></span>
              {accent.label}
            </label>)}
          </div>
        </fieldset>
        <div class="settings-box">
          <label class="field">Taille du texte
            <select value={profile.textSize} onChange={(event) => {
              onChange({ textSize: event.currentTarget.value as TextSize })
              setFeedback('Taille enregistrée.')
            }}>
              <option value="small">Petite</option><option value="medium">Standard</option><option value="large">Grande</option>
            </select>
          </label>
          <div class="appearance-preview"><span class="bubble">Bonjour ! Un aperçu de tes messages.</span></div>
        </div>
        <p class="settings-feedback" role="status">{feedback}</p>
      </div>}

      {tab === 'account' && <div class="settings-section">
        <h1>Compte et sécurité</h1>
        <p class="settings-subtitle">Compte Microsoft ISEN · {identity.email}</p>
        <div class="settings-box">
          <h2><Icon name="lock" /> Mot de passe</h2>
          <p>Microsoft gère les identifiants de ton compte ISEN.</p>
          <a class="button" href="https://mysignins.microsoft.com/security-info" target="_blank" rel="noopener noreferrer">
            Changer mon mot de passe <Icon name="external" />
          </a>
        </div>
        <div class="settings-box">
          <h2><Icon name="monitor" /> Sessions</h2>
          <div class="settings-row">
            <div><strong>Ce navigateur</strong><small>Session Senzio actuelle</small></div>
            <button type="button" class="button button-danger" onClick={onLogout}><Icon name="logout" /> Se déconnecter ici</button>
          </div>
          <p>Le portail Microsoft permet de consulter les connexions récentes et d’utiliser « Se déconnecter partout ».</p>
          <div class="button-row">
            <a class="button" href="https://mysignins.microsoft.com/" target="_blank" rel="noopener noreferrer">
              Voir l’activité récente <Icon name="external" />
            </a>
            <a class="button" href="https://myaccount.microsoft.com/" target="_blank" rel="noopener noreferrer">
              Gérer mes sessions Microsoft <Icon name="external" />
            </a>
          </div>
        </div>
      </div>}

      {tab === 'privacy' && <div class="settings-section">
        <h1>Confidentialité</h1>
        <p class="settings-subtitle">Choisis qui pourra voir ta présence dans Senzio.</p>
        <div class="settings-box">
          <label class="field">Qui peut voir mon statut en ligne ?
            <select value={profile.presenceVisibility} onChange={(event) => {
              onChange({ presenceVisibility: event.currentTarget.value as PresenceVisibility })
              setFeedback('Préférence enregistrée sur ce navigateur.')
            }}>
              <option value="all">Tous les utilisateurs de Senzio</option>
              <option value="conversations">Membres de mes conversations</option>
              <option value="hidden">Personne</option>
            </select>
          </label>
          <p>La préférence s’applique à l’affichage local. Sa diffusion aux autres utilisateurs sera raccordée au serveur de présence.</p>
        </div>
        <p class="settings-feedback" role="status">{feedback}</p>
      </div>}
    </section>
  </main>
}
