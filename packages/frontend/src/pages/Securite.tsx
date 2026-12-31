import { useState, useEffect } from 'react';
import api from '../services/api';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

interface Posture {
  encryption: { enabled: boolean; keyConfigured: boolean };
  mfa: { totalUsers: number; mfaEnabled: number; mfaRate: number; compliant: boolean };
  sessions: { redisConfigured: boolean; activeSessions: number; timeoutMinutes: number };
  auth: { failedLogins24h: number; passwordPolicy: Record<string, unknown>; hashAlgorithm: string; tokenExpiry: string };
  audit: { recentEntries: Array<{ id: number; action: string; tableName: string; recordId: number; details: string; username: string; role: string; createdAt: string; ipAddress: string | null; route: string | null }>; immutable: boolean };
  compliance: { owasp: { score: number; max: number; details: string }; dataProtection: Record<string, boolean>; patients: { total: number; withReferenceId: number } };
}

const PROTECTION_KEYS = ['encryptionAtRest', 'encryptionInTransit', 'auditTrail', 'softDelete', 'accessControl'];
const ACTION_TAG: Record<string, string> = { login: 'tag-blue', delete: 'tag-red', create: 'tag-green' };

function Check({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`tag ${ok ? 'tag-green' : 'tag-red'}`}>
      <i className={`bi ${ok ? 'bi-check-lg' : 'bi-x-lg'}`} aria-hidden="true"></i> {label}
      <span className="sr-only"> — {ok ? t('security.ok') : t('security.not_ok')}</span>
    </span>
  );
}
const YesNo = ({ ok, yes, no }: { ok: boolean; yes: string; no: string }) => (
  <span className={ok ? 'text-success' : 'text-danger'}><i className={`bi ${ok ? 'bi-check-lg' : 'bi-x-lg'}`} aria-hidden="true"></i> {ok ? yes : no}</span>
);

