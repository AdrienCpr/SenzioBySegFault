import { useAuth } from './auth/useAuth.ts'
import { isAuthConfigured } from './auth/msal.ts'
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

  if (!ready) {
    return (
      <main class="shell">
        <div class="spinner" role="status" aria-label="Chargement" />
      </main>
    )
  }

  if (account) {
    const initials = (account.name ?? account.username)
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]!.toUpperCase())
      .join('')

    return (
      <main class="shell">
        <section class="card">
          <div class="avatar" aria-hidden="true">{initials}</div>
          <h1>Bonjour {account.name?.split(' ')[0] ?? ''} 👋</h1>
          <p class="muted">Vous êtes connecté en tant que</p>
          <p class="email">{account.username}</p>
          <button type="button" class="btn btn-secondary" onClick={logout}>
            Se déconnecter
          </button>
        </section>
      </main>
    )
  }

  return (
    <main class="shell">
      <section class="card">
        <div class="brand">Senzio</div>
        <h1>Bienvenue</h1>
        <p class="muted">Connectez-vous avec votre compte Microsoft pour accéder à l'application.</p>

        <button type="button" class="btn btn-ms" onClick={login} disabled={!isAuthConfigured}>
          <MicrosoftLogo />
          Se connecter avec Microsoft
        </button>

        {!isAuthConfigured && (
          <p class="alert" role="alert">
            Configuration manquante : renseignez <code>VITE_AZURE_CLIENT_ID</code> et{' '}
            <code>VITE_AZURE_TENANT_ID</code> dans <code>.env</code>.
          </p>
        )}
        {error && (
          <p class="alert" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  )
}
