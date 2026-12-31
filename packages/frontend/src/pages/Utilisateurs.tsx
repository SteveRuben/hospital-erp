import { useState, useEffect, useContext } from 'react';
import { Link } from 'react-router-dom';
import { getUsers, impersonateUser, adminResetPassword, adminSuspendUser, adminUnsuspendUser, getUserAuditLog, type UserAuditEntry } from '../services/api';
import api from '../services/api';
import { AuthContext } from '../App';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { PasswordChecklist } from '../components/PasswordChecklist';
import { formatDate } from '../components/format';
import { passwordValid } from '../lib/passwordRules';
import { ROLES, ROLE_TAG } from '../lib/roles';
import type { User } from '../types';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

interface AdminUser extends User { suspended?: boolean; suspended_at?: string | null; created_at?: string }
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;
const roleLabel = (r: string) => ((ROLES as readonly string[]).includes(r) ? t(`roles.${r}`) : r);

export default function Utilisateurs() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const { user: currentUser, startImpersonate } = useContext(AuthContext);
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [activityTarget, setActivityTarget] = useState<AdminUser | null>(null);
  const isSuper = currentUser?.role === 'super_admin';

  useEffect(() => { void loadUsers(); }, []);

  const loadUsers = async () => {
    try { const { data } = await getUsers(); setUsers(data); setLoadError(false); }
    catch { setLoadError(true); }
    finally { setLoading(false); }
  };

  const countByRole = (role: string) => users.filter(u => u.role === role).length;
  const fail = (err: unknown) => showSnackbar(errorOf(err) || t('common.save_error'), 'error');

  const handleImpersonate = async (u: AdminUser) => {
    if (!currentUser) return;
    if (!(await confirm({ title: t('users.impersonate_title'), message: t('users.impersonate_message', { name: `${u.prenom} ${u.nom}` }), confirmLabel: t('users.impersonate') }))) return;
    try { const { data } = await impersonateUser(u.id); startImpersonate(data.user, currentUser.id); }
    catch (err) { fail(err); }
  };

  const handleSuspendToggle = async (u: AdminUser) => {
    const name = `${u.prenom} ${u.nom}`;
    const ok = await confirm({
      title: u.suspended ? t('users.unsuspend_title') : t('users.suspend_title'),
      message: u.suspended ? t('users.unsuspend_message', { name }) : t('users.suspend_message', { name }),
      confirmLabel: u.suspended ? t('users.unsuspend') : t('users.suspend'),
      variant: u.suspended ? 'warning' : 'danger',
    });
    if (!ok) return;
    try {
      if (u.suspended) await adminUnsuspendUser(u.id); else await adminSuspendUser(u.id);
      showSnackbar(u.suspended ? t('users.unsuspended') : t('users.suspended_done'), 'success');
      void loadUsers();
    } catch (err) { fail(err); }
  };

  const handleDelete = async (u: AdminUser) => {
    const ok = await confirm({ title: t('users.delete_title'), message: t('users.delete_message', { username: u.username, name: `${u.prenom} ${u.nom}` }), confirmLabel: t('common.delete'), variant: 'danger' });
    if (!ok) return;
    try { await api.delete(`/auth/users/${u.id}`); showSnackbar(t('users.deleted'), 'success'); void loadUsers(); }
    catch (err) { fail(err); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('users.crumb')}</span></nav>
      <div className="page-header">
        <h1 className="page-title">{t('users.title')}</h1>
        <Link className="btn-primary" to="/app/utilisateurs/nouveau"><i className="bi bi-plus-lg"></i> {t('users.new')}</Link>
      </div>

      {loadError && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{t('users.load_error')}</span></div>}

      <div className="role-grid mb-3">
        {ROLES.map(role => (
          <div className="tile role-tile" key={role}>
            <div className="role-count">{countByRole(role)}</div>
            <span className={`tag ${ROLE_TAG[role] || 'tag-gray'}`}>{t(`roles.${role}`)}</span>
            <p className="text-muted text-small">{t(`roles.${role}.desc`)}</p>
          </div>
        ))}
      </div>

      <table className="data-table">
        <thead><tr><th>{t('users.username')}</th><th>{t('doctors.last_name')}</th><th>{t('doctors.first_name')}</th><th>{t('users.role')}</th><th>{t('common.status')}</th><th>{t('billing.phone')}</th><th>{t('facilities.created')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
        <tbody>
          {users.map(u => {
            // The API refuses any action on a super_admin account unless the caller is one.
            const locked = u.role === 'super_admin' && !isSuper;
            const self = u.id === currentUser?.id;
            const name = `${u.prenom ?? ''} ${u.nom ?? ''}`.trim() || u.username;
            return (
              <tr key={u.id} className={u.suspended ? 'row-muted' : undefined}>
                <td className="fw-600">{u.username}</td>
                <td>{u.nom}</td>
                <td>{u.prenom}</td>
                <td><span className={`tag ${ROLE_TAG[u.role] || 'tag-gray'}`}>{roleLabel(u.role)}</span></td>
                <td>{u.suspended
                  ? <span title={u.suspended_at ? t('users.suspended_at', { date: new Date(u.suspended_at).toLocaleString(intlLocale(), inTz()) }) : undefined}><StatusBadge tone="urgent">{t('users.suspended')}</StatusBadge></span>
                  : <StatusBadge tone="done">{t('common.active_m')}</StatusBadge>}</td>
                <td>{u.telephone || '-'}</td>
                <td>{formatDate(u.created_at) || '-'}</td>
                <td className="nowrap">
                  {!locked && <Link className="btn-icon" to={`/app/utilisateurs/${u.id}/modifier`} title={t('common.edit')} aria-label={`${t('common.edit')} ${name}`}><i className="bi bi-pencil"></i></Link>}
                  <button className="btn-icon" title={t('users.activity')} aria-label={`${t('users.activity')} ${name}`} onClick={() => setActivityTarget(u)}><i className="bi bi-clock-history"></i></button>
                  {!self && !locked && (
                    <>
                      <button className="btn-icon" title={t('users.reset_password')} aria-label={`${t('users.reset_password')} ${name}`} onClick={() => setResetTarget(u)}><i className="bi bi-key"></i></button>
                      <button className="btn-icon" title={u.suspended ? t('users.unsuspend') : t('users.suspend')} aria-label={`${u.suspended ? t('users.unsuspend') : t('users.suspend')} ${name}`} onClick={() => handleSuspendToggle(u)}><i className={`bi ${u.suspended ? 'bi-unlock' : 'bi-slash-circle'}`}></i></button>
                      <button className="btn-icon" title={t('common.delete')} aria-label={`${t('common.delete')} ${name}`} onClick={() => handleDelete(u)}><i className="bi bi-trash text-danger"></i></button>
                      {!u.suspended && <button className="btn-icon" title={t('users.impersonate')} aria-label={`${t('users.impersonate')} ${name}`} onClick={() => handleImpersonate(u)}><i className="bi bi-person-badge"></i></button>}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
          {users.length === 0 && <tr><td colSpan={8} className="table-empty">{t('users.none')}</td></tr>}
        </tbody>
      </table>

      {resetTarget && (
        <ResetPasswordModal target={resetTarget} onClose={() => setResetTarget(null)}
          onDone={() => { setResetTarget(null); showSnackbar(t('users.reset_done'), 'success'); }} />
      )}
      {activityTarget && <ActivityDrawer target={activityTarget} onClose={() => setActivityTarget(null)} />}
    </div>
  );
}

function ResetPasswordModal({ target, onClose, onDone }: { target: AdminUser; onClose: () => void; onDone: () => void }) {
  const [pwd, setPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const valid = passwordValid(pwd) && pwd === confirmPwd;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSaving(true); setError('');
    try { await adminResetPassword(target.id, pwd); onDone(); }
    catch (err) { setError(errorOf(err) || t('common.save_error')); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="rp-title" onClick={e => e.stopPropagation()}>
        <div className="modal-header"><h3 id="rp-title">{t('users.reset_password')}</h3><button className="btn-icon" onClick={onClose} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <p className="text-muted text-small mb-2">{t('users.reset_intro', { name: `${target.prenom} ${target.nom}`, username: target.username })}</p>
            {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-circle"></i><span>{error}</span></div>}
            <div className="form-group"><label className="form-label" htmlFor="rp-new">{t('users.new_password')}</label><input id="rp-new" type="password" autoComplete="new-password" className="form-input" value={pwd} onChange={e => setPwd(e.target.value)} autoFocus required /></div>
            <div className="form-group"><label className="form-label" htmlFor="rp-confirm">{t('users.confirm_password')}</label><input id="rp-confirm" type="password" autoComplete="new-password" className="form-input" value={confirmPwd} onChange={e => setConfirmPwd(e.target.value)} required /></div>
            <PasswordChecklist password={pwd} confirm={confirmPwd} />
          </div>
          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={!valid || saving}>{saving ? t('common.saving') : t('users.reset')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

const AUDIT_ACTIONS = ['login', 'logout', 'create', 'update', 'delete', 'impersonate', 'stop_impersonate', 'password_change', 'mfa_setup', 'export', 'access_denied'];

function ActivityDrawer({ target, onClose }: { target: AdminUser; onClose: () => void }) {
  const [entries, setEntries] = useState<UserAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    getUserAuditLog(target.id, { limit: 200 })
      .then(({ data }) => setEntries(data))
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, [target.id]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container modal-wide modal-scroll" role="dialog" aria-modal="true" aria-labelledby="act-title" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="act-title">{t('users.activity_of', { name: `${target.prenom} ${target.nom}` })} <span className="text-muted text-small">@{target.username}</span></h3>
          <button className="btn-icon" onClick={onClose} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button>
        </div>
        <div className="modal-body">
          {loading ? <div className="text-muted">{t('common.loading')}</div>
            : error ? <div className="notification notification-error" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{t('common.load_error')}</span></div>
            : entries.length === 0 ? <div className="table-empty">{t('users.no_activity')}</div>
            : (
              <table className="data-table">
                <thead><tr><th>{t('common.date')}</th><th>{t('users.direction')}</th><th>{t('users.action')}</th><th>{t('users.target')}</th><th>{t('users.details')}</th></tr></thead>
                <tbody>
                  {entries.map(e => (
                    <tr key={e.id}>
                      <td className="nowrap">{new Date(e.createdAt).toLocaleString(intlLocale(), inTz())}</td>
                      <td>{e.direction === 'by'
                        ? <span className="tag tag-blue" title={t('users.by_hint')}>{t('users.by')}</span>
                        : <span className="tag tag-purple" title={t('users.on_hint', { name: `${e.actor_prenom ?? ''} ${e.actor_nom ?? e.actor_username ?? '?'}`.trim() })}>{t('users.on')}</span>}</td>
                      <td>{AUDIT_ACTIONS.includes(e.action) ? t(`users.audit.${e.action}`) : e.action}</td>
                      <td>{e.tableName ?? '-'}{e.recordId ? ` #${e.recordId}` : ''}</td>
                      <td className="text-muted text-small">{e.details ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </div>
      </div>
    </div>
  );
}
