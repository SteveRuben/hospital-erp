import { useState, useEffect, useRef, useCallback, useContext } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import { AuthContext } from '../App';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import MentionTextarea from '../components/MentionTextarea';
import MentionContent from '../components/MentionContent';
import {
  listMyChannels, getMessages, postMessage, markChannelRead, deleteChatMessage,
  createChannel, lookupUsers, getChannelReceipts,
  type ChatChannel, type ChatMessage, type UserLookup, type ChannelReceipt,
} from '../services/api';
import { intlLocale, t } from '../i18n';
import { withIncoming } from '../lib/chatIncoming';
import { inTz } from '../lib/hospitalTime';

/**
 * Staff chat page. Channels in a left sidebar, messages in the main area,
 * input at the bottom. Socket.IO is the live transport; if it's down the
 * page still works through pure REST (manual refresh on focus).
 * On a phone the list and the conversation take the screen in turn.
 */

const CHANNEL_ICON: Record<string, string> = { dm: 'bi-person', service: 'bi-building', garde: 'bi-shield', custom: 'bi-hash' };
const errorOf = (err: unknown, fallback: string) => (err as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;
const roleName = (role: string) => { const k = `roles.${role}`; return t(k) === k ? role : t(k); };

export default function Chat() {
  const { user } = useContext(AuthContext);
  const { channelId: channelIdParam } = useParams<{ channelId?: string }>();
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [activeId, setActiveId] = useState<number | null>(channelIdParam ? Number(channelIdParam) : null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [receipts, setReceipts] = useState<ChannelReceipt[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [showNewChannel, setShowNewChannel] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  // The socket handlers are registered once; they read the open channel here,
  // not from a stale closure (live messages never showed after switching).
  const activeIdRef = useRef<number | null>(activeId);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';

  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);

  const refreshChannels = useCallback(async () => {
    try { const { data } = await listMyChannels(); setChannels(data); }
    catch { /* axios interceptor handles 401 */ }
  }, []);

  // Initial channels load + URL sync
  useEffect(() => { refreshChannels(); }, [refreshChannels]);
  useEffect(() => { setActiveId(channelIdParam ? Number(channelIdParam) : null); }, [channelIdParam]);

  // Socket.IO setup. Single connection for the page.
  useEffect(() => {
    if (!localStorage.getItem('user')) return;
    // Authenticated by the httpOnly session cookie.
    const socket = io({ path: '/socket.io', transports: ['websocket', 'polling'], withCredentials: true });
    socketRef.current = socket;
    // Rooms do not survive a reconnection: join the open channel again.
    socket.on('connect', () => { if (activeIdRef.current) socket.emit('chat:subscribe', activeIdRef.current); });
    socket.on('chat_message', (m: ChatMessage) => {
      setMessages(prev => withIncoming(prev, m, activeIdRef.current));
      if (m.channelId !== activeIdRef.current) refreshChannels();
    });
    socket.on('chat_message_deleted', (payload: { id: number }) => {
      setMessages(prev => prev.filter(m => m.id !== payload.id));
    });
    socket.on('channels_dirty', () => { refreshChannels(); });
    // Auth rejection (expired or ended session): stop the reconnect loop —
    // the axios interceptor already redirects to /login.
    socket.on('connect_error', (err: Error) => {
      if (err?.message?.includes('Token')) socket.disconnect();
    });
    return () => { socket.disconnect(); socketRef.current = null; };
  }, [refreshChannels]);

  // Subscribe to the active channel's room
  useEffect(() => {
    const s = socketRef.current;
    if (!s || !activeId) return;
    s.emit('chat:subscribe', activeId);
    return () => { s.emit('chat:unsubscribe', activeId); };
  }, [activeId]);

  // Read receipts in real time: the server emits 'chat_read' when a member
  // reads the channel.
  useEffect(() => {
    const s = socketRef.current;
    if (!s) return;
    const onRead = (p: { channelId: number; userId: number; lastReadAt: string }) => {
      if (p.channelId !== activeId) return;
      setReceipts(prev => prev.some(r => r.user_id === p.userId)
        ? prev.map(r => r.user_id === p.userId ? { ...r, last_read_at: p.lastReadAt } : r)
        : [...prev, { user_id: p.userId, nom: null, prenom: null, last_read_at: p.lastReadAt }]);
    };
    s.on('chat_read', onRead);
    return () => { s.off('chat_read', onRead); };
  }, [activeId]);

  // Load messages when the active channel changes, and mark as read
  useEffect(() => {
    if (!activeId) { setMessages([]); return; }
    let alive = true;
    (async () => {
      try {
        const { data } = await getMessages(activeId);
        if (!alive) return;
        setMessages(data);
        await markChannelRead(activeId);
        refreshChannels();
      } catch { /* ignore */ }
    })();
    return () => { alive = false; };
  }, [activeId, refreshChannels]);

  // Receipts: polled as a safety net (a member offline when we read).
  useEffect(() => {
    if (!activeId) { setReceipts([]); return; }
    let alive = true;
    const fetchReceipts = () => getChannelReceipts(activeId)
      .then(r => { if (alive) setReceipts(r.data); })
      .catch(() => { /* ignore */ });
    fetchReceipts();
    const timer = setInterval(fetchReceipts, 30000);
    return () => { alive = false; clearInterval(timer); };
  }, [activeId, messages.length]);

  // Auto-scroll to bottom on new messages
  useEffect(() => { messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' }); }, [messages]);

  const openChannel = (id: number | null) => {
    setActiveId(id);
    navigate(id ? `/app/chat/${id}` : '/app/chat');
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!draft.trim() || !activeId || sending) return;
    setSending(true);
    try {
      await postMessage(activeId, draft.trim());
      setDraft('');
      // The socket pushes our own message back, but pull a fresh page in case
      // it is not connected.
      const { data } = await getMessages(activeId);
      setMessages(data);
    } catch (err) {
      showSnackbar(errorOf(err, t('chat.send_error')), 'error');
    } finally { setSending(false); }
  };

  const handleDelete = async (id: number) => {
    const ok = await confirm({ message: t('chat.delete_confirm'), variant: 'danger' });
    if (!ok) return;
    try { await deleteChatMessage(id); setMessages(prev => prev.filter(m => m.id !== id)); }
    catch (err) { showSnackbar(errorOf(err, t('common.error')), 'error'); }
  };

  const activeChannel = channels.find(c => c.id === activeId);
  const ordered = [...messages].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  // Read receipt under my latest message only.
  const others = receipts.filter(r => r.user_id !== user?.id);
  const myLastId = [...ordered].reverse().find(m => m.author.id === user?.id)?.id;
  const readByCount = (createdAt: string) =>
    others.filter(r => r.last_read_at && new Date(r.last_read_at).getTime() >= new Date(createdAt).getTime()).length;
  const receiptText = (createdAt: string) => {
    const n = readByCount(createdAt);
    const total = others.length;
    if (n === 0) return t('chat.sent');
    if (total === 1) return t('chat.read');
    return n === total ? t('chat.read_by_all', { total }) : t('chat.read_by', { n, total });
  };

  return (
    <div>
      <nav className="breadcrumb"><Link to="/app">{t('common.home')}</Link><span className="breadcrumb-separator">/</span><span>{t('chat.title')}</span></nav>
      <div className={`chat-layout${activeId ? ' chat-has-active' : ''}`}>
        <aside className="tile chat-sidebar" aria-label={t('chat.channels')}>
          <div className="d-flex justify-between align-center mb-1">
            <h2 className="card-section-title">{t('chat.channels')}</h2>
            <button className="btn-icon" title={t('chat.new_channel')} aria-label={t('chat.new_channel')} onClick={() => setShowNewChannel(true)}><i className="bi bi-plus-lg"></i></button>
          </div>
          <ul className="chat-channel-list">
            {channels.length === 0 && <li className="text-muted text-xs text-center chat-empty">{t('chat.no_channels')}</li>}
            {channels.map(c => (
              <li key={c.id}>
                <button type="button" className={`chat-channel${activeId === c.id ? ' chat-channel-active' : ''}`} aria-current={activeId === c.id ? 'true' : undefined} onClick={() => openChannel(c.id)}>
                  <span className="chat-channel-name"><i className={`bi ${CHANNEL_ICON[c.type] ?? 'bi-hash'}`} aria-hidden="true"></i>{c.name}</span>
                  {c.unread > 0 && <span className="chat-unread" aria-label={t('chat.unread', { n: c.unread })}>{c.unread}</span>}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="tile chat-main" aria-label={activeChannel?.name ?? t('chat.title')}>
          {!activeChannel ? (
            <div className="chat-placeholder">
              <i className="bi bi-chat-dots" aria-hidden="true"></i>
              <div>{t('chat.pick_channel')}</div>
            </div>
          ) : (
            <>
              <header className="chat-head">
                <button type="button" className="btn-icon chat-back" onClick={() => openChannel(null)} aria-label={t('chat.back_to_channels')}><i className="bi bi-arrow-left"></i></button>
                <div>
                  <h1 className="chat-title"><i className={`bi ${CHANNEL_ICON[activeChannel.type] ?? 'bi-hash'}`} aria-hidden="true"></i>{activeChannel.name}</h1>
                  {activeChannel.description && <div className="text-muted text-xs">{activeChannel.description}</div>}
                </div>
              </header>
              <div className="chat-messages" aria-live="polite">
                {ordered.length === 0 && <div className="text-muted text-center text-sm">{t('chat.no_messages')}</div>}
                {ordered.map(m => {
                  const mine = m.author.id === user?.id;
                  return (
                    <div key={m.id} className={`chat-msg${mine ? ' chat-msg-mine' : ''}`}>
                      <div className="chat-bubble">
                        {!mine && <div className="chat-author">{m.author.prenom} {m.author.nom}</div>}
                        <div className="chat-text"><MentionContent content={m.content} mentions={m.mentions} /></div>
                        <time className="chat-time" dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString(intlLocale(), inTz({ hour: '2-digit', minute: '2-digit' }))}</time>
                      </div>
                      <div className="chat-msg-meta">
                        {m.id === myLastId && mine && others.length > 0 && (
                          <span title={t('chat.receipt')}><i className={`bi ${readByCount(m.createdAt) === others.length ? 'bi-check2-all' : 'bi-check2'}`} aria-hidden="true"></i> {receiptText(m.createdAt)}</span>
                        )}
                        {(mine || isAdmin) && (
                          <button onClick={() => handleDelete(m.id)} className="btn-icon chat-delete" title={t('common.delete')} aria-label={t('common.delete')}><i className="bi bi-trash"></i></button>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>
              <form onSubmit={handleSend} className="chat-composer">
                <div className="chat-composer-input">
                  <MentionTextarea
                    rows={2}
                    value={draft}
                    onChange={setDraft}
                    placeholder={t('chat.placeholder')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                  />
                </div>
                <button type="submit" className="btn-primary" disabled={!draft.trim() || sending} aria-label={t('chat.send')} title={t('chat.send')}><i className="bi bi-send"></i></button>
              </form>
            </>
          )}
        </section>
      </div>

      {showNewChannel && <NewChannelDialog onClose={() => setShowNewChannel(false)} onCreated={(c) => { setShowNewChannel(false); refreshChannels(); openChannel(c.id); }} isAdmin={isAdmin} />}
    </div>
  );
}

function NewChannelDialog({ onClose, onCreated, isAdmin }: { onClose: () => void; onCreated: (c: ChatChannel) => void; isAdmin: boolean }) {
  const [type, setType] = useState<'custom' | 'dm'>(isAdmin ? 'custom' : 'dm');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<UserLookup[]>([]);
  const [selected, setSelected] = useState<UserLookup[]>([]);
  const [saving, setSaving] = useState(false);
  const { showSnackbar } = useSnackbar();

  useEffect(() => {
    if (search.length < 2) { setResults([]); return; }
    let cancelled = false;
    lookupUsers(search).then(({ data }) => { if (!cancelled) setResults(data.filter(u => !selected.some(s => s.id === u.id))); }).catch(() => {});
    return () => { cancelled = true; };
  }, [search, selected]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (type === 'dm' && selected.length !== 1) { showSnackbar(t('chat.dm_pick_one'), 'warning'); return; }
    if (type === 'custom' && (!name.trim() || selected.length === 0)) { showSnackbar(t('chat.custom_required'), 'warning'); return; }
    setSaving(true);
    try {
      const computedName = type === 'dm' ? `${selected[0].prenom ?? ''} ${selected[0].nom ?? ''}`.trim() || selected[0].username : name.trim();
      const { data } = await createChannel({ type, name: computedName, description: description.trim() || undefined, member_ids: selected.map(s => s.id) });
      onCreated(data);
    } catch (err) {
      showSnackbar(errorOf(err, t('chat.create_error')), 'error');
    } finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-container" role="dialog" aria-modal="true" aria-labelledby="new-channel-title" onClick={e => e.stopPropagation()} onSubmit={handleCreate}>
        <div className="modal-header"><h3 id="new-channel-title">{t('chat.new_channel')}</h3><button type="button" className="btn-icon" onClick={onClose} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
        <div className="modal-body">
          {isAdmin && (
            <div className="form-group">
              <label className="form-label" htmlFor="nc-type">{t('common.type')}</label>
              <select id="nc-type" className="form-select" value={type} onChange={e => { setType(e.target.value as 'custom' | 'dm'); setSelected([]); }}>
                <option value="custom">{t('chat.type_custom')}</option>
                <option value="dm">{t('chat.type_dm')}</option>
              </select>
            </div>
          )}
          {type === 'custom' && (
            <>
              <div className="form-group"><label className="form-label" htmlFor="nc-name">{t('chat.channel_name')}</label><input id="nc-name" className="form-input" value={name} onChange={e => setName(e.target.value)} placeholder={t('chat.channel_name_placeholder')} maxLength={200} required /></div>
              <div className="form-group"><label className="form-label" htmlFor="nc-desc">{t('chat.description')}</label><input id="nc-desc" className="form-input" value={description} onChange={e => setDescription(e.target.value)} maxLength={1000} /></div>
            </>
          )}
          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="nc-search">{type === 'dm' ? t('chat.person') : t('chat.members')}</label>
            {selected.length > 0 && (
              <ul className="tag-list mb-1">
                {selected.map(u => (
                  <li key={u.id} className="tag tag-blue">
                    {u.prenom} {u.nom}
                    <button type="button" className="tag-remove" onClick={() => setSelected(prev => prev.filter(s => s.id !== u.id))} aria-label={t('chat.remove_member', { name: `${u.prenom ?? ''} ${u.nom ?? ''}`.trim() || u.username })}>×</button>
                  </li>
                ))}
              </ul>
            )}
            <div className="typeahead">
              <input id="nc-search" className="form-input" placeholder={t('chat.search_people')} value={search} onChange={e => setSearch(e.target.value)} autoComplete="off" />
              {results.length > 0 && (
                <ul className="typeahead-menu" role="listbox">
                  {results.map(u => (
                    <li key={u.id}>
                      <button type="button" className="typeahead-item" onClick={() => { setSelected(prev => type === 'dm' ? [u] : [...prev, u]); setSearch(''); setResults([]); }}>
                        <strong>{u.prenom} {u.nom}</strong> <span className="text-muted">@{u.username} · {roleName(u.role)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t('common.create')}</button>
        </div>
      </form>
    </div>
  );
}
