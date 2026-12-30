/**
 * True only the first time it is called for this key and user in the tab's
 * session. Used for once-per-login notices (React may run an effect twice,
 * and the user object can be refreshed, which re-ran the stock warning).
 */
export function onceForSession(key: string, userId: number | string | undefined): boolean {
  const k = `once:${key}:${userId ?? ''}`;
  try {
    if (sessionStorage.getItem(k)) return false;
    sessionStorage.setItem(k, '1');
  } catch { /* storage unavailable: show it */ }
  return true;
}
