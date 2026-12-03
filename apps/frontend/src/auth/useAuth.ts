import { useEffect, useState } from 'preact/hooks'
import { EventType, type AccountInfo } from '@azure/msal-browser'
import { isAuthConfigured, loginRequest, msal } from './msal.ts'

export type AuthState = {
  ready: boolean
  account: AccountInfo | null
  error: string | null
  login: () => Promise<void>
  logout: () => Promise<void>
}

export function useAuth(): AuthState {
  const [ready, setReady] = useState(false)
  const [account, setAccount] = useState<AccountInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isAuthConfigured) {
      setReady(true)
      return
    }
    let cancelled = false

    const callbackId = msal.addEventCallback((event) => {
      if (event.eventType === EventType.LOGIN_SUCCESS) {
        const acc = msal.getActiveAccount() ?? msal.getAllAccounts()[0] ?? null
        if (acc) setAccount(acc)
      }
    })

    ;(async () => {
      try {
        await msal.initialize()
        // Traite le retour de Microsoft (après redirection)
        const result = await msal.handleRedirectPromise()
        if (result?.account) msal.setActiveAccount(result.account)
        const acc = msal.getActiveAccount() ?? msal.getAllAccounts()[0] ?? null
        if (acc) msal.setActiveAccount(acc)
        if (!cancelled) setAccount(acc)
      } catch (e) {
        if (!cancelled) setError(readableError(e))
      } finally {
        if (!cancelled) setReady(true)
      }
    })()

    return () => {
      cancelled = true
      if (callbackId) msal.removeEventCallback(callbackId)
    }
  }, [])

  const login = async () => {
    setError(null)
    try {
      await msal.loginRedirect(loginRequest)
    } catch (e) {
      setError(readableError(e))
    }
  }

  const logout = async () => {
    try {
      await msal.logoutRedirect({ account: account ?? undefined })
    } catch (e) {
      setError(readableError(e))
    }
  }

  return { ready, account, error, login, logout }
}

function readableError(e: unknown): string {
  if (e && typeof e === 'object' && 'errorMessage' in e) {
    return String((e as { errorMessage: unknown }).errorMessage)
  }
  return e instanceof Error ? e.message : 'Une erreur est survenue.'
}
