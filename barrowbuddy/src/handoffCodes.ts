export type HandoffKind = 'pickup' | 'return'

const tokenPattern = /^[A-Za-z0-9_-]{16,64}$/

/** The token in a scanned /handoff?t=… link, read before the app replaces the URL. */
export function readHandoffToken() {
  if (window.location.pathname.replace(/\/$/, '') !== '/handoff') return null
  const token = new URLSearchParams(window.location.search).get('t')
  return token && tokenPattern.test(token) ? token : null
}

/**
 * The link a QR code opens. A phone can't reach a laptop's localhost, so set VITE_PUBLIC_APP_URL
 * to the deployed site when demoing from a local server.
 */
export function handoffLink(token: string) {
  const configured = (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined)?.trim().replace(/\/$/, '')
  return `${configured || window.location.origin}/handoff?t=${encodeURIComponent(token)}`
}

export function formatCode(code: string) {
  return `${code.slice(0, 3)} ${code.slice(3)}`
}

export const handoffWords = {
  pickup: { noun: 'pickup', done: 'Picked up', confirm: 'Confirm pickup' },
  return: { noun: 'return', done: 'Returned', confirm: 'Confirm return' },
} as const
