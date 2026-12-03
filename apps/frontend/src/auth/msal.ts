import {
  PublicClientApplication,
  LogLevel,
  type Configuration,
  type PopupRequest,
  type SilentRequest,
} from '@azure/msal-browser'

const clientId = import.meta.env.VITE_AZURE_CLIENT_ID as string | undefined
const tenantId = (import.meta.env.VITE_AZURE_TENANT_ID as string | undefined) || 'common'
const senzApiClientId = import.meta.env.VITE_SENZIO_API_CLIENT_ID
export const senzApiScope = import.meta.env.VITE_SENZIO_API_BASE_URL && senzApiClientId
  ? `api://${senzApiClientId}/access_as_user` : undefined

export const isAuthConfigured = Boolean(clientId)

const config: Configuration = {
  auth: {
    clientId: clientId ?? '00000000-0000-0000-0000-000000000000',
    // "ID de l'annuaire (locataire)" ; "common" si le compte est multi-tenant / personnel
    authority: `https://login.microsoftonline.com/${tenantId}`,
    // Doit correspondre EXACTEMENT à un "URI de redirection" de type SPA dans Entra ID
    redirectUri: window.location.origin,
    postLogoutRedirectUri: window.location.origin,
  },
  cache: {
    cacheLocation: 'sessionStorage',
  },
  system: {
    loggerOptions: {
      logLevel: LogLevel.Warning,
      loggerCallback: (level, message, containsPii) => {
        if (containsPii) return
        if (level === LogLevel.Error) console.error(message)
        else if (level === LogLevel.Warning) console.warn(message)
      },
    },
  },
}

export const msal = new PublicClientApplication(config)

// Scope exposé par notre API (Entra ID > Exposer une API > access_as_user)
export const apiScope = `api://${clientId}/access_as_user`

// Connexion : profil de l'utilisateur (Microsoft Graph)
export const loginRequest: PopupRequest = {
  scopes: ['openid', 'profile', 'email', senzApiScope ?? 'User.Read'],
  prompt: 'select_account',
}

// Jeton d'accès à envoyer à notre API (Authorization: Bearer ...).
// À utiliser avec msal.acquireTokenSilent({ ...apiRequest, account }).
// Un jeton n'est valable que pour une seule ressource : on le demande
// séparément du jeton Microsoft Graph de la connexion.
export const apiRequest: Pick<SilentRequest, 'scopes'> = {
  scopes: [apiScope],
}
