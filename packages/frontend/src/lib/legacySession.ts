/**
 * Earlier versions kept the token in localStorage, readable by any script on
 * the page. Hand it to the server once to become the httpOnly cookie, then
 * forget it, so people signed in during the upgrade stay signed in.
 */
export async function adoptLegacyToken(): Promise<void> {
  const legacy = localStorage.getItem('token');
  if (!legacy) return;
  localStorage.removeItem('token');
  try {
    const r = await fetch('/api/auth/session', { method: 'POST', headers: { Authorization: `Bearer ${legacy}` } });
    if (!r.ok) localStorage.removeItem('user');
  } catch { /* offline: the next request will ask to sign in again */ }
}
