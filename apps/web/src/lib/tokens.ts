// Who is signed in belongs to one browser tab, never to the whole browser. Storage shared between tabs let the last
// person to sign in take over every other tab. Closing the tab signs the person out.
const ACCESS = 'hotelos_access_token';
const REFRESH = 'hotelos_refresh_token';
const ACTIVE = 'hotelos_last_active';
export const AUTH_STORE = 'hotelos-auth';

const tab = () => (typeof window === 'undefined' ? null : window.sessionStorage);

// Sign-ins saved for the whole browser by earlier versions must not stay usable
if (typeof window !== 'undefined') {
  try { [ACCESS, REFRESH, AUTH_STORE].forEach(k => window.localStorage.removeItem(k)); } catch { }
}

export const getAccessToken = () => tab()?.getItem(ACCESS) ?? null;
export const getRefreshToken = () => tab()?.getItem(REFRESH) ?? null;
// `byPerson` is false for the silent renewal, which must not count as someone using the page.
export function setTokens(t: { accessToken: string; refreshToken: string }, byPerson = true) {
  tab()?.setItem(ACCESS, t.accessToken);
  tab()?.setItem(REFRESH, t.refreshToken);
  if (byPerson) markActive();
}
export function clearSession() {
  [ACCESS, REFRESH, AUTH_STORE, ACTIVE].forEach(k => tab()?.removeItem(k));
}

export const markActive = () => tab()?.setItem(ACTIVE, String(Date.now()));

export const IDLE_MINUTES = 10 * 60;

export function idleTooLong(): boolean {
  const last = Number(tab()?.getItem(ACTIVE));
  return !!last && Date.now() - last > IDLE_MINUTES * 60_000;
}
