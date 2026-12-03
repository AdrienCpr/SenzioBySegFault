import { useMemo } from 'preact/hooks'
import { useAuth } from './auth/useAuth.ts'
import { isAuthConfigured, msal, senzApiScope } from './auth/msal.ts'
import { Messenger } from './chat/Messenger.tsx'
import { createChatApi } from './chat/chat-api.ts'
import { Ambience, Logo } from './chat/visuals.tsx'
import './app.css'

function MicrosoftLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  )
}

export function App() {
  const { ready, account, error, login, logout } = useAuth()
  const identity = useMemo(() => account && {
    id: account.homeAccountId,
    name: account.name ?? account.username,
    email: account.username,
  }, [account])
  const api = useMemo(() => {
    const address = import.meta.env.VITE_SENZIO_API_BASE_URL
    const scope = senzApiScope
    if (!account || !address || !scope) return undefined

    try {
      const url = new URL(address, location.origin)
      const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) ||
        url.username || url.password || url.search || url.hash) return undefined
      return createChatApi(url, async () => {
        const result = await msal.acquireTokenSilent({ account, scopes: [scope] })
        return result.accessToken
      })
    } catch {
      return undefined
    }
  }, [account])

  if (identity) return <Messenger key={identity.id} identity={identity} api={api} error={error} logout={logout} />

  if (!ready) {
    return (
      <main class="auth-shell">
        <Ambience />
        <div class="spinner" role="status" aria-label="Chargement" />
      </main>
    )
  }

  return (
    <main class="auth-shell">
      <Ambience />
      <section class="panel auth-card">
        <div class="brand"><Logo /><span>Senzio</span></div>
        <h1>Bienvenue sur Senzio</h1>
        <p class="muted">Connecte-toi pour accéder à la messagerie.</p>

        <button type="button" class="button microsoft-button" onClick={login} disabled={!isAuthConfigured}>
          <MicrosoftLogo />
          Se connecter avec Microsoft
        </button>

        {!isAuthConfigured && (
          <p class="auth-alert" role="alert">
            Configuration manquante : renseignez <code>VITE_AZURE_CLIENT_ID</code> et{' '}
            <code>VITE_AZURE_TENANT_ID</code> dans <code>.env</code>.
          </p>
        )}
        {error && (
          <p class="auth-alert" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  )
}
