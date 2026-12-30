import { useState, useContext, useEffect } from 'react';
import { AuthContext } from '../App';
import { useSnackbar } from './Snackbar';
import api from '../services/api';
import { t } from '../i18n';

/**
 * Turn two-factor sign-in on (QR code, then a first code to confirm) or off
 * (password and a current code, as the server requires). The profile linked
 * to the admin security page, which neither non-admins could open nor did it
 * offer this.
 */
interface Props { onClose: () => void }

const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } })?.response?.data?.error || t('common.error');

export default function MfaDialog({ onClose }: Props) {
  const { user, login } = useContext(AuthContext);
  const { showSnackbar } = useSnackbar();
  const enabled = !!user?.mfa_enabled;
  const [setup, setSetup] = useState<{ qrCode: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (enabled) return;
    api.post('/auth/mfa/setup').then(({ data }) => setSetup({ qrCode: data.qrCode, secret: data.secret })).catch(err => setError(errorOf(err)));
  }, [enabled]);

  const markUser = (mfa_enabled: boolean) => {
    if (user) login({ ...user, mfa_enabled }, localStorage.getItem('token') || '');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (enabled) {
        await api.post('/auth/mfa/disable', { password, mfa_token: code });
        markUser(false);
        showSnackbar(t('mfa.disabled'), 'success');
      } else {
        await api.post('/auth/mfa/verify', { token: code });
        markUser(true);
        showSnackbar(t('mfa.enabled'), 'success');
      }
      onClose();
    } catch (err) { setError(errorOf(err)); }
    finally { setBusy(false); }
  };

  const codeOk = /^\d{6}$/.test(code);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-container" role="dialog" aria-modal="true" aria-labelledby="mfa-title" onClick={e => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-header">
          <h3 id="mfa-title">{enabled ? t('mfa.disable_title') : t('mfa.enable_title')}</h3>
          <button type="button" className="btn-icon" onClick={onClose} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button>
        </div>
        <div className="modal-body">
          {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-circle"></i><span>{error}</span></div>}

          {!enabled && (
            <>
              <p className="text-muted text-sm mb-2">{t('mfa.scan_hint')}</p>
              {setup ? (
                <div className="mfa-qr">
                  <img src={setup.qrCode} alt={t('mfa.qr_alt')} width={180} height={180} />
                  <div className="text-xs text-muted">{t('mfa.manual_key')}</div>
                  <code className="mfa-secret" data-testid="mfa-secret">{setup.secret}</code>
                </div>
              ) : !error && <div className="loading"><div className="spinner"></div></div>}
            </>
          )}

          {enabled && (
            <div className="form-group">
              <label className="form-label" htmlFor="mfa-pwd">{t('auth.password')}</label>
              <input id="mfa-pwd" type="password" className="form-input" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required autoFocus />
            </div>
          )}

          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="mfa-code">{t('mfa.code_label')}</label>
            <input id="mfa-code" className="form-input field-narrow mono" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus={!enabled} />
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button type="submit" className={enabled ? 'btn-danger' : 'btn-primary'} data-testid="mfa-submit" disabled={busy || !codeOk || (enabled ? !password : !setup)}>
            {busy ? t('common.saving') : enabled ? t('mfa.disable_submit') : t('mfa.enable_submit')}
          </button>
        </div>
      </form>
    </div>
  );
}
