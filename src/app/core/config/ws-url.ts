import { environment } from 'src/environments/environment';

/** Close code the backend uses when the account's sessions were revoked (password change, deactivation). */
export const SESSION_REVOKED_CLOSE_CODE = 4401;

/**
 * Absolute ws:// or wss:// URL of the ticket channel. In production apiUrl is relative ("/api"):
 * older Safari, Firefox and Chromium versions reject a relative URL in the WebSocket constructor,
 * so it is resolved against the page origin (wss:// on an https page).
 */
export function ticketSocketUrl(
  token: string,
  apiUrl: string = environment.apiUrl,
  location: Pick<Location, 'protocol' | 'host'> = window.location
): string {
  const httpBase = /^https?:\/\//i.test(apiUrl)
    ? apiUrl
    : `${location.protocol}//${location.host}${apiUrl.startsWith('/') ? '' : '/'}${apiUrl}`;
  const wsBase = httpBase.replace(/^http/i, 'ws').replace(/\/api\/?$/, '');
  return `${wsBase}/ws/tickets?token=${encodeURIComponent(token)}`;
}
