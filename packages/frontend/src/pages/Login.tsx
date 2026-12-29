import { useState, useContext } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AuthContext } from '../App';
import { login as loginApi } from '../services/api';
import { useBranding } from '../components/BrandingProvider';
import { useTranslation } from '../i18n';

export default function Login() {
  const { branding } = useBranding();
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useContext(AuthContext);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sessionExpired = searchParams.get('expired') === '1';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await loginApi({ username, password });
      login(data.user, data.token);
      if (data.user.must_change_password) {
        navigate('/change-password');
      } else {
        // Redirect to saved path (if session expired while on a page)
        const redirectPath = sessionStorage.getItem('redirect_after_login');
        sessionStorage.removeItem('redirect_after_login');
        navigate(redirectPath || '/app');
      }
    } catch (err: unknown) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || t('auth.login_error'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          {branding.logo_url
            ? <img src={branding.logo_url} alt="" className="login-logo" />
            : <i className="bi bi-hospital login-logo-icon"></i>}
          <h1>{branding.nom_etablissement}</h1>
          <p className="subtitle">{t('auth.login_subtitle')}</p>
        </div>

        {sessionExpired && <div className="notification notification-warning mb-2"><i className="bi bi-clock-history"></i><span>{t('auth.session_expired')}</span></div>}
        {error && <div className="notification notification-error mb-2"><i className="bi bi-exclamation-circle"></i><span>{error}</span></div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">{t('auth.username')}</label>
            <input type="text" className="form-input" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
          </div>
          <div className="form-group">
            <label className="form-label">{t('auth.password')}</label>
            <div style={{ position: 'relative' }}>
              <input type={showPwd ? 'text' : 'password'} className="form-input login-pwd-input" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button type="button" onClick={() => setShowPwd(!showPwd)} title={showPwd ? t('auth.hide_password') : t('auth.show_password')} className="login-pwd-toggle">
                <i className={`bi ${showPwd ? 'bi-eye-slash' : 'bi-eye'}`}></i>
              </button>
            </div>
          </div>
          <button type="submit" className="btn-primary login-submit" disabled={loading}>
            {loading ? t('auth.connecting') : t('auth.login')}
          </button>
        </form>

        <p className="login-footnote">
          {/* Compte par défaut: admin / admin123 */}
        </p>
      </div>
    </div>
  );
}