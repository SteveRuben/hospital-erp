import { useState, useContext } from 'react';
import { AuthContext } from '../App';
import { useSnackbar } from './Snackbar';
import { setMyMentionHandle } from '../services/api';
import { t } from '../i18n';

/**
 * Small modal where a user picks their custom @-handle.
 *
 * When set, the handle becomes an alternate way to be @-mentioned (in
 * notes, chat messages, etc.) in addition to the login `username`. The
 * displayed name in chips stays prenom+nom — the handle is just a typing
 * shortcut for whoever's writing the mention.
 *
 * Validation:
 *   - 2-50 chars, [a-zA-Z0-9._-]
 *   - case-insensitive uniqueness enforced by the DB partial unique index
 *
 * Clear (empty input) removes the custom handle, falling back to username.
 */

interface Props { onClose: () => void }

export default function MentionHandleDialog({ onClose }: Props) {
  const { user, login } = useContext(AuthContext);
  const { showSnackbar } = useSnackbar();
  const [value, setValue] = useState(user?.mention_handle ?? '');
  const [saving, setSaving] = useState(false);
  const HANDLE_RE = /^[a-zA-Z0-9._-]{2,50}$/;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (v.length > 0 && !HANDLE_RE.test(v)) {
      showSnackbar(t('handle.invalid'), 'warning');
      return;
    }
    setSaving(true);
    try {
      const { data } = await setMyMentionHandle(v.length === 0 ? null : v);
      if (user) {
        const token = localStorage.getItem('token') || '';
        login({ ...user, mention_handle: data.mention_handle }, token);
      }
      showSnackbar(data.mention_handle ? t('handle.set', { handle: data.mention_handle }) : t('handle.cleared'), 'success');
      onClose();
    } catch (err: unknown) {
      showSnackbar((err as { response?: { data?: { error?: string } } })?.response?.data?.error || t('common.error'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-container" role="dialog" aria-modal="true" aria-labelledby="handle-title" onClick={e => e.stopPropagation()} onSubmit={handleSave}>
        <div className="modal-header"><h3 id="handle-title">{t('handle.title')}</h3><button type="button" className="btn-icon" onClick={onClose} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
        <div className="modal-body">
          <p className="text-muted text-sm mb-2">{t('handle.intro', { username: user?.username ?? '' })}</p>
          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="handle-input">{t('handle.label')}</label>
            <div className="handle-input">
              <span aria-hidden="true">@</span>
              <input
                id="handle-input"
                type="text"
                className="form-input"
                value={value}
                onChange={e => setValue(e.target.value)}
                placeholder={user?.username}
                maxLength={50}
                autoFocus
              />
            </div>
            <div className="field-hint">{t('handle.empty_hint', { username: user?.username ?? '' })}</div>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t('common.save')}</button>
        </div>
      </form>
    </div>
  );
}
