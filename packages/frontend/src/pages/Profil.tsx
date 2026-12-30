import { useState, useContext, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthContext } from '../App';
import { useSnackbar } from '../components/Snackbar';
import { updateMe } from '../services/api';
import MentionHandleDialog from '../components/MentionHandleDialog';
import MfaDialog from '../components/MfaDialog';
import { t } from '../i18n';

/**
 * Self-service profile page.
 *
 * Read-only fields (username, role) are admin-managed — changing your own
 * role from here would be a privilege escalation hole. Editable: full name
 * and phone. The MFA / @-handle / password actions sit in their dedicated
 * surfaces (toggle, modal, /change-password) and are linked from here so
 * everything personal is one click away from the header.
 */

export default function Profil() {
  const { user, login } = useContext(AuthContext);
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const [draft, setDraft] = useState({ nom: '', prenom: '', telephone: '' });
  const [saving, setSaving] = useState(false);
  const [showHandle, setShowHandle] = useState(false);
  const [showMfa, setShowMfa] = useState(false);

  useEffect(() => {
    if (user) setDraft({ nom: user.nom ?? '', prenom: user.prenom ?? '', telephone: user.telephone ?? '' });
  }, [user]);

  if (!user) return null;

  const dirty = draft.nom !== (user.nom ?? '') || draft.prenom !== (user.prenom ?? '') || draft.telephone !== (user.telephone ?? '');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await updateMe(draft);
      const token = localStorage.getItem('token') || '';
      login({ ...user, ...data }, token);
      showSnackbar(t('profile.saved'), 'success');
    } catch (err: unknown) {
      showSnackbar((err as { response?: { data?: { error?: string } } })?.response?.data?.error || t('common.save_error'), 'error');
    } finally { setSaving(false); }
  };

  const roleKey = `roles.${user.role}`;
  const roleLabel = t(roleKey) === roleKey ? user.role : t(roleKey);

  return (
    <div>
      <nav className="breadcrumb"><Link to="/app">{t('common.home')}</Link><span className="breadcrumb-separator">/</span><span>{t('profile.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('profile.title')}</h1></div>

      <div className="profile-layout">
        <form className="tile tile-padded" onSubmit={save}>
          <h2 className="section-subtitle">{t('profile.personal')}</h2>

          <div className="filter-grid">
            <div className="form-group">
              <label className="form-label" htmlFor="pf-username">{t('auth.username')}</label>
              <input id="pf-username" className="form-input" value={user.username} disabled />
              <div className="field-hint">{t('profile.admin_managed')}</div>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="pf-role">{t('profile.role')}</label>
              <input id="pf-role" className="form-input" value={roleLabel} disabled />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="pf-prenom">{t('profile.first_name')}</label>
              <input id="pf-prenom" className="form-input" autoComplete="given-name" value={draft.prenom} onChange={e => setDraft({ ...draft, prenom: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="pf-nom">{t('profile.last_name')}</label>
              <input id="pf-nom" className="form-input" autoComplete="family-name" value={draft.nom} onChange={e => setDraft({ ...draft, nom: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="pf-tel">{t('profile.phone')}</label>
              <input id="pf-tel" className="form-input" type="tel" autoComplete="tel" value={draft.telephone} onChange={e => setDraft({ ...draft, telephone: e.target.value })} />
            </div>
          </div>

          <div className="form-actions-inline">
            <button type="submit" className="btn-primary" disabled={!dirty || saving}>{saving ? t('common.saving') : t('common.save')}</button>
          </div>
        </form>

        <div>
          <div className="tile tile-padded mb-2">
            <h2 className="card-section-title"><i className="bi bi-at" aria-hidden="true"></i> {t('profile.handle_title')}</h2>
            <p className="text-muted text-xs mb-2">{t('profile.handle_hint')} <strong>@{user.mention_handle || user.username}</strong></p>
            <button className="btn-secondary btn-sm" onClick={() => setShowHandle(true)}><i className="bi bi-pencil" aria-hidden="true"></i> {t('common.edit')}</button>
          </div>

          <div className="tile tile-padded mb-2">
            <h2 className="card-section-title"><i className="bi bi-key" aria-hidden="true"></i> {t('auth.password')}</h2>
            <p className="text-muted text-xs mb-2">{t('profile.password_hint')}</p>
            <button className="btn-secondary btn-sm" onClick={() => navigate('/change-password')}><i className="bi bi-shield-lock" aria-hidden="true"></i> {t('auth.change_password_submit')}</button>
          </div>

          <div className="tile tile-padded">
            <h2 className="card-section-title"><i className="bi bi-shield-check" aria-hidden="true"></i> {t('profile.mfa_title')}</h2>
            <p className="text-muted text-xs mb-2">{user.mfa_enabled ? t('profile.mfa_on') : t('profile.mfa_off')}</p>
            <button className="btn-secondary btn-sm" data-testid="mfa-open" onClick={() => setShowMfa(true)}>
              <i className={`bi ${user.mfa_enabled ? 'bi-shield-check' : 'bi-shield-plus'}`} aria-hidden="true"></i> {user.mfa_enabled ? t('profile.mfa_manage') : t('profile.mfa_setup')}
            </button>
          </div>
        </div>
      </div>

      {showHandle && <MentionHandleDialog onClose={() => setShowHandle(false)} />}
      {showMfa && <MfaDialog onClose={() => setShowMfa(false)} />}
    </div>
  );
}