export default function Securite() {
  const [posture, setPosture] = useState<Posture | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/posture').then(({ data }) => setPosture(data)).catch(() => setPosture(null)).finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="loading"><div className="spinner"></div></div>;
  if (!posture) return <div className="notification notification-error" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{t('common.load_error')}</span></div>;

  // The page used to claim TLS was on whatever the connection; this is what the browser actually used.
  const https = window.location.protocol === 'https:';
  const tone = (ok: boolean, warn = false) => (ok ? 'icon-ok' : warn ? 'icon-warn' : 'icon-bad');

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('security.crumb')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('security.title')}</h1></div>

      <section className="tile security-hero mb-2">
        <div className="security-score">{posture.compliance.owasp.score}/{posture.compliance.owasp.max}</div>
        <div className="security-score-label">{t('security.owasp_score')}</div>
        <div className="security-checks">
          <Check ok={posture.encryption.enabled} label={t('security.phi_encryption')} />
          <Check ok={posture.mfa.compliant} label={t('security.mfa_rate', { n: posture.mfa.mfaRate })} />
          <Check ok={posture.sessions.redisConfigured} label={t('security.redis_sessions')} />
          <Check ok={posture.audit.immutable} label={t('security.audit_worm')} />
          <Check ok={posture.auth.failedLogins24h < 20} label={t('security.failed_n', { n: posture.auth.failedLogins24h })} />
        </div>
      </section>

      <div className="grid-3 mb-2">
        <section className="tile tile-padded">
          <h2 className="card-section-title"><i className={`bi bi-shield-lock ${tone(posture.encryption.enabled)}`} aria-hidden="true"></i> {t('security.encryption')}</h2>
          <dl className="kv-list">
            <dt>{t('security.at_rest')}</dt><dd><YesNo ok={posture.encryption.enabled} yes={t('security.on')} no={t('security.off')} /></dd>
            <dt>{t('security.key')}</dt><dd><YesNo ok={posture.encryption.keyConfigured} yes={t('security.configured')} no={t('security.missing')} /></dd>
            <dt>{t('security.in_transit')}</dt><dd><YesNo ok={https} yes={t('security.on')} no={t('security.http_only')} /></dd>
            <dt>{t('security.passwords')}</dt><dd>Argon2id</dd>
          </dl>
        </section>

        <section className="tile tile-padded">
          <h2 className="card-section-title"><i className={`bi bi-phone ${tone(posture.mfa.compliant, true)}`} aria-hidden="true"></i> {t('security.mfa')}</h2>
          <div className="security-rate">
            <div className={`security-rate-value ${tone(posture.mfa.compliant, true)}`}>{posture.mfa.mfaRate}%</div>
            <div className="text-muted text-small">{t('security.adoption')}</div>
          </div>
          <dl className="kv-list">
            <dt>{t('security.total_users')}</dt><dd>{posture.mfa.totalUsers}</dd>
            <dt>{t('security.mfa_on')}</dt><dd>{posture.mfa.mfaEnabled}</dd>
            <dt>{t('security.target')}</dt><dd>≥ 80 %</dd>
          </dl>
        </section>

        <section className="tile tile-padded">
          <h2 className="card-section-title"><i className="bi bi-clock-history icon-accent" aria-hidden="true"></i> {t('security.sessions')}</h2>
          <dl className="kv-list">
            <dt>{t('security.idle_timeout')}</dt><dd>{t('security.minutes', { n: posture.sessions.timeoutMinutes })}</dd>
            <dt>{t('security.redis')}</dt><dd><YesNo ok={posture.sessions.redisConfigured} yes={t('security.on')} no={t('security.memory')} /></dd>
            <dt>{t('security.token')}</dt><dd>{posture.auth.tokenExpiry}</dd>
            <dt>{t('security.hash')}</dt><dd>{posture.auth.hashAlgorithm}</dd>
            <dt>{t('security.failed_24h')}</dt><dd className={posture.auth.failedLogins24h > 10 ? 'text-danger fw-600' : undefined}>{posture.auth.failedLogins24h}</dd>
          </dl>
        </section>
      </div>

      <section className="tile tile-padded mb-2">
        <h2 className="card-section-title">{t('security.data_protection')}</h2>
        <ul className="protection-list">
          {Object.entries(posture.compliance.dataProtection).map(([key, value]) => {
            const ok = key === 'encryptionInTransit' ? value && https : value;
            return (
              <li key={key}><YesNo ok={ok} yes="" no="" /> {PROTECTION_KEYS.includes(key) ? t(`security.protection.${key}`) : key}<span className="sr-only"> — {ok ? t('security.ok') : t('security.not_ok')}</span></li>
            );
          })}
        </ul>
      </section>

      <section className="tile tile-padded">
        <div className="detail-head mb-1">
          <h2 className="card-section-title">{t('security.audit_recent')}</h2>
          <span className="tag tag-green">{t('security.worm')}</span>
        </div>
        <div className="scroll-box">
          <table className="data-table">
            <thead><tr><th>{t('common.date')}</th><th>{t('security.user')}</th><th>{t('users.action')}</th><th>{t('security.table')}</th><th>{t('users.details')}</th><th>{t('security.where')}</th></tr></thead>
            <tbody>
              {posture.audit.recentEntries.map(entry => (
                <tr key={entry.id}>
                  <td className="nowrap">{new Date(entry.createdAt).toLocaleString(intlLocale(), inTz({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}</td>
                  <td>{entry.username || '-'}</td>
                  <td><span className={`tag ${ACTION_TAG[entry.action] || 'tag-gray'}`}>{entry.action}</span></td>
                  <td className="text-muted">{entry.tableName || '-'}</td>
                  <td className="cell-ellipsis" title={entry.details}>{entry.details || '-'}</td>
                  <td className="text-muted nowrap" title={entry.route || undefined}>{entry.ipAddress || '-'}</td>
                </tr>
              ))}
              {posture.audit.recentEntries.length === 0 && <tr><td colSpan={6} className="table-empty">{t('security.no_entries')}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
