import { useState, useContext } from 'react';
import { useNavigate, Navigate, Link } from 'react-router-dom';
import { AuthContext } from '../App';
import api from '../services/api';
import { useTranslation } from '../i18n';
import { passwordValid } from '../lib/passwordRules';
import { PasswordChecklist } from '../components/PasswordChecklist';

export default function ChangePassword() {
  const { t } = useTranslation();
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const { user, loading: authLoading, login } = useContext(AuthContext);
  const navigate = useNavigate();

  // Only reachable while authenticated — an anonymous visitor is bounced to
  // login (the change-password API would 401 anyway).
  if (!authLoading && !user) return <Navigate to="/login" replace />;

  const forced = !!user?.must_change_password;
  // Same five rules as the server, plus the confirmation.
  const allValid = passwordValid(newPwd) && newPwd === confirmPwd && oldPwd.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allValid) return;
    setError(''); setLoading(true);
    try {
      const { data } = await api.post('/auth/change-password', { old_password: oldPwd, new_password: newPwd });
      setSuccess(true);
      // The change ends every session, this one included: carry on with the
      // fresh token the server hands back.
      if (user) login({ ...user, must_change_password: false }, data.token);
      setTimeout(() => navigate('/app'), 1500);
    } catch (err: unknown) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || t('auth.change_password_error'));
    } finally { setLoading(false); }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <i className="bi bi-shield-lock login-logo-icon" aria-hidden="true"></i>
          <h1>{t('auth.must_change_password_title')}</h1>
          <p className="subtitle">{forced ? t('auth.must_change_password_subtitle') : t('auth.change_password_subtitle')}</p>
        </div>

        {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-circle"></i><span>{error}</span></div>}
        {success && <div className="notification notification-success mb-2" role="status"><i className="bi bi-check-circle"></i><span>{t('auth.change_password_done')}</span></div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="cp-old">{t('auth.old_password')}</label>
            <input id="cp-old" type="password" className="form-input" autoComplete="current-password" value={oldPwd} onChange={e => setOldPwd(e.target.value)} required autoFocus />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="cp-new">{t('auth.new_password')}</label>
            <input id="cp-new" type="password" className="form-input" autoComplete="new-password" value={newPwd} onChange={e => setNewPwd(e.target.value)} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="cp-confirm">{t('auth.confirm_password')}</label>
            <input id="cp-confirm" type="password" className="form-input" autoComplete="new-password" value={confirmPwd} onChange={e => setConfirmPwd(e.target.value)} required />
            <PasswordChecklist password={newPwd} confirm={confirmPwd} />
          </div>

          <button type="submit" className="btn-primary login-submit" data-testid="change-password-submit" disabled={!allValid || loading || success}>
            {loading ? t('common.saving') : t('auth.change_password_submit')}
          </button>
        </form>

        {!forced && <p className="login-footnote"><Link to="/app/profil">{t('auth.change_password_back')}</Link></p>}
      </div>
    </div>
  );
}
