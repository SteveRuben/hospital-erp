/** A message pushed by the live connection, applied to the open channel's
 *  list (newest first). Returns `prev` itself when nothing changes. */
export function withIncoming<M extends { id: number; channelId: number }>(prev: M[], m: M, activeId: number | null): M[] {
  if (activeId === null || m.channelId !== activeId) return prev;
  if (prev.some(p => p.id === m.id)) return prev;
  return [m, ...prev];
}
