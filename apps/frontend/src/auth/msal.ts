import {
  PublicClientApplication,
  LogLevel,
  type Configuration,
  type PopupRequest,
  type SilentRequest,
} from '@azure/msal-browser'

const clientId = import.meta.env.VITE_AZURE_CLIENT_ID as string | undefined
const tenantId = (import.meta.env.VITE_AZURE_TENANT_ID as string | undefined) || 'common'
const apiClientId = import.meta.env.VITE_SENZIO_API_CLIENT_ID?.trim() || clientId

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

// L’API peut être exposée par la même inscription Entra ou une inscription dédiée.
export const apiRequest: Pick<SilentRequest, 'scopes'> | undefined =
  import.meta.env.VITE_SENZIO_API_BASE_URL && apiClientId
    ? { scopes: [`api://${apiClientId}/access_as_user`] } : undefined

export const loginRequest: PopupRequest = {
  scopes: ['openid', 'profile', 'email', ...(apiRequest?.scopes ?? ['User.Read'])],
  prompt: 'select_account',
}
